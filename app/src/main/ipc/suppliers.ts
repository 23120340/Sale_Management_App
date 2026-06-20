import { ipcMain } from 'electron'
import { rawDb } from '../db'

export function registerSuppliers(): void {
  ipcMain.handle('suppliers:list', () =>
    rawDb().prepare('SELECT * FROM suppliers ORDER BY name COLLATE NOCASE').all()
  )

  ipcMain.handle('suppliers:create', (_e, d) =>
    rawDb()
      .prepare(
        'INSERT INTO suppliers (name, phone, address, note, is_official) VALUES (@name, @phone, @address, @note, @isOfficial) RETURNING *'
      )
      .get({
        name: d.name,
        phone: d.phone ?? null,
        address: d.address ?? null,
        note: d.note ?? null,
        isOfficial: d.isOfficial ? 1 : 0
      })
  )

  ipcMain.handle('suppliers:update', (_e, id, d) =>
    rawDb()
      .prepare(
        'UPDATE suppliers SET name=@name, phone=@phone, address=@address, note=@note, is_official=@isOfficial WHERE id=@id RETURNING *'
      )
      .get({
        id,
        name: d.name,
        phone: d.phone ?? null,
        address: d.address ?? null,
        note: d.note ?? null,
        isOfficial: d.isOfficial ? 1 : 0
      })
  )

  ipcMain.handle('suppliers:delete', (_e, id) => {
    rawDb().prepare('DELETE FROM suppliers WHERE id=?').run(id)
    return { ok: true }
  })
}
