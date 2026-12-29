import { dateValue, recordInput } from './mutationValidation'

export const REVENUE_INVOICE_WHERE = "COALESCE(inv.source,'pos') NOT IN ('danh-ba','dieu-chinh','tra-ncc') AND COALESCE(inv.status,'completed') <> 'cancelled'"

export function dateRange(input: unknown): { from?: string; to?: string } {
  const data = recordInput(input ?? {}, 'Bộ lọc')
  const from = data.from == null || data.from === '' ? undefined : dateValue(data.from)
  const to = data.to == null || data.to === '' ? undefined : dateValue(data.to)
  if (from && to && from > to) throw new Error('Ngày bắt đầu phải trước ngày kết thúc')
  return { from, to }
}

export function revenueDateWhere(from?: string, to?: string): { sql: string; params: Record<string, unknown> } {
  const where = [REVENUE_INVOICE_WHERE]
  const params: Record<string, unknown> = {}
  if (from) { where.push('date(inv.date) >= date(@from)'); params.from = from }
  if (to) { where.push('date(inv.date) <= date(@to)'); params.to = to }
  return { sql: where.join(' AND '), params }
}
