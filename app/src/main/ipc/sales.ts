import { ipcMain } from 'electron'
import { rawDb } from '../db'

function hasPrescription(rx: Record<string, unknown> | undefined | null): boolean {
  if (!rx) return false
  return Object.values(rx).some((v) => v !== null && v !== undefined && String(v).trim() !== '')
}

export function registerSales(): void {
  ipcMain.handle('sales:create', (_e, d) => {
    const db = rawDb()
    const run = db.transaction((p) => {
      // 1) Khách hàng: dùng id có sẵn, hoặc tạo mới từ tên/sđt
      let customerId: number | null = p.customerId ?? null
      if (!customerId && p.customerName && String(p.customerName).trim()) {
        const c = db
          .prepare('INSERT INTO customers (name, phone) VALUES (?, ?)')
          .run(String(p.customerName).trim(), p.customerPhone ?? null)
        customerId = Number(c.lastInsertRowid)
      }

      // 2) Tính tiền
      const items: { variantId: number | null; lineType: string; quantity: number; unitPrice: number }[] =
        p.items ?? []
      let total = 0
      for (const it of items) total += (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)
      const discount = Number(p.discount) || 0
      const finalTotal = Math.max(0, total - discount)
      const paid = p.paid != null ? Number(p.paid) : finalTotal

      // 3) Hóa đơn
      const r = db
        .prepare(
          `INSERT INTO invoices (code, date, customer_id, total, discount, final_total, paid, payment_method, note, status, delivered, source)
           VALUES (NULL, @date, @customerId, @total, @discount, @finalTotal, @paid, @paymentMethod, @note, 'completed', @delivered, 'pos')`
        )
        .run({
          date: p.date ?? new Date().toISOString().slice(0, 10),
          customerId,
          total,
          discount,
          finalTotal,
          paid,
          paymentMethod: p.paymentMethod ?? 'Tiền mặt',
          note: p.note ?? null,
          delivered: p.delivered === false ? 0 : 1
        })
      const invoiceId = Number(r.lastInsertRowid)
      const code = 'HD' + String(invoiceId).padStart(6, '0')
      db.prepare('UPDATE invoices SET code = ? WHERE id = ?').run(code, invoiceId)

      // 4) Đơn kính (nếu có và có khách)
      let prescriptionId: number | null = null
      if (customerId && hasPrescription(p.prescription)) {
        const rx = p.prescription
        const pr = db
          .prepare(
            `INSERT INTO prescriptions
               (customer_id, date, sph_od, cyl_od, axis_od, add_od, sph_os, cyl_os, axis_os, add_os, pd, lens_type, note, invoice_id)
             VALUES
               (@customerId, @date, @sphOd, @cylOd, @axisOd, @addOd, @sphOs, @cylOs, @axisOs, @addOs, @pd, @lensType, @note, @invoiceId)`
          )
          .run({
            customerId,
            date: p.date ?? new Date().toISOString().slice(0, 10),
            sphOd: rx.sphOd ?? null,
            cylOd: rx.cylOd ?? null,
            axisOd: rx.axisOd ?? null,
            addOd: rx.addOd ?? null,
            sphOs: rx.sphOs ?? null,
            cylOs: rx.cylOs ?? null,
            axisOs: rx.axisOs ?? null,
            addOs: rx.addOs ?? null,
            pd: rx.pd ?? null,
            lensType: rx.lensType ?? null,
            note: rx.note ?? null,
            invoiceId
          })
        prescriptionId = Number(pr.lastInsertRowid)
      }

      // 5) Chi tiết + trừ tồn
      const insItem = db.prepare(
        `INSERT INTO invoice_items (invoice_id, variant_id, line_type, quantity, unit_price, amount, prescription_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      const updInv = db.prepare('UPDATE inventory SET quantity = quantity - ? WHERE variant_id = ?')
      for (const it of items) {
        const qty = Number(it.quantity) || 0
        const price = Number(it.unitPrice) || 0
        insItem.run(
          invoiceId,
          it.variantId ?? null,
          it.lineType ?? null,
          qty,
          price,
          qty * price,
          it.lineType === 'Tròng' ? prescriptionId : null
        )
        if (it.variantId) updInv.run(qty, it.variantId)
      }

      // 6) Cộng điểm tích lũy (1 điểm / 10.000đ)
      if (customerId) {
        db.prepare('UPDATE customers SET points = points + ? WHERE id = ?').run(
          Math.floor(finalTotal / 10000),
          customerId
        )
      }

      return { id: invoiceId, code, finalTotal }
    })
    return run(d)
  })

  ipcMain.handle('sales:list', (_e, opts) => {
    const o = (opts ?? {}) as { source?: string; from?: string; to?: string; limit?: number }
    const where: string[] = []
    const params: Record<string, unknown> = {}
    if (o.source) {
      where.push('inv.source = @source')
      params.source = o.source
    }
    if (o.from) {
      where.push('date(inv.date) >= date(@from)')
      params.from = o.from
    }
    if (o.to) {
      where.push('date(inv.date) <= date(@to)')
      params.to = o.to
    }
    const sql = `SELECT inv.id, inv.code, inv.date, inv.final_total AS finalTotal, inv.discount,
                inv.payment_method AS paymentMethod, inv.status, inv.delivered, inv.source,
                c.name AS customerName, c.phone AS customerPhone,
                (SELECT COALESCE(SUM(quantity),0) FROM invoice_items WHERE invoice_id = inv.id) AS qty
         FROM invoices inv
         LEFT JOIN customers c ON c.id = inv.customer_id
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY inv.id DESC
         LIMIT @limit`
    params.limit = o.limit ?? 500
    return rawDb().prepare(sql).all(params)
  })

  ipcMain.handle('sales:setDelivered', (_e, id, delivered) => {
    rawDb().prepare('UPDATE invoices SET delivered = ? WHERE id = ?').run(delivered ? 1 : 0, id)
    return { ok: true }
  })

  // Đơn kính chưa giao cho khách (chưa trả)
  ipcMain.handle('sales:undelivered', () =>
    rawDb()
      .prepare(
        `SELECT inv.id, inv.code, inv.date, inv.final_total AS finalTotal, inv.paid,
                c.name AS customerName, c.phone AS customerPhone,
                rx.sph_od AS sphOd, rx.sph_os AS sphOs, rx.note AS rxNote,
                (SELECT GROUP_CONCAT(COALESCE(p.name, ii.line_type), ', ')
                 FROM invoice_items ii LEFT JOIN variants v ON v.id=ii.variant_id
                 LEFT JOIN products p ON p.id=v.product_id WHERE ii.invoice_id=inv.id) AS items
         FROM invoices inv
         LEFT JOIN customers c ON c.id = inv.customer_id
         LEFT JOIN prescriptions rx ON rx.invoice_id = inv.id
         WHERE inv.delivered = 0 AND inv.status != 'cancelled'
         ORDER BY inv.date, inv.id`
      )
      .all()
  )

  ipcMain.handle('sales:get', (_e, id) => {
    const db = rawDb()
    const invoice = db
      .prepare(
        `SELECT inv.*, c.name AS customerName, c.phone AS customerPhone, c.address AS customerAddress
         FROM invoices inv LEFT JOIN customers c ON c.id = inv.customer_id WHERE inv.id = ?`
      )
      .get(id)
    const items = db
      .prepare(
        `SELECT ii.*, p.name AS productName, COALESCE(v.sku, p.sku) AS sku
         FROM invoice_items ii
         LEFT JOIN variants v ON v.id = ii.variant_id
         LEFT JOIN products p ON p.id = v.product_id
         WHERE ii.invoice_id = ?`
      )
      .all(id)
    const prescription = db.prepare('SELECT * FROM prescriptions WHERE invoice_id = ? LIMIT 1').get(id)
    return { invoice, items, prescription }
  })
}
