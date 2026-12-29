/* Tải go2rtc.exe (camera quầy) từ bản phát hành chính thức và kiểm tra SHA-256 trước khi dùng.
   Chạy: npm run fetch:go2rtc. Đổi phiên bản thì đổi cả VERSION lẫn ZIP_SHA256 (lấy từ trang release GitHub). */
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const zlib = require('node:zlib')

const VERSION = 'v1.9.14'
const ZIP_SHA256 = 'dd4167d75cb04abe618855b7c71f8658bd009f60c1a71835d134d2c11c939907'
const EXE_SHA256 = '923d57252e8139a69c52e4acc1e399a640244a8ef457fd9b7267a25847d68f8c'
const URL = `https://github.com/AlexxIT/go2rtc/releases/download/${VERSION}/go2rtc_win64.zip`
const target = path.resolve(__dirname, '..', 'vendor', 'go2rtc', 'go2rtc.exe')

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

/** Đọc đúng một file trong zip (không cần thư viện ngoài). */
function extract(zip, name) {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0) throw Error('File zip hỏng')
  let p = zip.readUInt32LE(eocd + 16)
  const count = zip.readUInt16LE(eocd + 10)
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(p + 10), size = zip.readUInt32LE(p + 20)
    const nameLen = zip.readUInt16LE(p + 28), extraLen = zip.readUInt16LE(p + 30), commentLen = zip.readUInt16LE(p + 32)
    const local = zip.readUInt32LE(p + 42)
    const entry = zip.toString('utf8', p + 46, p + 46 + nameLen)
    if (entry === name) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const data = zip.subarray(start, start + size)
      return method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data)
    }
    p += 46 + nameLen + extraLen + commentLen
  }
  throw Error(`Không thấy ${name} trong zip`)
}

;(async () => {
  if (fs.existsSync(target) && sha(fs.readFileSync(target)) === EXE_SHA256) {
    console.log(`go2rtc ${VERSION} đã có và đúng checksum.`)
    return
  }
  const res = await fetch(URL)
  if (!res.ok) throw Error(`Tải thất bại: HTTP ${res.status}`)
  const zip = Buffer.from(await res.arrayBuffer())
  if (sha(zip) !== ZIP_SHA256) throw Error('Checksum file zip KHÔNG khớp — dừng, không dùng file này.')
  const exe = extract(zip, 'go2rtc.exe')
  if (sha(exe) !== EXE_SHA256) throw Error('Checksum go2rtc.exe KHÔNG khớp — dừng, không dùng file này.')
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, exe)
  console.log(`Đã tải go2rtc ${VERSION} → ${target}`)
})().catch((e) => { console.error(e.message || e); process.exit(1) })
