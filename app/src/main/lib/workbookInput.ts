import { inflateRawSync } from 'node:zlib'

function validateExtra(buffer: Buffer, start: number, length: number): void {
  const end = start + length
  for (let cursor = start; cursor < end;) {
    if (cursor + 4 > end) throw new Error('Tệp XLSX có extra field bị hỏng')
    const tag = buffer.readUInt16LE(cursor), bytes = buffer.readUInt16LE(cursor + 2)
    if (tag === 1) throw new Error('Không hỗ trợ XLSX ZIP64')
    cursor += 4 + bytes
    if (cursor > end) throw new Error('Tệp XLSX có extra field bị hỏng')
  }
}

/** Preflight compressed XLSX metadata before the spreadsheet parser allocates cells. */
export function validateWorkbookBuffer(buffer: Buffer, extension: string): void {
  if (buffer.length < 8 || buffer.length > 16 * 1024 * 1024) throw new Error('Tệp Excel phải có dữ liệu và không vượt 16 MB')
  if (extension === '.xls') {
    if (!buffer.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'))) throw new Error('Tệp .xls không đúng định dạng Excel')
    return
  }
  if (extension !== '.xlsx' || buffer.readUInt32LE(0) !== 0x04034b50) throw new Error('Chỉ nhận tệp Excel .xlsx hoặc .xls đúng định dạng')
  let end = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50 && i + 22 + buffer.readUInt16LE(i + 20) === buffer.length) { end = i; break }
  }
  if (end < 0) throw new Error('Tệp XLSX bị hỏng')
  const entries = buffer.readUInt16LE(end + 10)
  const size = buffer.readUInt32LE(end + 12)
  const offset = buffer.readUInt32LE(end + 16)
  if (buffer.readUInt16LE(end + 4) || buffer.readUInt16LE(end + 6) || buffer.readUInt16LE(end + 8) !== entries || entries > 5000 || entries === 65535 || offset + size > end) {
    throw new Error('Tệp XLSX có cấu trúc nén quá lớn/không được hỗ trợ')
  }
  let cursor = offset
  let expanded = 0
  const names = new Set<string>()
  for (let i = 0; i < entries; i++) {
    if (cursor + 46 > offset + size || buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Tệp XLSX bị hỏng')
    const flags = buffer.readUInt16LE(cursor + 8)
    if (flags & 1) throw new Error('Không nhập tệp Excel mã hóa')
    const nameSize = buffer.readUInt16LE(cursor + 28), extraSize = buffer.readUInt16LE(cursor + 30)
    const next = cursor + 46 + nameSize + extraSize + buffer.readUInt16LE(cursor + 32)
    if (next > offset + size) throw new Error('Tệp XLSX bị hỏng')
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameSize)
    const nameKey = name.toString('hex')
    if (names.has(nameKey)) throw new Error('Tệp XLSX có mục nén trùng tên')
    names.add(nameKey)
    validateExtra(buffer, cursor + 46 + nameSize, extraSize)
    const bytes = buffer.readUInt32LE(cursor + 24)
    const compressed = buffer.readUInt32LE(cursor + 20)
    const local = buffer.readUInt32LE(cursor + 42)
    expanded += bytes
    if (bytes === 0xffffffff || expanded > 128 * 1024 * 1024) throw new Error('Tệp XLSX giải nén vượt 128 MB')
    if (local + 30 > offset || buffer.readUInt32LE(local) !== 0x04034b50) throw new Error('Tệp XLSX có mục nén bị hỏng')
    const localNameSize = buffer.readUInt16LE(local + 26), localExtraSize = buffer.readUInt16LE(local + 28)
    const start = local + 30 + localNameSize + localExtraSize
    if (start + compressed > offset) throw new Error('Tệp XLSX có kích thước nén không hợp lệ')
    if (buffer.readUInt16LE(local + 6) !== flags || !buffer.subarray(local + 30, local + 30 + localNameSize).equals(name)) throw new Error('Tệp XLSX có local header không khớp')
    validateExtra(buffer, local + 30 + localNameSize, localExtraSize)
    for (const [localField, centralField] of [[14, 16], [18, 20], [22, 24]]) {
      const value = buffer.readUInt32LE(local + localField), expected = buffer.readUInt32LE(cursor + centralField)
      if (value !== expected && !((flags & 8) && value === 0)) throw new Error('Tệp XLSX có kích thước/CRC local header không khớp')
    }
    const method = buffer.readUInt16LE(cursor + 10)
    if (method !== buffer.readUInt16LE(local + 8) || ![0, 8].includes(method)) throw new Error('Tệp XLSX dùng kiểu nén không hỗ trợ')
    // Do not trust a forged central-directory uncompressed size. A bounded inflate
    // rejects bombs before SheetJS performs its own decompression.
    const actual = method === 0 ? compressed : inflateRawSync(buffer.subarray(start, start + compressed), { maxOutputLength: Math.max(1, bytes + 1) }).length
    if (actual !== bytes) throw new Error('Tệp XLSX khai báo sai kích thước giải nén')
    cursor = next
    if (cursor > offset + size) throw new Error('Tệp XLSX bị hỏng')
  }
  if (cursor !== offset + size) throw new Error('Tệp XLSX có thư mục nén không hợp lệ')
}

