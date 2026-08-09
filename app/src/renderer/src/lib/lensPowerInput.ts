export function formatLensPowerInput(value: string): string {
  const raw = value.trim().replace(',', '.').replace(/\s+/g, '')
  if (!raw) return ''

  const sign = raw.startsWith('-') ? -1 : 1
  const unsigned = raw.replace(/^[+-]/, '')
  if (!unsigned) return value

  const parsed = Number(unsigned)
  if (!Number.isFinite(parsed)) return value

  let amount: number
  if (unsigned.includes('.')) {
    amount = parsed
  } else if (unsigned.length >= 3 || (unsigned.length > 1 && unsigned.startsWith('0'))) {
    amount = parsed / 100
  } else if ([25, 50, 75].includes(parsed)) {
    amount = parsed / 100
  } else {
    amount = parsed
  }

  const n = sign * amount
  if (!Number.isFinite(n)) return value
  return n.toFixed(2)
}

export function commitLensPowerInput(value: string, setValue: (value: string) => void): void {
  setValue(formatLensPowerInput(value))
}
