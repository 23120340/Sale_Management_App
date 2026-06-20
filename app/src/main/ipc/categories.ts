import { ipcMain } from 'electron'
import { rawDb } from '../db'

export function registerCategories(): void {
  ipcMain.handle('categories:list', () =>
    rawDb().prepare('SELECT * FROM categories ORDER BY group_name, name COLLATE NOCASE').all()
  )

  ipcMain.handle('categories:create', (_e, d) =>
    rawDb()
      .prepare('INSERT INTO categories (name, group_name) VALUES (@name, @groupName) RETURNING *')
      .get({ name: d.name, groupName: d.groupName ?? null })
  )

  ipcMain.handle('categories:update', (_e, id, d) =>
    rawDb()
      .prepare('UPDATE categories SET name=@name, group_name=@groupName WHERE id=@id RETURNING *')
      .get({ id, name: d.name, groupName: d.groupName ?? null })
  )

  ipcMain.handle('categories:delete', (_e, id) => {
    rawDb().prepare('DELETE FROM categories WHERE id=?').run(id)
    return { ok: true }
  })
}
