import type Database from 'better-sqlite3'

/**
 * Ghi 1 phiếu "điều chỉnh tồn" vào Xuất kho (source='dieu-chinh').
 * Chỉ dùng khi tồn GIẢM (quantity > 0 = số lượng bị bớt đi). final_total = 0 (không phải doanh thu).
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
  if (!opts.quantity || opts.quantity <= 0) return
  const r = db
    .prepare(
      `INSERT INTO invoices (code, date, supplier_id, total, discount, final_total, paid, payment_method, status, delivered, source, note)
       VALUES (NULL, date('now','localtime'), @sid, 0, 0, 0, 0, '', 'completed', 1, 'dieu-chinh', @note)`
    )
    .run({ sid: opts.supplierId ?? null, note: opts.note })
  const invId = Number(r.lastInsertRowid)
  db.prepare('UPDATE invoices SET code = ? WHERE id = ?').run('DC' + String(invId).padStart(6, '0'), invId)
  db.prepare(
    `INSERT INTO invoice_items (invoice_id, variant_id, line_type, quantity, unit_price, amount, sph, cyl, add_power, eye)
     VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`
  ).run(
    invId,
    opts.variantId,
    opts.lineType,
    opts.quantity,
    opts.sph ?? null,
    opts.cyl ?? null,
    opts.addPower ?? null,
    opts.eye ?? null
  )
}
