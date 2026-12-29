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

/** 2024-07-02 → 02/07/2024. */
export function formatDate(value?: string | null): string {
  if (!value) return '—'
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (plain) return `${plain[3]}/${plain[2]}/${plain[1]}`
  const d = new Date(value)
  if (isNaN(d.getTime())) return value
  return formatDate(localISO(d))
}

/** "27/12/2026 08:05" — bỏ giây cho dễ đọc. */
export function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return value
  return `${formatDate(localISO(d))} ${formatTime(d)}`
}

/** "08:05" */
export function formatTime(value: Date | number): string {
  const d = new Date(value)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
