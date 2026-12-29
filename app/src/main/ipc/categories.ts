import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { catalogInput, deleteUnusedCatalog } from '../lib/catalogValidation'

export function registerCategories(): void {
  ipcMain.handle('categories:list', () =>
    rawDb().prepare('SELECT * FROM categories ORDER BY group_name, name COLLATE NOCASE').all()
  )

  ipcMain.handle('categories:create', (_e, data) => {
    const db = rawDb()
    return db.transaction(() => db.prepare('INSERT INTO categories (name, group_name) VALUES (@name, @groupName) RETURNING *')
      .get(catalogInput(db, 'categories', data)))()
  })
  ipcMain.handle('categories:update', (_e, id, data) => {
    const db = rawDb()
    return db.transaction(() => {
      const input = catalogInput(db, 'categories', data, id)
      const before = db.prepare('SELECT group_name FROM categories WHERE id=?').get(id) as { group_name: string | null }
      if (before.group_name !== input.groupName && db.prepare('SELECT 1 FROM products WHERE category_id=? LIMIT 1').get(id)) {
        throw new Error('Danh mục đã có sản phẩm; không thể đổi nhóm và làm sai cách quản lý tồn')
      }
      return db.prepare('UPDATE categories SET name=@name, group_name=@groupName WHERE id=@id RETURNING *').get({ ...input, id })
    })()
  })
  ipcMain.handle('categories:delete', (_e, id) => deleteUnusedCatalog(rawDb(), 'categories', id))
}
