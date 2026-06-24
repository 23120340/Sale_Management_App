export function formatVND(value: number | null | undefined): string {
  const n = Number(value ?? 0)
  return n.toLocaleString('vi-VN') + ' ₫'
}

export function formatNumber(value: number | null | undefined): string {
  return Number(value ?? 0).toLocaleString('vi-VN')
}

/** Ngày dạng YYYY-MM-DD theo GIỜ ĐỊA PHƯƠNG (tránh lệch ngày do UTC). */
export function localISO(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatDate(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return value
  return d.toLocaleDateString('vi-VN')
}
