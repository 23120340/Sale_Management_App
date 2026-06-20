import { ipcMain } from 'electron'
import { rawDb } from '../db'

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

  ipcMain.handle('brands:create', (_e, d) =>
    rawDb()
      .prepare('INSERT INTO brands (name, supplier_id) VALUES (@name, @supplierId) RETURNING *')
      .get({ name: d.name, supplierId: d.supplierId ?? null })
  )

  ipcMain.handle('brands:update', (_e, id, d) =>
    rawDb()
      .prepare('UPDATE brands SET name=@name, supplier_id=@supplierId WHERE id=@id RETURNING *')
      .get({ id, name: d.name, supplierId: d.supplierId ?? null })
  )

  ipcMain.handle('brands:delete', (_e, id) => {
    rawDb().prepare('DELETE FROM brands WHERE id=?').run(id)
    return { ok: true }
  })
}
