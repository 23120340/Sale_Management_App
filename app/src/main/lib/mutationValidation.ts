import type Database from 'better-sqlite3'

export function recordInput(value: unknown, label = 'Dữ liệu'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} không hợp lệ`)
  return value as Record<string, unknown>
}

export function finiteNumber(value: unknown, label: string, minimum = 0): number {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') {
    throw new Error(`${label} phải là số hợp lệ`)
  }
  if (typeof value === 'string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) {
    throw new Error(`${label} chưa đúng định dạng số`)
  }
  const number = Number(value)
  if (!Number.isFinite(number) || Math.abs(number) > Number.MAX_SAFE_INTEGER || number < minimum) {
    throw new Error(`${label} phải là số hữu hạn ${minimum >= 0 ? 'không âm' : 'hợp lệ'}`)
  }
  return number
}

export function integerValue(value: unknown, label: string, minimum = 0): number {
  const number = finiteNumber(value, label, minimum)
  if (!Number.isSafeInteger(number)) throw new Error(`${label} phải là số nguyên`)
  return number
}

export function textValue(value: unknown, label: string, required = false): string | null {
  if (value == null) {
    if (required) throw new Error(`${label} không được để trống`)
    return null
  }
  if (typeof value !== 'string') throw new Error(`${label} phải là văn bản`)
  const text = value.normalize('NFC').trim()
  if (required && !text) throw new Error(`${label} không được để trống`)
  if (text.length > 10000) throw new Error(`${label} quá dài`)
  if (text.includes('\0')) throw new Error(`${label} chứa ký tự không hợp lệ`)
  return text || null
}

export function nameKey(value: unknown): string {
  return String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi')
}

type ReferenceTable = 'products' | 'variants' | 'customers' | 'suppliers' | 'brands' | 'categories' | 'invoices' | 'stock_checks'

export function referenceId(db: Database.Database, table: ReferenceTable, value: unknown, label: string, optional = true): number | null {
  if (value == null || value === '') {
    if (optional) return null
    throw new Error(`Cần chọn ${label}`)
  }
  const id = integerValue(value, `Mã ${label}`, 1)
  if (!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id)) throw new Error(`Không tìm thấy ${label}`)
  return id
}

export function dateValue(value: unknown): string {
  if (value == null || value === '') {
    const now = new Date()
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  }
  const date = textValue(value, 'Ngày', true)!
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Ngày phải có định dạng YYYY-MM-DD')
  const parsed = new Date(`${date}T00:00:00Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new Error('Ngày không tồn tại')
  return date
}

export function itemArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 5000) throw new Error('Cần có từ 1 đến 5000 dòng hàng')
  return value.map((item) => recordInput(item, 'Dòng hàng'))
}

export function queryLimit(value: unknown, fallback: number, maximum = 100000): number {
  const limit = integerValue(value ?? fallback, 'Số dòng truy vấn', 1)
  if (limit > maximum) throw new Error(`Chỉ được truy vấn tối đa ${maximum} dòng mỗi lần`)
  return limit
}

export interface VariantInfo {
  id: number
  productId: number
  productName: string
  groupName: string | null
  lensType: string | null
  status: string
  supplierId: number | null
  quantity: number | null
}

export function activeVariant(db: Database.Database, value: unknown): VariantInfo {
  const id = referenceId(db, 'variants', value, 'biến thể sản phẩm', false)!
  const variant = db.prepare(`SELECT v.id, p.id AS productId, p.name AS productName, p.status, p.supplier_id AS supplierId,
      c.group_name AS groupName, p.lens_type AS lensType, i.quantity
      FROM variants v JOIN products p ON p.id=v.product_id
      LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN inventory i ON i.variant_id=v.id WHERE v.id=?`).get(id) as VariantInfo
  if (variant.status === 'inactive') throw new Error(`Sản phẩm ${variant.productName} đã ngừng kinh doanh`)
  if (variant.quantity == null) throw new Error(`Sản phẩm ${variant.productName} thiếu dòng tồn kho; cần kiểm tra dữ liệu`)
  return variant
}
