import type Database from 'better-sqlite3'
import { nameKey, recordInput, referenceId, textValue } from './mutationValidation'
import { normalizeOpticalType } from '../../shared/opticalTypes'

export type CatalogTable = 'suppliers' | 'brands' | 'categories'

export function catalogInput(db: Database.Database, table: CatalogTable, data: unknown, id?: number): Record<string, unknown> {
  const d = recordInput(data)
  const name = textValue(d.name, 'Tên danh mục', true)!.replace(/\s+/g, ' ')
  if (name.length > 200) throw new Error('Tên danh mục tối đa 200 ký tự')
  if (id != null) referenceId(db, table, id, 'danh mục', false)
  const supplierId = table === 'brands' ? referenceId(db, 'suppliers', d.supplierId, 'nhà cung cấp') : null
  if (table === 'brands') {
    const categoryKey = (value: unknown): string => nameKey(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    const categoryNames = db.prepare('SELECT name, group_name FROM categories').all() as { name: string; group_name: string | null }[]
    const normalized=normalizeOpticalType(name)
    if (categoryNames.some((category) => categoryKey(category.name) === categoryKey(normalized) ||
      (category.group_name && categoryKey(category.group_name) === categoryKey(normalized)))) {
      throw new Error('Đây là tên loại/chất liệu sản phẩm; hãy chọn ở Danh mục hoặc Chất liệu, không nhập vào Thương hiệu')
    }
  }
  const groupName = table === 'categories' ? textValue(d.groupName, 'Nhóm danh mục', true) : null
  if (groupName && !['Gọng', 'Tròng', 'Kính mát', 'Phụ kiện', 'Khác'].includes(groupName)) throw new Error('Nhóm danh mục không hợp lệ')
  const existing = db.prepare(`SELECT * FROM ${table} WHERE id<>?`).all(id ?? 0) as Record<string, unknown>[]
  const duplicate = existing.find((row) => nameKey(row.name) === nameKey(name) &&
    (table !== 'brands' || (row.supplier_id ?? null) === supplierId) &&
    (table !== 'categories' || (row.group_name ?? null) === groupName))
  if (duplicate) throw new Error(`Tên đã có trong danh mục (#${duplicate.id}); hãy chọn bản ghi hiện có`)
  const phone = textValue(d.phone, 'Số điện thoại')
  if (phone && (!/^\+?[\d\s().-]+$/.test(phone) || phone.replace(/\D/g, '').length < 5 || phone.replace(/\D/g, '').length > 20)) {
    throw new Error('Số điện thoại không hợp lệ; ghi chú cần nhập vào ô ghi chú')
  }
  if (d.isOfficial != null && typeof d.isOfficial !== 'boolean') throw new Error('Trạng thái nhà cung cấp không hợp lệ')
  return { name, supplierId, groupName, phone, address: textValue(d.address, 'Địa chỉ'),
    note: textValue(d.note, 'Ghi chú'), isOfficial: d.isOfficial ? 1 : 0 }
}

export function deleteUnusedCatalog(db: Database.Database, table: CatalogTable, id: unknown): { ok: true } {
  return db.transaction(() => {
    const key = referenceId(db, table, id, 'danh mục', false)!
    const references: Record<CatalogTable, [string, string][]> = {
      suppliers: [['products', 'supplier_id'], ['brands', 'supplier_id'], ['stock_in', 'supplier_id'], ['invoices', 'supplier_id'], ['supplier_debts', 'supplier_id']],
      brands: [['products', 'brand_id']], categories: [['products', 'category_id']]
    }
    for (const [refTable, column] of references[table]) {
      if (db.prepare(`SELECT 1 FROM ${refTable} WHERE ${column}=? LIMIT 1`).get(key)) {
        throw new Error('Danh mục đang được dùng trong sản phẩm hoặc lịch sử giao dịch; không thể xóa')
      }
    }
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(key)
    return { ok: true as const }
  })()
}
