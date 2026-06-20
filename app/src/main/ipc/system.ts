import { app, ipcMain, shell } from 'electron'
import { rawDb } from '../db'

export function registerSystem(): void {
  ipcMain.handle('system:version', () => app.getVersion())

  // Tìm kiếm toàn cục: sản phẩm + khách hàng
  ipcMain.handle('search:global', (_e, keyword) => {
    const kw = String(keyword ?? '').trim()
    if (!kw) return { products: [], customers: [] }
    const like = `%${kw}%`
    const products = rawDb()
      .prepare(
        `SELECT p.id, p.name, p.sku, b.name AS brandName, s.name AS supplierName,
                COALESCE((SELECT SUM(i.quantity) FROM variants v JOIN inventory i ON i.variant_id=v.id WHERE v.product_id=p.id),0) AS stock
         FROM products p LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN suppliers s ON s.id=p.supplier_id
         WHERE p.name LIKE ? OR p.sku LIKE ? OR b.name LIKE ? LIMIT 8`
      )
      .all(like, like, like)
    const customers = rawDb()
      .prepare('SELECT id, name, phone FROM customers WHERE name LIKE ? OR phone LIKE ? LIMIT 8')
      .all(like, like)
    return { products, customers }
  })

  // Thông báo: việc cần chú ý
  ipcMain.handle('notifications:recent', () => {
    const db = rawDb()
    const undelivered = (db.prepare("SELECT COUNT(*) c FROM invoices WHERE delivered=0").get() as { c: number }).c
    const lowStock = (
      db.prepare('SELECT COUNT(*) c FROM inventory WHERE quantity <= 1').get() as { c: number }
    ).c
    const recentSales = db
      .prepare(
        `SELECT inv.code, inv.final_total AS finalTotal, inv.date, c.name AS customerName
         FROM invoices inv LEFT JOIN customers c ON c.id=inv.customer_id
         WHERE inv.source='pos' ORDER BY inv.id DESC LIMIT 5`
      )
      .all()
    return { undelivered, lowStock, recentSales }
  })

  ipcMain.handle('system:userDataPath', () => app.getPath('userData'))

  ipcMain.handle('system:openUserData', () => {
    shell.openPath(app.getPath('userData'))
    return { ok: true }
  })
}
