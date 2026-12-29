/** One lexical rule for power entry in the UI, IPC and imports. Never use for AX/PD. */
export function normalizePowerInput(value: unknown): string | null {
  if (value == null || value === '') return null
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error('Số độ phải là một số')
  const text = String(value).normalize('NFC').trim().replace(/[−–—]/g, '-').replace(/\s+/g, '').replace(',', '.')
  if (!text) return null
  if (text.length > 32 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
    throw new Error('Số độ chưa rõ. Ví dụ: -125 hoặc -1,25 được hiểu là -1.25')
  }
  const unsigned = text.replace(/^[+-]/, '')
  if ((unsigned.split('.')[1] ?? '').replace(/0+$/, '').length > 6) throw new Error('Số độ có quá nhiều chữ số thập phân; vui lòng kiểm tra lại')
  let number = Number(text)
  if (!unsigned.includes('.') && (unsigned.length >= 3 || (unsigned.length > 1 && unsigned.startsWith('0')) || ['25', '50', '75'].includes(unsigned))) number /= 100
  if (!Number.isFinite(number) || Math.abs(number) > 100) throw new Error('Số độ quá lớn, vui lòng kiểm tra dấu thập phân')
  const canonical = String(number)
  return number === 0 ? '0' : text.startsWith('+') && number > 0 ? `+${canonical}` : canonical
}

/** Viết số độ như trên toa kính: -2.00, +1.50. Chữ không phải số thì giữ nguyên. */
export function powerText(value: unknown): string {
  const text = String(value ?? '').trim(), n = Number(text.replace(',', '.'))
  if (!text || !Number.isFinite(n)) return text
  if (n === 0) return '0'
  const size = Math.abs(n), short = size.toFixed(2)
  return (n > 0 ? '+' : '-') + (Number(short) === size ? short : String(size))
}

export function formatPowerInput(value: string, signMode: 'preserve' | 'negative' | 'positive' = 'preserve'): string {
  try {
    const normalized = normalizePowerInput(value)
    if (normalized == null) return ''
    let n = Number(normalized)
    if (signMode === 'negative') n = -Math.abs(n)
    if (signMode === 'positive') n = Math.abs(n)
    const decimalPlaces = normalized.split('.')[1]?.length ?? 0
    return decimalPlaces <= 2 ? n.toFixed(2) : String(n)
  } catch { return value }
}
