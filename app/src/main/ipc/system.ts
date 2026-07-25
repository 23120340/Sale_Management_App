import { app, ipcMain, shell, dialog } from 'electron'
import { copyFile, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { rawDb, dbFilePath, closeDatabase, initDatabase } from '../db'
import { logStockOutAdjustment } from '../lib/adjust'

export function registerSystem(): void {
  ipcMain.handle('system:version', () => app.getVersion())

  // Điều chỉnh tồn 1 sản phẩm (gọng): chênh lệch xuất hiện trong "Xuất kho" như phiếu điều chỉnh.
  ipcMain.handle('inventory:adjust', (_e, args) => {
    const { productId, newQty } = args as { productId: number; newQty: number }
    const db = rawDb()
    const run = db.transaction(() => {
      const info = db
        .prepare(
          `SELECT v.id AS vid, p.name AS name, p.supplier_id AS sid,
                  COALESCE(c.group_name,'') AS grp, COALESCE(i.quantity,0) AS q
           FROM variants v JOIN products p ON p.id = v.product_id
           LEFT JOIN inventory i ON i.variant_id = v.id
           LEFT JOIN categories c ON c.id = p.category_id
           WHERE p.id = ? ORDER BY v.id LIMIT 1`
        )
        .get(productId) as { vid: number; name: string; sid: number | null; grp: string; q: number } | undefined
      if (!info) return { ok: false }
      const nq = Math.max(0, Number(newQty) || 0)
      const delta = info.q - nq // > 0 = giảm tồn (xuất kho)
      db.prepare('UPDATE inventory SET quantity = ? WHERE variant_id = ?').run(nq, info.vid)
      // Chỉ ghi Xuất kho khi tồn GIẢM; tăng tồn thì không
      if (delta > 0) {
        logStockOutAdjustment(db, {
          variantId: info.vid,
          supplierId: info.sid,
          lineType: info.grp === 'Tròng' ? 'Tròng' : info.grp || 'Gọng',
          quantity: delta,
          note: `Điều chỉnh tồn: ${info.name} (${info.q} → ${nq})`
        })
      }
      return { ok: true, delta }
    })
    return run()
  })

  // Xuất dữ liệu ra Excel. payload: { defaultName, sheets: [{ name, rows: [{...}] }] }
  ipcMain.handle('export:toExcel', async (_e, payload) => {
    const p = payload as { defaultName?: string; sheets: { name: string; rows: Record<string, unknown>[] }[] }
    const res = await dialog.showSaveDialog({
      title: 'Xuất dữ liệu ra Excel',
      defaultPath: (p.defaultName || 'xuat-du-lieu') + '.xlsx',
      filters: [{ name: 'Excel', extensions: ['xlsx'] }]
    })
    if (res.canceled || !res.filePath) return { ok: false }
    const wb = XLSX.utils.book_new()
    for (const s of p.sheets) {
      const ws = XLSX.utils.json_to_sheet(s.rows.length ? s.rows : [{}])
      XLSX.utils.book_append_sheet(wb, ws, (s.name || 'Sheet').slice(0, 31))
    }
    XLSX.writeFile(wb, res.filePath)
    return { ok: true, path: res.filePath }
  })

  // Reset toàn bộ dữ liệu nghiệp vụ (giữ lại cài đặt). Người dùng nhập dữ liệu mới sau đó.
  ipcMain.handle('data:reset', () => {
    const db = rawDb()
    const run = db.transaction(() => {
      db.exec(`
        DELETE FROM invoice_items; DELETE FROM prescriptions; DELETE FROM invoices;
        DELETE FROM customers; DELETE FROM stock_in_items; DELETE FROM stock_in;
        DELETE FROM supplier_debts; DELETE FROM lens_stock; DELETE FROM inventory;
        DELETE FROM variants; DELETE FROM products; DELETE FROM brands; DELETE FROM suppliers;
      `)
      db.exec("DELETE FROM sqlite_sequence WHERE name NOT IN ('settings')")
    })
    try {
      run()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) }
    }
  })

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
    // Ngưỡng "sắp hết hàng" lấy từ Cài đặt (mặc định 1) cho khớp trang Sản phẩm
    const thr =
      Number((db.prepare("SELECT value FROM settings WHERE key='lowStockThreshold'").get() as { value?: string } | undefined)?.value) || 1
    const lowStock = (
      db.prepare('SELECT COUNT(*) c FROM inventory WHERE quantity <= ?').get(thr) as { c: number }
    ).c
    const recentSales = db
      .prepare(
        `SELECT inv.code, inv.final_total AS finalTotal, inv.date, c.name AS customerName
         FROM invoices inv LEFT JOIN customers c ON c.id=inv.customer_id
         WHERE inv.source='pos' ORDER BY inv.id DESC LIMIT 5`
      )
      .all()
    return { undelivered, lowStock, lowStockThreshold: thr, recentSales }
  })

  ipcMain.handle('system:userDataPath', () => app.getPath('userData'))

  ipcMain.handle('system:openUserData', () => {
    shell.openPath(app.getPath('userData'))
    return { ok: true }
  })

  // Sao lưu CSDL ra một tệp .db do người dùng chọn nơi lưu.
  ipcMain.handle('system:backupData', async () => {
    const res = await dialog.showSaveDialog({
      title: 'Sao lưu dữ liệu',
      defaultPath: `sao-luu-${new Date().toISOString().slice(0, 10)}.db`,
      filters: [{ name: 'Tệp CSDL (.db)', extensions: ['db'] }]
    })
    if (res.canceled || !res.filePath) return { ok: false }
    try {
      // Gộp WAL vào tệp chính trước khi copy để bản sao lưu đầy đủ dữ liệu mới nhất
      rawDb().pragma('wal_checkpoint(TRUNCATE)')
      await copyFile(dbFilePath(), res.filePath)
      return { ok: true, path: res.filePath }
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) }
    }
  })

  ipcMain.handle('system:restoreData', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Chọn tệp sao lưu để phục hồi',
      properties: ['openFile'],
      filters: [{ name: 'Tệp CSDL (.db)', extensions: ['db'] }]
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false }
    const srcPath = res.filePaths[0]

    try {
      // Kiểm tra sơ bộ: 16 byte đầu của tệp SQLite hợp lệ luôn là "SQLite format 3\0"
      const header = await readFile(srcPath, { encoding: null })
      if (header.subarray(0, 15).toString('utf8') !== 'SQLite format 3') {
        return { ok: false, error: 'Tệp đã chọn không phải là tệp CSDL SQLite hợp lệ' }
      }

      closeDatabase()
      const target = dbFilePath()
      await copyFile(srcPath, target)

      // Xóa -wal/-shm cũ nếu có, tránh lẫn dữ liệu chưa checkpoint của CSDL trước đó
      for (const ext of ['-wal', '-shm']) {
        const p = target + ext
        if (existsSync(p)) await rm(p)
      }

      initDatabase()
      return { ok: true }
    } catch (err) {
      try {
        initDatabase()
      } catch {
        // bỏ qua: nếu initDatabase() lỗi lần 2 thì app cần khởi động lại thủ công
      }
      return { ok: false, error: String(err instanceof Error ? err.message : err) }
    }
  })
}
