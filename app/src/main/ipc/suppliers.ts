import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { catalogInput, deleteUnusedCatalog } from '../lib/catalogValidation'

export function registerSuppliers(): void {
  ipcMain.handle('suppliers:list', () =>
    rawDb().prepare('SELECT * FROM suppliers ORDER BY name COLLATE NOCASE').all()
  )

  ipcMain.handle('suppliers:create', (_e, data) => {
    const db = rawDb()
    return db.transaction(() => db.prepare(`INSERT INTO suppliers (name, phone, address, note, is_official)
      VALUES (@name, @phone, @address, @note, @isOfficial) RETURNING *`)
      .get(catalogInput(db, 'suppliers', data)))()
  })
  ipcMain.handle('suppliers:update', (_e, id, data) => {
    const db = rawDb()
    return db.transaction(() => db.prepare(`UPDATE suppliers SET name=@name, phone=@phone, address=@address,
      note=@note, is_official=@isOfficial WHERE id=@id RETURNING *`)
      .get({ ...catalogInput(db, 'suppliers', data, id), id }))()
  })
  ipcMain.handle('suppliers:delete', (_e, id) => deleteUnusedCatalog(rawDb(), 'suppliers', id))
}
