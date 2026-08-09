import { app, ipcMain, shell, dialog } from 'electron'
import { extname, join } from 'node:path'
import { copyFile, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { rawDb, dbFilePath, closeDatabase, initDatabase } from '../db'
import { logStockOutAdjustment } from '../lib/adjust'
import { logActivity } from '../lib/activityLog' 
import { backupDirectory, createDatabaseBackup, listDatabaseBackups } from '../lib/backup'

/** Cục bộ, không đụng DB. */
export function registerSystemLocal(): void {
  ipcMain.handle('system:version', () => app.getVersion())
  ipcMain.handle('system:userDataPath', () => app.getPath('userData'))
  ipcMain.handle('system:openUserData', () => {
    shell.openPath(app.getPath('userData'))
    return { ok: true }
  })
  ipcMain.handle('system:selectLogo', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Chọn logo cửa hàng',
      properties: ['openFile'],
      filters: [{ name: 'Ảnh', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false }
    const src = res.filePaths[0]
    const ext = extname(src).toLowerCase() || '.png'
    const target = join(app.getPath('userData'), `shop-logo-${Date.now()}${ext}`)
    await copyFile(src, target)
    return { ok: true, path: target }
  })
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
}

/** Đụng DB thật — chỉ đăng ký ở server/standalone. */
export function registerSystemDb(): void {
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

      logActivity(db, {
        entityType: 'inventory',
        entityId: productId,
        entityName: info.name,
        action: 'adjust',
        field: 'quantity',
        oldValue: info.q,
        newValue: nq
      })
      return { ok: true, delta }
    })
    return run()
  })
  ipcMain.handle('data:reset', async () => {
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
      const backup = await createDatabaseBackup('before-reset-data')
      run()
      return { ok: true, backupPath: backup.path }
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) }
    }
  })
  ipcMain.handle('system:backupData', async () => {
    const res = await dialog.showSaveDialog({
      title: 'Sao lưu dữ liệu',
      defaultPath: `sao-luu-${new Date().toISOString().slice(0, 10)}.db`,
      filters: [{ name: 'Tệp CSDL (.db)', extensions: ['db'] }]
    })
    if (res.canceled || !res.filePath) return { ok: false }
    try {
      const backup = await createDatabaseBackup('manual', res.filePath)
      return { ok: true, path: backup.path }
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) }
    }
  })

  ipcMain.handle('system:listBackups', async () => {
    try {
      return { ok: true, dir: backupDirectory(), backups: await listDatabaseBackups() }
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err), backups: [] }
    }
  })

  ipcMain.handle('system:openBackupDir', async () => {
    const dir = backupDirectory()
    await listDatabaseBackups()
    const error = await shell.openPath(dir)
    return error ? { ok: false, error } : { ok: true }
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

      const backup = await createDatabaseBackup('before-restore-data')
      closeDatabase()
      const target = dbFilePath()
      await copyFile(srcPath, target)

      // Xóa -wal/-shm cũ nếu có, tránh lẫn dữ liệu chưa checkpoint của CSDL trước đó
      for (const ext of ['-wal', '-shm']) {
        const p = target + ext
        if (existsSync(p)) await rm(p)
      }

      initDatabase()
      return { ok: true, backupPath: backup.path }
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
