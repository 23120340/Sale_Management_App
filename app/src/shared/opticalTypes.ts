export function opticalKey(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]/g, '')
}

const TYPES = ['Gọng nhựa', 'Gọng kim loại', 'Gọng nhựa + kim loại', 'Gọng ốc', 'Gọng nhựa trẻ em', 'Kính mát', 'Kính mát trẻ em', 'Tròng kính', 'Phụ kiện', 'Hàng khác', 'Kính bơi trẻ em', 'Kính bảo hộ trẻ em']
const ALIASES: Record<string, string> = { gongnhuavakimloai: 'Gọng nhựa + kim loại', gongnhuakimloai: 'Gọng nhựa + kim loại', trong: 'Tròng kính', gongocvit: 'Gọng ốc' }

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, prev[j] + 1, prev[j - 1] + Number(a[i - 1] !== b[j - 1]))
    prev = next
  }
  return prev[b.length]
}

/** Only known optical categories with one unique match; never guesses a brand, SKU or clinical value. */
export function normalizeOpticalType(value: string): string {
  const text = value.normalize('NFC').trim().replace(/\s+/g, ' '), key = opticalKey(text)
  const exact = TYPES.find(type => opticalKey(type) === key) ?? ALIASES[key]
  if (exact) return exact
  if (key.length < 6) return text
  const candidates = TYPES.filter(type => distance(key, opticalKey(type)) <= 1)
  return candidates.length === 1 ? candidates[0] : text
}
