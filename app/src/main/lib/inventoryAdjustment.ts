import type Database from 'better-sqlite3'
import { finiteNumber, integerValue, recordInput, referenceId } from './mutationValidation'
import { logStockOutAdjustment } from './adjust'
import { logActivity } from './activityLog'

/** Reused by direct stock adjustment and the atomic product edit. */
export function adjustProductInventory(db: Database.Database, value: unknown): { ok: true; delta: number } {
  const input = recordInput(value, 'Điều chỉnh tồn')
  const productId = referenceId(db, 'products', input.productId, 'sản phẩm', false)!
  const quantity = integerValue(input.newQty, 'Tồn mới')
  if (quantity > 10000000) throw new Error('Tồn mới tối đa 10.000.000')
  return db.transaction(() => {
    const rows = db.prepare(`SELECT v.id, p.name, p.supplier_id, p.status, p.cost_price, p.sale_price, c.group_name, i.quantity
      FROM products p JOIN variants v ON v.product_id=p.id LEFT JOIN inventory i ON i.variant_id=v.id
      LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=?`).all(productId) as {
        id: number; name: string; supplier_id: number | null; status: string; cost_price: number; sale_price: number; group_name: string | null; quantity: number | null
      }[]
    if (rows.length !== 1) throw new Error('Sản phẩm có nhiều biến thể; cần chọn đúng biến thể để điều chỉnh')
    const row = rows[0]
    if (row.status === 'inactive') throw new Error('Sản phẩm đã ngừng hoạt động')
    if (row.group_name === 'Tròng') throw new Error('Tồn tròng cần điều chỉnh theo số độ/mắt trong bảng tồn tròng')
    if (row.quantity == null || !Number.isSafeInteger(row.quantity) || row.quantity < 0) throw new Error('Tồn hiện tại thiếu hoặc không hợp lệ; cần kiểm tra trước khi điều chỉnh')
    if (input.expectedQty != null && integerValue(input.expectedQty, 'Tồn đã tải') !== row.quantity) throw new Error('Tồn kho vừa thay đổi. Hãy tải lại sản phẩm trước khi lưu.')
    finiteNumber(quantity * finiteNumber(row.cost_price, 'Giá vốn'), 'Giá trị tồn theo giá vốn')
    finiteNumber(quantity * finiteNumber(row.sale_price, 'Giá bán'), 'Giá trị tồn theo giá bán')
    const delta = row.quantity - quantity
    if (!delta) return { ok: true as const, delta: 0 }
    db.prepare('UPDATE inventory SET quantity=? WHERE variant_id=?').run(quantity, row.id)
    if (delta > 0) logStockOutAdjustment(db, { variantId: row.id, supplierId: row.supplier_id,
      lineType: row.group_name || 'Gọng', quantity: delta, note: `Điều chỉnh tồn: ${row.name} (${row.quantity} → ${quantity})` })
    logActivity(db, { entityType:'inventory', entityId:productId, entityName:row.name, action:'adjust', field:'quantity', oldValue:row.quantity, newValue:quantity })
    return { ok: true as const, delta }
  })()
}
