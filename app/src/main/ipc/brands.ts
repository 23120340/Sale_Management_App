import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { catalogInput, deleteUnusedCatalog } from '../lib/catalogValidation'

export function registerBrands(): void {
  ipcMain.handle('brands:list', () =>
    rawDb()
      .prepare(
        `SELECT b.id, b.name, b.supplier_id AS supplierId, s.name AS supplierName
         FROM brands b LEFT JOIN suppliers s ON s.id = b.supplier_id
         ORDER BY b.name COLLATE NOCASE`
      )
      .all()
  )

  ipcMain.handle('brands:create', (_e, data) => {
    const db = rawDb()
    return db.transaction(() => db.prepare('INSERT INTO brands (name, supplier_id) VALUES (@name, @supplierId) RETURNING *')
      .get(catalogInput(db, 'brands', data)))()
  })
  ipcMain.handle('brands:update', (_e, id, data) => {
    const db = rawDb()
    return db.transaction(() => db.prepare('UPDATE brands SET name=@name, supplier_id=@supplierId WHERE id=@id RETURNING *')
      .get({ ...catalogInput(db, 'brands', data, id), id }))()
  })
  ipcMain.handle('brands:delete', (_e, id) => deleteUnusedCatalog(rawDb(), 'brands', id))
}
