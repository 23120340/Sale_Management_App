import type Database from 'better-sqlite3'
import { finiteNumber, integerValue, referenceId, textValue } from './mutationValidation'

/**
 * Ghi 1 phiếu "điều chỉnh tồn" vào Xuất kho (source='dieu-chinh').
 * Chỉ dùng khi tồn GIẢM (quantity > 0 = số lượng bị bớt đi).
 * Đơn giá lấy theo giá bán (sale_price) hiện tại của sản phẩm, thành tiền = số lượng x đơn giá,
 * để phản ánh đúng giá trị đã "xuất" ra thay vì để 0.
 */
export function logStockOutAdjustment(
  db: Database.Database,
  opts: {
    variantId: number | null
    supplierId?: number | null
    lineType: string
    quantity: number
    note: string
    sph?: string | null
    cyl?: string | null
    addPower?: string | null
    eye?: string | null
  }
): void {
  const quantity = integerValue(opts.quantity, 'Số lượng điều chỉnh', 1)
  const variantId = referenceId(db, 'variants', opts.variantId, 'biến thể sản phẩm', false)!
  const supplierId = referenceId(db, 'suppliers', opts.supplierId, 'nhà cung cấp')
  const note = textValue(opts.note, 'Lý do điều chỉnh', true)!

  // Tra giá bán hiện tại của sản phẩm ứng với variantId (nếu có)
  let unitPrice = 0
  if (variantId) {
    const row = db
      .prepare(
        `SELECT p.sale_price AS salePrice
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = ?`
      )
      .get(variantId) as { salePrice: number } | undefined
    unitPrice = finiteNumber(row?.salePrice, 'Giá bán điều chỉnh')
  }
  const amount = finiteNumber(quantity * unitPrice, 'Giá trị điều chỉnh')

  const r = db
    .prepare(
      `INSERT INTO invoices (code, date, supplier_id, total, discount, final_total, paid, payment_method, status, delivered, source, note)
       VALUES (NULL, date('now','localtime'), @sid, @amount, 0, @amount, 0, '', 'completed', 1, 'dieu-chinh', @note)`
    )
    .run({ sid: supplierId, note, amount })
  const invId = Number(r.lastInsertRowid)
  db.prepare('UPDATE invoices SET code = ? WHERE id = ?').run('DC' + String(invId).padStart(6, '0'), invId)
  db.prepare(
    `INSERT INTO invoice_items (invoice_id, variant_id, line_type, quantity, unit_price, amount, sph, cyl, add_power, eye)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    invId,
    variantId,
    opts.lineType,
    quantity,
    unitPrice,
    amount,
    opts.sph ?? null,
    opts.cyl ?? null,
    opts.addPower ?? null,
    opts.eye ?? null
  )
}
