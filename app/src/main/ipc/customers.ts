import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { hasPrescription, normalizePrescriptionInput } from '../lib/prescriptions'
import { matchingCustomers, movedAddressPrescription, normalizeCustomerPayload } from '../lib/customerData'
import { dateValue, integerValue, referenceId, textValue } from '../lib/mutationValidation'
import { logActivity, logFieldChanges } from '../lib/activityLog'
import { enableTextSearch } from '../lib/searchSql'
import { phoneQuery } from '../../shared/searchText'

type CustomerRecord = { id: number; name: string; phone: string | null; address: string | null; birthday: string | null; note: string | null }

function errorResult(err: unknown): { error: string } {
  return { error: err instanceof Error ? err.message : String(err) }
}

function customerId(value: unknown): number {
  const id = referenceId(rawDb(), 'customers', value, 'khách hàng', false)
  return id!
}

/**
 * Thông số mắt gõ nhầm vào ô Địa chỉ: chuyển thành một lần đo, giữ nguyên văn trong ghi chú,
 * để địa chỉ trống thay vì mất dữ liệu.
 */
function splitMisplacedPrescription(data: ReturnType<typeof normalizeCustomerPayload>): {
  data: ReturnType<typeof normalizeCustomerPayload>
  rx: ReturnType<typeof movedAddressPrescription>
} {
  const rx = movedAddressPrescription(data.address)
  if (!rx) return { data, rx: null }
  const sourceNote = ['[Thông số chuyển từ ô Địa chỉ]', rx.note, ...rx.warnings.map(w => `Cần kiểm tra: ${w}`)].join('\n')
  return { data: { ...data, address: null, note: [data.note, sourceNote].filter(Boolean).join('\n\n') }, rx }
}

/** Nhật ký ghi kèm tên khách, không chỉ mã số. */
function customerName(db: ReturnType<typeof rawDb>, id: number): string | null {
  return (db.prepare('SELECT name FROM customers WHERE id=?').get(id) as { name: string } | undefined)?.name ?? null
}

function insertMovedPrescription(id: number, rx: NonNullable<ReturnType<typeof movedAddressPrescription>>): void {
  const db = rawDb()
  const warnings = rx.warnings.map((w) => `Cần kiểm tra: ${w}`)
  const note = ['[Chuyển từ ô Địa chỉ]', rx.note, ...warnings].filter(Boolean).join('\n')
  if (db.prepare('SELECT id FROM prescriptions WHERE customer_id=? AND note=?').get(id, note)) return
  const inserted = db.prepare(`INSERT INTO prescriptions
      (customer_id, date, sph_od, cyl_od, axis_od, add_od, sph_os, cyl_os, axis_os, add_os, pd, lens_type, note, invoice_id)
      VALUES (@id, NULL, @sphOd, @cylOd, @axisOd, @addOd, @sphOs, @cylOs, @axisOs, @addOs, @pd, @lensType, @note, NULL)`)
    .run({ ...rx, id, note })
  logActivity(db, { entityType: 'prescription', entityId: Number(inserted.lastInsertRowid), entityName: customerName(db, id), action: 'create',
    note: `Chuyển thông số mắt ghi nhầm ở ô Địa chỉ của khách #${id}` })
}

/** Ngày ghé: đúng định dạng và không ở tương lai. */
function visitDateValue(value: unknown): string {
  const date = dateValue(value)
  if (date > dateValue(null)) throw new Error('Ngày ghé đang sau ngày hiện tại')
  return date
}

function insertVisit(db: ReturnType<typeof rawDb>, customerId: number, date: string, note: string | null): { id: number } {
  const row = db.prepare('INSERT INTO customer_visits (customer_id, date, note) VALUES (?, ?, ?) RETURNING id').get(customerId, date, note) as { id: number }
  logActivity(db, { entityType: 'customer', entityId: customerId, entityName: customerName(db, customerId), action: 'create',
    note: `Thêm lần ghé ${date}${note ? ` (${note})` : ''}` })
  return row
}

export function registerCustomers(): void {
  ipcMain.handle('customers:list', (_e, keyword) => {
    const kw = typeof keyword === 'string' ? keyword.trim().slice(0, 200) : ''
    const select = `SELECT c.*, (SELECT MAX(date) FROM invoices WHERE customer_id=c.id AND status<>'cancelled') AS lastPurchaseDate,
          (SELECT MAX(d) FROM (SELECT date AS d FROM customer_visits WHERE customer_id=c.id
            UNION ALL SELECT date FROM invoices WHERE customer_id=c.id AND status<>'cancelled' AND date IS NOT NULL)) AS lastVisitDate,
          (SELECT COUNT(*) FROM customer_visits WHERE customer_id=c.id)
            + (SELECT COUNT(*) FROM invoices WHERE customer_id=c.id AND status<>'cancelled' AND date IS NOT NULL) AS visitCount
          FROM customers c`
    if (!kw) return rawDb().prepare(`${select} ORDER BY id DESC`).all()
    // Tên không cần gõ dấu; số điện thoại gõ có dấu cách, dấu chấm hoặc +84 vẫn ra.
    return enableTextSearch(rawDb()).prepare(`${select} WHERE has_words(c.name || char(10) || IFNULL(c.phone,''), @kw)
          OR (@phone IS NOT NULL AND instr(replace(replace(replace(IFNULL(c.phone,''),' ',''),'.',''),'-',''), @phone) > 0)
          ORDER BY name COLLATE NOCASE`).all({ kw, phone: phoneQuery(kw) })
  })

  ipcMain.handle('customers:create', (_e, d) => {
    const db = rawDb()
    try {
      return db.transaction(() => {
        const { data, rx } = splitMisplacedPrescription(normalizeCustomerPayload(d))
        const matches = matchingCustomers(db, data.name, data.phone)
        if (matches.length) {
          throw new Error(`Đã có khách "${matches[0].name}" cùng số điện thoại. Hãy tìm và sửa hồ sơ đó thay vì tạo trùng.`)
        }
        const row = db.prepare(`INSERT INTO customers (name, phone, address, birthday, note)
            VALUES (@name, @phone, @address, @birthday, @note) RETURNING *`).get(data) as CustomerRecord
        logActivity(db, { entityType: 'customer', entityId: row.id, entityName: row.name, action: 'create' })
        // Ngày ghé trên form thêm khách = lần ghé đầu tiên.
        const firstVisit = d && typeof d === 'object' ? (d as Record<string, unknown>).visitDate : undefined
        if (firstVisit) insertVisit(db, row.id, visitDateValue(firstVisit), null)
        if (rx) insertMovedPrescription(row.id, rx)
        return { ...row, movedPrescription: !!rx }
      })()
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle('customers:update', (_e, id, d) => {
    const db = rawDb()
    try {
      return db.transaction(() => {
        const targetId = customerId(id)
        const before = db.prepare('SELECT * FROM customers WHERE id=?').get(targetId) as CustomerRecord
        const { data, rx } = splitMisplacedPrescription(normalizeCustomerPayload(d))
        const others = matchingCustomers(db, data.name, data.phone).filter((m) => m.id !== targetId)
        if (others.length) throw new Error(`Đã có hồ sơ khác "${others[0].name}" cùng tên và số điện thoại`)
        const row = db.prepare(`UPDATE customers SET name=@name, phone=@phone, address=@address, birthday=@birthday, note=@note
            WHERE id=@id RETURNING *`).get({ ...data, id: targetId }) as CustomerRecord
        logFieldChanges(db, 'customer', targetId, row.name,
          before as unknown as Record<string, unknown>, row as unknown as Record<string, unknown>,
          ['name', 'phone', 'address', 'birthday', 'note'])
        if (rx) insertMovedPrescription(targetId, rx)
        return { ...row, movedPrescription: !!rx }
      })()
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle('customers:delete', (_e, id) => {
    const db = rawDb()
    try {
      return db.transaction(() => {
        const targetId = customerId(id)
        const usage = db.prepare(`SELECT
            (SELECT COUNT(*) FROM invoices WHERE customer_id=@id) AS invoices,
            (SELECT COUNT(*) FROM prescriptions WHERE customer_id=@id) AS prescriptions`).get({ id: targetId }) as
          { invoices: number; prescriptions: number }
        // Xóa khách sẽ xóa dây chuyền lịch sử độ kính và cắt liên kết hóa đơn — không hoàn tác được.
        const points = (db.prepare('SELECT points FROM customers WHERE id=?').get(targetId) as { points: number }).points
        if (usage.invoices || usage.prescriptions || points) {
          throw new Error(`Khách đã có ${usage.invoices} hóa đơn và ${usage.prescriptions} lần đo; không xóa để giữ lịch sử. Hãy sửa thông tin thay vì xóa.`)
        }
        const row = db.prepare('SELECT * FROM customers WHERE id=?').get(targetId) as CustomerRecord
        db.prepare('DELETE FROM customers WHERE id=?').run(targetId)
        logActivity(db, { entityType: 'customer', entityId: targetId, entityName: row.name, action: 'delete', oldValue: row })
        return { ok: true }
      })()
    } catch (err) {
      return { ok: false, ...errorResult(err) }
    }
  })

  // Lịch sử lần ghé: ghé tay + mỗi hóa đơn (bỏ hóa đơn đã hủy). Mới nhất trước.
  ipcMain.handle('visits:byCustomer', (_e, id) => {
    const target = integerValue(id, 'Mã khách hàng', 1)
    return rawDb().prepare(`
      SELECT id, date, note, NULL AS invoiceCode FROM customer_visits WHERE customer_id=@id
      UNION ALL
      SELECT NULL, date, NULL, code FROM invoices WHERE customer_id=@id AND status<>'cancelled' AND date IS NOT NULL
      ORDER BY date DESC, id DESC`).all({ id: target })
  })

  ipcMain.handle('visits:create', (_e, d) => {
    const db = rawDb()
    try {
      if (!d || typeof d !== 'object') throw new Error('Thông tin lần ghé không hợp lệ')
      const input = d as Record<string, unknown>
      const targetId = customerId(input.customerId)
      const date = visitDateValue(input.date)
      const note = textValue(input.note, 'Ghi chú lần ghé')
      return db.transaction(() => insertVisit(db, targetId, date, note))()
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle('visits:delete', (_e, id) => {
    const db = rawDb()
    try {
      const target = integerValue(id, 'Mã lần ghé', 1)
      return db.transaction(() => {
        const row = db.prepare('SELECT * FROM customer_visits WHERE id=?').get(target) as { customer_id: number; date: string } | undefined
        if (!row) throw new Error('Không tìm thấy lần ghé')
        db.prepare('DELETE FROM customer_visits WHERE id=?').run(target)
        logActivity(db, { entityType: 'customer', entityId: row.customer_id, entityName: customerName(db, row.customer_id), action: 'delete', oldValue: row,
          note: `Xóa lần ghé ${row.date}` })
        return { ok: true }
      })()
    } catch (err) { return { ok: false, ...errorResult(err) } }
  })

  // Khách từng đo mắt, lâu chưa quay lại, chưa được gọi trong 3 tháng gần đây. Mới lỡ hẹn xếp trước.
  ipcMain.handle('reminders:list', (_e, months) => {
    const since = integerValue(months ?? 12, 'Số tháng', 1)
    if (since > 120) throw new Error('Số tháng không hợp lệ')
    return rawDb().prepare(`SELECT * FROM (
        SELECT c.id, c.name, c.phone,
          (SELECT MAX(date) FROM prescriptions WHERE customer_id=c.id) AS lastRxDate,
          (SELECT MAX(d) FROM (SELECT date AS d FROM customer_visits WHERE customer_id=c.id
            UNION ALL SELECT date FROM invoices WHERE customer_id=c.id AND status<>'cancelled'
            UNION ALL SELECT date FROM prescriptions WHERE customer_id=c.id)) AS lastSeenDate,
          (SELECT MAX(date) FROM customer_reminders WHERE customer_id=c.id) AS lastCallDate
        FROM customers c WHERE TRIM(IFNULL(c.phone,'')) <> '')
      WHERE lastRxDate IS NOT NULL AND date(lastSeenDate) <= date('now','localtime',@since)
        AND (lastCallDate IS NULL OR date(lastCallDate) <= date('now','localtime','-3 months'))
      ORDER BY lastSeenDate DESC, id DESC`).all({ since: `-${since} months` })
  })

  ipcMain.handle('reminders:done', (_e, id) => {
    const db = rawDb(), target = customerId(id)
    return db.transaction(() => {
      const row = db.prepare('INSERT INTO customer_reminders (customer_id, date) VALUES (?, ?) RETURNING id').get(target, dateValue(null)) as { id: number }
      logActivity(db, { entityType: 'customer', entityId: target, entityName: customerName(db, target), action: 'update', note: 'Đã gọi nhắc đo lại mắt' })
      return row
    })()
  })
  ipcMain.handle('reminders:undo', (_e, id) => {
    rawDb().prepare('DELETE FROM customer_reminders WHERE id=?').run(integerValue(id, 'Mã lần gọi', 1))
    return { ok: true }
  })

  // Lịch sử đơn kính của 1 khách
  ipcMain.handle('prescriptions:byCustomer', (_e, id) => {
    const target = integerValue(id, 'Mã khách hàng', 1)
    return rawDb().prepare('SELECT * FROM prescriptions WHERE customer_id=? ORDER BY id DESC').all(target)
  })

  ipcMain.handle('prescriptions:latest', (_e, id) => {
    const target = integerValue(id, 'Mã khách hàng', 1)
    return rawDb().prepare('SELECT * FROM prescriptions WHERE customer_id=? ORDER BY date DESC, id DESC LIMIT 1').get(target)
  })

  ipcMain.handle('prescriptions:create', (_e, d) => {
    const db = rawDb()
    try {
      if (!d || typeof d !== 'object') throw new Error('Thông tin độ kính không hợp lệ')
      const input = d as Record<string, unknown>
      const targetId = customerId(input.customerId)
      // "-125" → "-1.25"; trục/PD ngoài khoảng bị từ chối với thông báo rõ ràng.
      const rx = normalizePrescriptionInput(input)
      if (!hasPrescription(rx)) throw new Error('Chưa nhập độ nào')
      return db.transaction(() => {
      const row = db.prepare(`INSERT INTO prescriptions
           (customer_id, date, measured_by, sph_od, cyl_od, axis_od, add_od, sph_os, cyl_os, axis_os, add_os, pd, lens_type, note, invoice_id)
         VALUES
           (@customerId, @date, @measuredBy, @sphOd, @cylOd, @axisOd, @addOd, @sphOs, @cylOs, @axisOs, @addOs, @pd, @lensType, @note, NULL)
         RETURNING *`).get({ ...rx, note: rx.note || null, customerId: targetId, date: dateValue(input.date),
        measuredBy: textValue(input.measuredBy, 'Người đo') }) as { id: number }
      logActivity(db, { entityType: 'prescription', entityId: row.id, entityName: customerName(db, targetId), action: 'create', note: `Thêm lần đo cho khách #${targetId}` })
      return row
      })()
    } catch (err) {
      return errorResult(err)
    }
  })

  ipcMain.handle('prescriptions:delete', (_e, id) => {
    try {
      const target = integerValue(id, 'Mã đơn kính', 1)
      return rawDb().transaction(() => {
        const db = rawDb()
        const row = db.prepare('SELECT * FROM prescriptions WHERE id=?').get(target) as { invoice_id: number | null; customer_id: number } | undefined
        if (!row) throw new Error('Không tìm thấy lịch sử độ kính')
        if (row.invoice_id || db.prepare('SELECT 1 FROM invoice_items WHERE prescription_id=?').get(target)) {
          throw new Error('Độ kính đã gắn với dòng bán; cần giữ để đối chiếu lịch sử')
        }
        db.prepare('DELETE FROM prescriptions WHERE id=?').run(target)
        logActivity(db, { entityType: 'prescription', entityId: target, entityName: customerName(db, row.customer_id), action: 'delete', oldValue: row })
        return { ok: true }
      })()
    } catch (err) { return { ok: false, ...errorResult(err) } }
  })
}
