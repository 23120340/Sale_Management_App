export function formatVND(value: number | null | undefined): string {
  const n = Number(value ?? 0)
  return n.toLocaleString('vi-VN') + ' ₫'
}

export function formatNumber(value: number | null | undefined): string {
  return Number(value ?? 0).toLocaleString('vi-VN')
}

export function formatDate(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return value
  return d.toLocaleDateString('vi-VN')
}
