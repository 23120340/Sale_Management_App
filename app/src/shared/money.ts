export function parseImportNumber(value: unknown, field = 'Số'): number {
  if (value == null || String(value).trim() === '') return 0
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new Error(`${field} vượt giới hạn`)
    return value
  }
  let text = String(value).normalize('NFC').trim().replace(/\u00a0/g, ' ')
  if (text.length > 80) throw new Error(`${field} quá dài`)
  const suffix = text.match(/\s*(k|nghìn|ngàn|triệu|tr|đ|₫|vnd)\s*$/i)?.[1]?.toLowerCase()
  if (suffix) text = text.replace(/\s*(k|nghìn|ngàn|triệu|tr|đ|₫|vnd)\s*$/i, '').trim()
  const multiplier = ['k', 'nghìn', 'ngàn'].includes(suffix ?? '') ? 1000 : ['triệu', 'tr'].includes(suffix ?? '') ? 1e6 : 1
  // Spaces are grouping separators only when the whole representation agrees.
  if (/^[+-]?\d{1,3}(?: \d{3})+$/.test(text)) text = text.replace(/ /g, '')
  if (/^[+-]?\d{1,3}(?:[.]\d{3})+(?:,\d{1,2})?$/.test(text)) text = text.replace(/[.]/g, '').replace(',', '.')
  else if (/^[+-]?\d{1,3}(?:[,]\d{3})+(?:[.]\d{1,2})?$/.test(text)) text = text.replace(/,/g, '')
  else if (/^[+-]?\d+(?:[.,]\d{1,2})?$/.test(text)) text = text.replace(',', '.')
  else throw new Error(`${field} không rõ định dạng: ${String(value)}. Dùng số hoặc tiền có đơn vị K/nghìn/triệu.`)
  const number = Number(text) * multiplier
  if (!Number.isFinite(number) || Math.abs(number) > 1e12) throw new Error(`${field} vượt giới hạn`)
  return number
}

export function importMoney(value: unknown): number {
  const number = parseImportNumber(value, 'Tiền')
  if (!Number.isSafeInteger(number) || number < 0) throw new Error('Tiền phải là số nguyên đồng không âm')
  return number
}

