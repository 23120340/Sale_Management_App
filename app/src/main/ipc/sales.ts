import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { adjustLensStockQuantity, newLensStockKey, resyncTrongInventory } from '../lib/lens'
import { activeVariant, dateValue, finiteNumber, integerValue, itemArray, queryLimit, recordInput, referenceId, textValue } from '../lib/mutationValidation'
import { hasPrescription, normalizePrescriptionInput } from '../lib/prescriptions'
import { findOrCreateCustomer } from '../lib/customerData'
import { logActivity } from '../lib/activityLog'
import { documentRequest, finishDocumentRequest } from '../lib/documentRequests'
import { validateScanSources, commitScanSources } from '../scan/store'
import { quantitiesByScan } from '../../shared/scanQuantity'
import { requireOwner } from '../lib/ownerPin'

const PAYMENT_METHODS = ['Tiền mặt', 'Chuyển khoản', 'Thẻ']
const money = (value: number): string => `${Math.round(value).toLocaleString('vi-VN')}đ`

/** Hóa đơn đã xóa thì không mở lại được: ghi ngày, khách, tiền và hàng vào nhật ký để còn tra lại. */
function deletedInvoiceNote(db: ReturnType<typeof rawDb>, invoice: { id: number; date?: string | null; customer_id: number | null; final_total: number; paid: number }): string {
  const customer = invoice.customer_id ? db.prepare('SELECT name, phone FROM customers WHERE id=?').get(invoice.customer_id) as { name: string; phone: string | null } | undefined : undefined
  const items = db.prepare(`SELECT ii.quantity, ii.line_type AS lineType, ii.sph, ii.cyl, ii.add_power AS addPower, ii.eye, p.name
    FROM invoice_items ii LEFT JOIN variants v ON v.id=ii.variant_id LEFT JOIN products p ON p.id=v.product_id WHERE ii.invoice_id=?`)
    .all(invoice.id) as { quantity: number; lineType: string | null; sph: string | null; cyl: string | null; addPower: string | null; eye: string | null; name: string | null }[]
  const goods = items.map((item) => {
    const degree = [item.eye && `mắt ${item.eye}`, item.sph && `SPH ${item.sph}`, item.cyl && `CYL ${item.cyl}`, item.addPower && `ADD ${item.addPower}`].filter(Boolean).join(' ')
    return `${item.name ?? item.lineType ?? 'Hàng'}${degree ? ` (${degree})` : ''} ×${item.quantity}`
  })
  return [
    `Ngày ${invoice.date ?? '—'}`,
    `Khách: ${customer ? [customer.name, customer.phone].filter(Boolean).join(' · ') : 'khách lẻ'}`,
    `Tổng tiền: ${Number(invoice.final_total).toLocaleString('vi-VN')} ₫`,
    ...(invoice.paid < invoice.final_total ? [`Khách mới trả: ${Number(invoice.paid).toLocaleString('vi-VN')} ₫`] : []),
    ...(goods.length ? [`Hàng: ${goods.join('; ')}`] : [])
  ].join('\n').slice(0, 4000)
}

export function registerSales(): void {
  ipcMain.handle('sales:create', (_e, data) => {
    const db = rawDb()
    const run = db.transaction(() => {
      const p = recordInput(data)
      const request=documentRequest(db,'sale',p)
      if(request?.previous)return request.previous
      const prescription = p.prescription == null ? null : normalizePrescriptionInput(p.prescription)
      const date = dateValue(p.date)
      let customerId = referenceId(db, 'customers', p.customerId, 'khách hàng')
      const customerName = textValue(p.customerName, 'Tên khách hàng')
      const seenScanIds=new Set<string>()
      const items = itemArray(p.items).map((item) => {
        const variant = activeVariant(db, item.variantId)
        if (item.productId != null && integerValue(item.productId, 'Mã sản phẩm', 1) !== variant.productId) {
          throw new Error('Biến thể không thuộc sản phẩm đã chọn')
        }
        const isLens = variant.groupName === 'Tròng'
        if ((item.lineType === 'Tròng') !== isLens) throw new Error(`Loại hàng không khớp danh mục: ${variant.productName}`)
        const quantity = integerValue(item.quantity, 'Số lượng bán', 1)
        const unitPrice = finiteNumber(item.unitPrice, 'Đơn giá bán')
        const lensKey = isLens ? newLensStockKey(db, {
          productId: variant.productId, sph: item.sph, cyl: item.cyl, addPower: item.addPower, eye: item.eye
        }) : null
        const scanIds=validateScanSources(db,item,p.requestKey,seenScanIds)
        const scanQuantities=quantitiesByScan({quantity,scanIds,scanQuantities:item.scanQuantities as Record<string,number>|undefined})
        return { variant, quantity, unitPrice, lensKey,scanIds,scanQuantities,
          lineType: isLens ? 'Tròng' : variant.groupName === 'Gọng' || variant.groupName === 'Kính mát' ? variant.groupName : 'Khác' }
      })
      const total = finiteNumber(items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0), 'Tổng tiền')
      const discount = finiteNumber(p.discount ?? 0, 'Giảm giá')
      if (discount > total) throw new Error('Giảm giá không được vượt tổng tiền')
      const finalTotal = total - discount
      const paid = finiteNumber(p.paid ?? finalTotal, 'Tiền đã thanh toán')
      if (paid > finalTotal) throw new Error('Tiền thanh toán không được vượt tiền phải trả')
      const paymentMethod = textValue(p.paymentMethod ?? 'Tiền mặt', 'Phương thức thanh toán', true)!
      if (!PAYMENT_METHODS.includes(paymentMethod)) throw new Error('Phương thức thanh toán không hợp lệ')
      if (p.delivered != null && typeof p.delivered !== 'boolean') throw new Error('Trạng thái giao hàng không hợp lệ')
      if (!customerId && customerName) {
        customerId = findOrCreateCustomer(db, { name: customerName, phone: p.customerPhone })
      }
      if (!customerId && textValue(p.customerPhone, 'Điện thoại khách hàng')) throw new Error('Cần nhập tên để lưu số điện thoại của khách')
      if (!customerId && hasPrescription(prescription)) throw new Error('Cần chọn khách hàng để lưu đơn kính')
      const r = db.prepare(`INSERT INTO invoices
        (code, date, customer_id, total, discount, final_total, paid, payment_method, note, status, delivered, source)
        VALUES (NULL, @date, @customerId, @total, @discount, @finalTotal, @paid, @paymentMethod, @note, 'completed', @delivered, 'pos')`)
        .run({ date, customerId, total, discount, finalTotal, paid, paymentMethod,
          note: textValue(p.note, 'Ghi chú'), delivered: p.delivered === false ? 0 : 1 })
      const invoiceId = Number(r.lastInsertRowid)
      const code = 'HD' + String(invoiceId).padStart(6, '0')
      db.prepare('UPDATE invoices SET code = ? WHERE id = ?').run(code, invoiceId)
      let prescriptionId: number | null = null
      if (customerId && hasPrescription(prescription)) {
        const rx = prescription!
        const pr = db.prepare(`INSERT INTO prescriptions
          (customer_id, date, sph_od, cyl_od, axis_od, add_od, sph_os, cyl_os, axis_os, add_os, pd, lens_type, note, invoice_id)
          VALUES (@customerId, @date, @sphOd, @cylOd, @axisOd, @addOd, @sphOs, @cylOs, @axisOs, @addOs, @pd, @lensType, @note, @invoiceId)`)
          .run({ customerId, date, sphOd: rx.sphOd ?? null, cylOd: rx.cylOd ?? null, axisOd: rx.axisOd ?? null,
            addOd: rx.addOd ?? null, sphOs: rx.sphOs ?? null, cylOs: rx.cylOs ?? null, axisOs: rx.axisOs ?? null,
            addOs: rx.addOs ?? null, pd: rx.pd ?? null, lensType: rx.lensType ?? null, note: rx.note ?? null, invoiceId })
        prescriptionId = Number(pr.lastInsertRowid)
      }
      const insItem = db.prepare(`INSERT INTO invoice_items
        (invoice_id, variant_id, line_type, stock_source, quantity, unit_price, amount, sph, cyl, add_power, eye, prescription_id)
        VALUES (@invoiceId, @variantId, @lineType, @stockSource, @quantity, @unitPrice, @amount, @sph, @cyl, @addPower, @eye, @prescriptionId)`)
      const subtractInventory = db.prepare('UPDATE inventory SET quantity=quantity-? WHERE variant_id=? AND quantity>=?')
      const lensProducts = new Set<number>()
      for (const item of items) {
        const { variant, quantity, unitPrice, lensKey, lineType } = item
        if (lensKey) {
          // The degree matrix is authoritative; absence of a degree means no stock.
          // Each mutation rechecks current stock, including repeated cart lines.
          adjustLensStockQuantity(db, lensKey, -quantity)
          lensProducts.add(variant.productId)
        } else if (subtractInventory.run(quantity, variant.id, quantity).changes !== 1) {
          throw new Error(`Không đủ tồn kho: ${variant.productName}`)
        }
        const inserted=insItem.run({ invoiceId, variantId: variant.id, lineType, stockSource: lensKey ? 'lens' : 'inventory', quantity, unitPrice, amount: quantity * unitPrice,
          sph: lensKey?.sph ?? null, cyl: lensKey && !lensKey.eye ? lensKey.cyl : null,
          addPower: lensKey?.addPower || null, eye: lensKey?.eye || null,
          prescriptionId: lensKey ? prescriptionId : null })
        commitScanSources(db,item.scanIds,invoiceId,Number(inserted.lastInsertRowid),code,item.scanQuantities)
      }
      for (const productId of lensProducts) resyncTrongInventory(db, productId)
      if (customerId) db.prepare('UPDATE customers SET points=points+? WHERE id=?').run(Math.floor(finalTotal / 10000), customerId)
      logActivity(db, { entityType: 'invoice', entityId: invoiceId, entityName: code, action: 'create',
        note: `Tạo hóa đơn ${code}: ${items.length} dòng, tổng tiền ${finalTotal}${paid < finalTotal ? `, đã cọc ${money(paid)}` : ''}` })
      const result={ id: invoiceId, code, finalTotal }
      finishDocumentRequest(db,'sale',request,result)
      return result
    })
    try { return run() } catch (err) { return { error: err instanceof Error ? err.message : String(err) } }
  })

  // Chi tiết từng sản phẩm đã bán (xuất kho) — giống file Excel, lọc theo gọng/tròng
  ipcMain.handle('sales:items', (_e, opts) => {
    const o = recordInput(opts ?? {}, 'Bộ lọc')
    const where: string[] = []
    const params: Record<string, unknown> = {}
    if (o.from) {
      where.push('date(inv.date) >= date(@from)')
      params.from = dateValue(o.from)
    }
    if (o.to) {
      where.push('date(inv.date) <= date(@to)')
      params.to = dateValue(o.to)
    }
    if (o.source) {
      where.push('inv.source = @source')
      params.source = textValue(o.source, 'Nguồn dữ liệu', true)
    } else {
      // Xuất kho không tính 'danh-ba' (trùng với xuất gọng/tròng)
      where.push("COALESCE(inv.source,'pos') <> 'danh-ba'")
    }
    if (o.kind === 'trong') where.push("IFNULL(c.group_name,'') = 'Tròng'")
    else if (o.kind === 'gong') where.push("IFNULL(c.group_name,'') <> 'Tròng'")
    if (params.from && params.to && String(params.from) > String(params.to)) throw new Error('Ngày bắt đầu phải trước ngày kết thúc')
    params.limit = queryLimit(o.limit, 100000)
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
    const o = recordInput(opts ?? {}, 'Bộ lọc')
    const where: string[] = []
    const params: Record<string, unknown> = {}
    if (o.source) {
      where.push('inv.source = @source')
      params.source = textValue(o.source, 'Nguồn dữ liệu', true)
    }
    if (o.from) {
      where.push('date(inv.date) >= date(@from)')
      params.from = dateValue(o.from)
    }
    if (o.to) {
      where.push('date(inv.date) <= date(@to)')
      params.to = dateValue(o.to)
    }
    const sql = `SELECT inv.id, inv.code, inv.date, inv.final_total AS finalTotal, inv.paid, inv.discount,
                inv.payment_method AS paymentMethod, inv.status, inv.delivered, inv.source,
                c.name AS customerName, c.phone AS customerPhone, s.name AS supplierName,
                (SELECT COALESCE(SUM(quantity),0) FROM invoice_items WHERE invoice_id = inv.id) AS qty
         FROM invoices inv
         LEFT JOIN customers c ON c.id = inv.customer_id
         LEFT JOIN suppliers s ON s.id=inv.supplier_id
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY inv.id DESC
         LIMIT @limit`
    if (params.from && params.to && String(params.from) > String(params.to)) throw new Error('Ngày bắt đầu phải trước ngày kết thúc')
    params.limit = queryLimit(o.limit, 500)
    return rawDb().prepare(sql).all(params)
  })

  ipcMain.handle('sales:setDelivered', (_e, id, delivered) => {
    const db = rawDb()
    referenceId(db, 'invoices', id, 'hóa đơn', false)
    if (typeof delivered !== 'boolean') throw new Error('Trạng thái giao hàng không hợp lệ')
    if ((db.prepare('SELECT source FROM invoices WHERE id=?').get(id) as { source: string | null }).source === 'tra-ncc') {
      throw new Error('Phiếu trả nhà cung cấp không có trạng thái giao kính cho khách')
    }
    db.prepare('UPDATE invoices SET delivered = ? WHERE id = ?').run(delivered ? 1 : 0, id)
    return { ok: true }
  })

  /** Thu thêm tiền của đơn đã cọc; `expectedPaid` là số người bán đang thấy, để bấm lại sau khi rớt mạng không thu hai lần. */
  ipcMain.handle('sales:collect', (_e, data) => {
    const db = rawDb()
    const run = db.transaction(() => {
      const p = recordInput(data)
      const id = referenceId(db, 'invoices', p.id, 'hóa đơn', false)!
      const inv = db.prepare('SELECT code, paid, final_total AS finalTotal, status, source, delivered FROM invoices WHERE id=?').get(id) as
        { code: string | null; paid: number; finalTotal: number; status: string; source: string | null; delivered: number }
      if (inv.status === 'cancelled' || (inv.source ?? 'pos') !== 'pos') throw new Error('Chứng từ này không thu tiền của khách')
      if (inv.paid !== finiteNumber(p.expectedPaid, 'Số tiền đã trả')) throw new Error('Đơn này vừa được thu tiền. Hãy xem lại số còn thiếu.')
      const amount = finiteNumber(p.amount, 'Số tiền thu')
      if (amount <= 0) throw new Error('Chưa nhập số tiền thu')
      if (inv.paid + amount > inv.finalTotal) throw new Error('Số tiền thu lớn hơn số còn thiếu')
      const method = textValue(p.method, 'Cách trả tiền', true)!
      if (!PAYMENT_METHODS.includes(method)) throw new Error('Phương thức thanh toán không hợp lệ')
      const paid = inv.paid + amount, delivered = p.deliver === true ? 1 : inv.delivered
      db.prepare('UPDATE invoices SET paid=?, delivered=? WHERE id=?').run(paid, delivered, id)
      const left = inv.finalTotal - paid
      logActivity(db, { entityType: 'invoice', entityId: id, entityName: inv.code, action: 'update', field: 'paid', oldValue: inv.paid, newValue: paid,
        note: `Thu thêm ${money(amount)} (${method}), ${left > 0 ? `còn thiếu ${money(left)}` : 'đã trả đủ'}` })
      return { ok: true, paid, left }
    })
    try { return run() } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) } }
  })

  // Đã giao kính mà khách chưa trả đủ
  ipcMain.handle('sales:debts', () =>
    rawDb().prepare(`SELECT inv.id, inv.code, inv.date, inv.final_total AS finalTotal, inv.paid, c.name AS customerName, c.phone AS customerPhone
      FROM invoices inv LEFT JOIN customers c ON c.id = inv.customer_id
      WHERE inv.delivered = 1 AND inv.paid < inv.final_total AND inv.status != 'cancelled' AND COALESCE(inv.source,'pos') = 'pos'
      ORDER BY inv.date, inv.id`).all())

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
         WHERE inv.delivered = 0 AND inv.status != 'cancelled' AND COALESCE(inv.source,'pos') <> 'tra-ncc'
         ORDER BY inv.date, inv.id`
      )
      .all()
  )

  ipcMain.handle('sales:get', (_e, id) => {
    const db = rawDb()
    const invoice = db
      .prepare(
        `SELECT inv.*, c.name AS customerName, c.phone AS customerPhone, c.address AS customerAddress, s.name AS supplierName
         FROM invoices inv LEFT JOIN customers c ON c.id = inv.customer_id LEFT JOIN suppliers s ON s.id=inv.supplier_id WHERE inv.id = ?`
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
  ipcMain.handle('sales:delete', (_e, id: number, token) => {
    requireOwner(token)
    const db = rawDb()
    const run = db.transaction(() => {
      referenceId(db, 'invoices', id, 'hóa đơn', false)
      const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as
        | { id: number; code: string | null; date: string | null; source: string | null; customer_id: number | null; final_total: number; paid: number; status: string }
        | undefined
      if (!invoice) return { ok: false, error: 'Không tìm thấy hóa đơn' }
      if (invoice.source === 'dieu-chinh') throw new Error('Phiếu điều chỉnh tồn cần sửa bằng một điều chỉnh mới để giữ lịch sử audit')
      if (invoice.source === 'tra-ncc') throw new Error('Phiếu trả nhà cung cấp đã đối chiếu cần giữ để audit; không xóa như hóa đơn bán')

      const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(id) as {
        variant_id: number | null
        line_type: string | null
        stock_source: string | null
        quantity: number
        sph: string | null
        cyl: string | null
        add_power: string | null
        eye: string | null
      }[]

      // Chỉ hoàn tồn cho hóa đơn từng thực sự trừ tồn lúc tạo (nguồn 'pos' — bán tại quầy).
      // Hóa đơn nhập Excel (xuat-gong/xuat-trong/danh-ba) không trừ tồn lúc import nên không được cộng lại.
      const isPos = (!invoice.source || invoice.source === 'pos') && invoice.status !== 'cancelled'

      if (isPos) {
        const addInv = db.prepare('UPDATE inventory SET quantity = ? WHERE variant_id = ?')
        const getPid = db.prepare('SELECT product_id AS pid FROM variants WHERE id = ?')
        const trongProducts = new Set<number>()

        for (const it of items) {
          if (!it.variant_id) continue
          referenceId(db, 'variants', it.variant_id, 'biến thể cần hoàn tồn', false)
          const quantity = integerValue(it.quantity, 'Số lượng hoàn tồn', 1)
          if (it.stock_source == null) {
            // Old POS code clamped overselling and sometimes skipped a lens
            // deduction. Current matrices cannot prove what it deducted then.
            throw new Error('Hóa đơn cũ chưa ghi nguồn trừ tồn; cần đối soát trước khi xóa để tránh hoàn tồn sai')
          }
          if (it.stock_source === 'lens') {
            if (it.eye && it.sph != null && it.add_power != null) {
              const pid = getPid.get(it.variant_id) as { pid: number } | undefined
              if (pid) {
                adjustLensStockQuantity(db, { productId: pid.pid, sph: it.sph, addPower: it.add_power, eye: it.eye }, quantity, true)
                trongProducts.add(pid.pid)
              }
            } else if (it.sph != null && it.cyl != null) {
              const pid = getPid.get(it.variant_id) as { pid: number } | undefined
              if (pid) {
                adjustLensStockQuantity(db, { productId: pid.pid, sph: it.sph, cyl: it.cyl }, quantity, true)
                trongProducts.add(pid.pid)
              }
            } else {
              throw new Error('Dòng hoàn tồn tròng thiếu số độ; cần đối soát dữ liệu trước khi xóa')
            }
          } else if (it.stock_source === 'inventory') {
            const current = db.prepare('SELECT quantity FROM inventory WHERE variant_id=?').get(it.variant_id) as { quantity: number } | undefined
            if (!current) throw new Error('Thiếu dòng tồn kho để hoàn; hóa đơn được giữ lại để đối soát')
            const restored = integerValue(integerValue(current.quantity, 'Tồn hiện tại', -Number.MAX_SAFE_INTEGER) + quantity, 'Tồn sau hoàn', -Number.MAX_SAFE_INTEGER)
            if (addInv.run(restored, it.variant_id).changes !== 1) throw new Error('Không thể hoàn tồn kho; hóa đơn chưa được xóa')
          } else throw new Error('Nguồn trừ tồn của dòng hàng không hợp lệ')
        }
        for (const pid of trongProducts) resyncTrongInventory(db, pid)

        // Hoàn điểm tích lũy đã cộng lúc tạo (không cho âm)
        if (invoice.customer_id) {
          const pointsToRevert = Math.floor(invoice.final_total / 10000)
          db.prepare('UPDATE customers SET points = MAX(0, points - ?) WHERE id = ?').run(pointsToRevert, invoice.customer_id)
        }
      }

      const content = deletedInvoiceNote(db, invoice)
      db.prepare('UPDATE prescriptions SET invoice_id = NULL WHERE invoice_id = ?').run(id)
      db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(id)
      db.prepare('DELETE FROM invoices WHERE id = ?').run(id)
      
      logActivity(db, {
        entityType: 'invoice',
        entityId: invoice.id,
        entityName: invoice.code ?? null,
        action: 'delete',
        note: `${isPos ? 'Đã hoàn lại tồn kho' : 'Không hoàn tồn (hóa đơn nhập Excel)'}\n${content}`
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
