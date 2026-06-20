import { ipcMain } from 'electron'
import { rawDb } from '../db'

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
}
