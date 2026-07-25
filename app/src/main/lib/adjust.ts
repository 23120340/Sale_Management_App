import type Database from 'better-sqlite3'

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
  if (!opts.quantity || opts.quantity <= 0) return

  // Tra giá bán hiện tại của sản phẩm ứng với variantId (nếu có)
  let unitPrice = 0
  if (opts.variantId) {
    const row = db
      .prepare(
        `SELECT p.sale_price AS salePrice
         FROM variants v JOIN products p ON p.id = v.product_id
         WHERE v.id = ?`
      )
      .get(opts.variantId) as { salePrice: number } | undefined
    unitPrice = row?.salePrice ?? 0
  }
  const amount = opts.quantity * unitPrice

  const r = db
    .prepare(
      `INSERT INTO invoices (code, date, supplier_id, total, discount, final_total, paid, payment_method, status, delivered, source, note)
       VALUES (NULL, date('now','localtime'), @sid, @amount, 0, @amount, 0, '', 'completed', 1, 'dieu-chinh', @note)`
    )
    .run({ sid: opts.supplierId ?? null, note: opts.note, amount })
  const invId = Number(r.lastInsertRowid)
  db.prepare('UPDATE invoices SET code = ? WHERE id = ?').run('DC' + String(invId).padStart(6, '0'), invId)
  db.prepare(
    `INSERT INTO invoice_items (invoice_id, variant_id, line_type, quantity, unit_price, amount, sph, cyl, add_power, eye)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    invId,
    opts.variantId,
    opts.lineType,
    opts.quantity,
    unitPrice,
    amount,
    opts.sph ?? null,
    opts.cyl ?? null,
    opts.addPower ?? null,
    opts.eye ?? null
  )
}