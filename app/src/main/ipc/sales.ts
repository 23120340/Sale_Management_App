import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { resyncTrongInventory } from '../lib/lens'
import { hasPrescription } from '../lib/prescriptions'
import { logActivity } from '../lib/activityLog'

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
      const items: {
        variantId: number | null
        lineType: string
        quantity: number
        unitPrice: number
        sph?: string | null
        cyl?: string | null
        addPower?: string | null
        eye?: string | null
      }[] = p.items ?? []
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
        `INSERT INTO invoice_items (invoice_id, variant_id, line_type, quantity, unit_price, amount, sph, cyl, add_power, eye, prescription_id)
         VALUES (@invoiceId, @variantId, @lineType, @quantity, @unitPrice, @amount, @sph, @cyl, @addPower, @eye, @prescriptionId)`
      )
      // Gọng/kính mát: trừ thẳng inventory (không cho âm)
      const updInv = db.prepare('UPDATE inventory SET quantity = MAX(0, quantity - ?) WHERE variant_id = ?')
      // Đơn tròng: trừ theo Cận/Loạn (khớp theo trị số, không cho âm)
      const lensDec = db.prepare(
        `UPDATE lens_stock SET quantity = MAX(0, quantity - @qty)
         WHERE product_id = (SELECT product_id FROM variants WHERE id = @variantId)
           AND add_power = '' AND eye = ''
           AND CAST(sph AS REAL) = CAST(@sph AS REAL) AND CAST(cyl AS REAL) = CAST(@cyl AS REAL)`
      )
      // Đa/hai tròng: trừ theo Cận × ADD × mắt (mỗi mắt là 1 miếng riêng)
      const lensDecMulti = db.prepare(
        `UPDATE lens_stock SET quantity = MAX(0, quantity - @qty)
         WHERE product_id = (SELECT product_id FROM variants WHERE id = @variantId)
           AND cyl = '' AND eye = @eye
           AND CAST(sph AS REAL) = CAST(@sph AS REAL) AND CAST(add_power AS REAL) = CAST(@addPower AS REAL)`
      )
      const getPid = db.prepare('SELECT product_id AS pid FROM variants WHERE id = ?')
      const trongProducts = new Set<number>()
      const rx = (p.prescription ?? {}) as Record<string, unknown>
      for (const it of items) {
        const qty = Number(it.quantity) || 0
        const price = Number(it.unitPrice) || 0
        const isTrong = it.lineType === 'Tròng'
        const eye = it.eye != null && String(it.eye).trim() !== '' ? String(it.eye) : ''
        const addPower = it.addPower != null && String(it.addPower).trim() !== '' ? String(it.addPower) : ''
        const isMulti = isTrong && eye !== ''
        const sph =
          it.sph != null && String(it.sph).trim() !== ''
            ? String(it.sph)
            : !isMulti && rx.sphOd
              ? String(rx.sphOd)
              : null
        const cyl = isMulti
          ? null
          : it.cyl != null && String(it.cyl).trim() !== ''
            ? String(it.cyl)
            : rx.cylOd
              ? String(rx.cylOd)
              : null
        insItem.run({
          invoiceId,
          variantId: it.variantId ?? null,
          lineType: it.lineType ?? null,
          quantity: qty,
          unitPrice: price,
          amount: qty * price,
          sph: isTrong ? sph : null,
          cyl: isTrong && !isMulti ? cyl : null,
          addPower: isMulti ? addPower : null,
          eye: isMulti ? eye : null,
          prescriptionId: isTrong ? prescriptionId : null
        })
        if (!it.variantId) continue
        if (isTrong) {
          // Trừ tồn theo số độ; tồn loại tròng sẽ được resync = SUM(lens_stock) sau vòng lặp
          if (sph != null) {
            if (isMulti) lensDecMulti.run({ qty, variantId: it.variantId, sph, addPower, eye })
            else if (cyl != null) lensDec.run({ qty, variantId: it.variantId, sph, cyl })
          }
          const pid = getPid.get(it.variantId) as { pid: number } | undefined
          if (pid) trongProducts.add(pid.pid)
        } else {
          updInv.run(qty, it.variantId)
        }
      }
      // Đồng bộ lại tồn cho các loại tròng đã bán (inventory = SUM(lens_stock))
      for (const pid of trongProducts) resyncTrongInventory(db, pid)

      // 6) Cộng điểm tích lũy (1 điểm / 10.000đ)
      if (customerId) {
        db.prepare('UPDATE customers SET points = points + ? WHERE id = ?').run(
          Math.floor(finalTotal / 10000),
          customerId
        )
      }

      return { id: invoiceId, code, finalTotal }
    })
    try {
      return run(d)
    } catch (err) {
      return { error: String(err instanceof Error ? err.message : err) }
    }
  })

  // Chi tiết từng sản phẩm đã bán (xuất kho) — giống file Excel, lọc theo gọng/tròng
  ipcMain.handle('sales:items', (_e, opts) => {
    const o = (opts ?? {}) as { kind?: string; from?: string; to?: string; source?: string; limit?: number }
    const where: string[] = []
    const params: Record<string, unknown> = {}
    if (o.from) {
      where.push('date(inv.date) >= date(@from)')
      params.from = o.from
    }
    if (o.to) {
      where.push('date(inv.date) <= date(@to)')
      params.to = o.to
    }
    if (o.source) {
      where.push('inv.source = @source')
      params.source = o.source
    } else {
      // Xuất kho không tính 'danh-ba' (trùng với xuất gọng/tròng)
      where.push("COALESCE(inv.source,'pos') <> 'danh-ba'")
    }
    if (o.kind === 'trong') where.push("IFNULL(c.group_name,'') = 'Tròng'")
    else if (o.kind === 'gong') where.push("IFNULL(c.group_name,'') <> 'Tròng'")
    params.limit = o.limit ?? 100000
    return rawDb()
      .prepare(
        `SELECT ii.id, inv.id AS invoiceId, inv.code, inv.date, inv.source,
                ii.line_type AS lineType, ii.quantity AS qty, ii.unit_price AS unitPrice, ii.amount,
                ii.sph, ii.cyl, ii.add_power AS addPower, ii.eye,
                COALESCE(v.sku, p.sku) AS sku,
                COALESCE(p.name, ii.line_type) AS productName, b.name AS brandName,
                COALESCE(s.name, si.name) AS supplierName,
                c.group_name AS categoryGroup, cu.name AS customerName
        FROM invoice_items ii
        JOIN invoices inv ON inv.id = ii.invoice_id
        LEFT JOIN variants v ON v.id = ii.variant_id
        LEFT JOIN products p ON p.id = v.product_id
        LEFT JOIN brands b ON b.id = p.brand_id
        LEFT JOIN suppliers s ON s.id = p.supplier_id
        LEFT JOIN suppliers si ON si.id = inv.supplier_id
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN customers cu ON cu.id = inv.customer_id
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
        ORDER BY inv.id DESC, ii.id DESC LIMIT @limit`
      )
      .all(params)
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

  // Xóa hóa đơn ghi nhầm — hoàn tồn kho nếu hóa đơn từng trừ tồn (nguồn 'pos')
  ipcMain.handle('sales:delete', (_e, id: number) => {
    const db = rawDb()
    const run = db.transaction(() => {
      const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as
        | { id: number; code: string | null; source: string | null; customer_id: number | null; final_total: number }
        | undefined
      if (!invoice) return { ok: false, error: 'Không tìm thấy hóa đơn' }

      const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(id) as {
        variant_id: number | null
        line_type: string | null
        quantity: number
        sph: string | null
        cyl: string | null
        add_power: string | null
        eye: string | null
      }[]

      // Chỉ hoàn tồn cho hóa đơn từng thực sự trừ tồn lúc tạo (nguồn 'pos' — bán tại quầy).
      // Hóa đơn nhập Excel (xuat-gong/xuat-trong/danh-ba) không trừ tồn lúc import nên không được cộng lại.
      const isPos = !invoice.source || invoice.source === 'pos'

      if (isPos) {
        const addInv = db.prepare('UPDATE inventory SET quantity = quantity + ? WHERE variant_id = ?')
        const lensInc = db.prepare(
          `UPDATE lens_stock SET quantity = quantity + @qty
           WHERE product_id = (SELECT product_id FROM variants WHERE id = @variantId)
             AND add_power = '' AND eye = ''
             AND CAST(sph AS REAL) = CAST(@sph AS REAL) AND CAST(cyl AS REAL) = CAST(@cyl AS REAL)`
        )
        const lensIncMulti = db.prepare(
          `UPDATE lens_stock SET quantity = quantity + @qty
           WHERE product_id = (SELECT product_id FROM variants WHERE id = @variantId)
             AND cyl = '' AND eye = @eye
             AND CAST(sph AS REAL) = CAST(@sph AS REAL) AND CAST(add_power AS REAL) = CAST(@addPower AS REAL)`
        )
        const getPid = db.prepare('SELECT product_id AS pid FROM variants WHERE id = ?')
        const trongProducts = new Set<number>()

        for (const it of items) {
          if (!it.variant_id) continue
          const isTrong = it.line_type === 'Tròng'
          if (isTrong) {
            if (it.eye) {
              lensIncMulti.run({ qty: it.quantity, variantId: it.variant_id, sph: it.sph, addPower: it.add_power, eye: it.eye })
            } else if (it.sph != null && it.cyl != null) {
              lensInc.run({ qty: it.quantity, variantId: it.variant_id, sph: it.sph, cyl: it.cyl })
            }
            const pid = getPid.get(it.variant_id) as { pid: number } | undefined
            if (pid) trongProducts.add(pid.pid)
          } else {
            addInv.run(it.quantity, it.variant_id)
          }
        }
        for (const pid of trongProducts) resyncTrongInventory(db, pid)

        // Hoàn điểm tích lũy đã cộng lúc tạo (không cho âm)
        if (invoice.customer_id) {
          const pointsToRevert = Math.floor(invoice.final_total / 10000)
          db.prepare('UPDATE customers SET points = MAX(0, points - ?) WHERE id = ?').run(pointsToRevert, invoice.customer_id)
        }
      }

      db.prepare('DELETE FROM prescriptions WHERE invoice_id = ?').run(id)
      db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id)
      db.prepare('DELETE FROM invoices WHERE id = ?').run(id)
      
      logActivity(db, {
        entityType: 'invoice',
        entityId: invoice.id,
        entityName: invoice.code ?? null,
        action: 'delete',
        note: isPos ? 'Đã hoàn lại tồn kho' : 'Không hoàn tồn (hóa đơn nhập Excel)'
      })

      return { ok: true, restockedInventory: isPos }
    })
    try {
      return run()
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) }
    }
  })
}
