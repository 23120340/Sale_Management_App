import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { hasPrescription } from '../lib/prescriptions'

export function registerCustomers(): void {
  ipcMain.handle('customers:list', (_e, keyword) => {
    if (keyword && String(keyword).trim()) {
      const kw = `%${String(keyword).trim()}%`
      return rawDb()
        .prepare(
          'SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY name COLLATE NOCASE'
        )
        .all(kw, kw)
    }
    return rawDb().prepare('SELECT * FROM customers ORDER BY id DESC').all()
  })

  ipcMain.handle('customers:create', (_e, d) =>
    rawDb()
      .prepare(
        `INSERT INTO customers (name, phone, address, birthday, note)
         VALUES (@name, @phone, @address, @birthday, @note) RETURNING *`
      )
      .get({
        name: d.name,
        phone: d.phone ?? null,
        address: d.address ?? null,
        birthday: d.birthday ?? null,
        note: d.note ?? null
      })
  )

  ipcMain.handle('customers:update', (_e, id, d) =>
    rawDb()
      .prepare(
        `UPDATE customers SET name=@name, phone=@phone, address=@address, birthday=@birthday, note=@note
         WHERE id=@id RETURNING *`
      )
      .get({
        id,
        name: d.name,
        phone: d.phone ?? null,
        address: d.address ?? null,
        birthday: d.birthday ?? null,
        note: d.note ?? null
      })
  )

  ipcMain.handle('customers:delete', (_e, id) => {
    rawDb().prepare('DELETE FROM customers WHERE id=?').run(id)
    return { ok: true }
  })

  // Lịch sử đơn kính của 1 khách
  ipcMain.handle('prescriptions:byCustomer', (_e, customerId) =>
    rawDb()
      .prepare('SELECT * FROM prescriptions WHERE customer_id=? ORDER BY id DESC')
      .all(customerId)
  )

  ipcMain.handle('prescriptions:latest', (_e, customerId) =>
    rawDb()
      .prepare('SELECT * FROM prescriptions WHERE customer_id=? ORDER BY date DESC, id DESC LIMIT 1')
      .get(customerId)
  )

  ipcMain.handle('prescriptions:create', (_e, d) => {
    if (!d?.customerId) return { error: 'Thiếu customerId' }
    if (!hasPrescription(d)) return { error: 'Chưa nhập độ nào' }
    return rawDb()
      .prepare(
        `INSERT INTO prescriptions
           (customer_id, date, measured_by, sph_od, cyl_od, axis_od, add_od, sph_os, cyl_os, axis_os, add_os, pd, lens_type, note, invoice_id)
         VALUES
           (@customerId, @date, @measuredBy, @sphOd, @cylOd, @axisOd, @addOd, @sphOs, @cylOs, @axisOs, @addOs, @pd, @lensType, @note, NULL)
         RETURNING *`
      )
      .get({
        customerId: d.customerId,
        date: d.date ?? new Date().toISOString().slice(0, 10),
        measuredBy: d.measuredBy ?? null,
        sphOd: d.sphOd ?? null,
        cylOd: d.cylOd ?? null,
        axisOd: d.axisOd ?? null,
        addOd: d.addOd ?? null,
        sphOs: d.sphOs ?? null,
        cylOs: d.cylOs ?? null,
        axisOs: d.axisOs ?? null,
        addOs: d.addOs ?? null,
        pd: d.pd ?? null,
        lensType: d.lensType ?? null,
        note: d.note ?? null
      })
  })

  ipcMain.handle('prescriptions:delete', (_e, id) => {
    rawDb().prepare('DELETE FROM prescriptions WHERE id=? AND invoice_id IS NULL').run(id)
    return { ok: true }
    // chặn xoá bản ghi đã gắn invoice_id để không phá lịch sử hóa đơn đã bán
  })
}
