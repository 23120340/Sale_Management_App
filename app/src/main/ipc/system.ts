import { app, ipcMain, shell } from 'electron'
import { extname, join } from 'node:path'
import { copyFile, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import * as XLSX from 'xlsx'
import { rawDb, dbFilePath, closeDatabase, initDatabase } from '../db'
import { adjustProductInventory } from '../lib/inventoryAdjustment'
import { logActivity } from '../lib/activityLog' 
import { automaticBackupFailure, backupDirectory, createDatabaseBackup, ensureDailyDatabaseBackup, listDatabaseBackups } from '../lib/backup'
import { copyOutsideNow, ensureOutsideBackup, outsideStatus, outsideWarning, setOutsideDirectory } from '../lib/outsideBackup'
import { assertDifferentDatabaseFile, removeDatabaseFile, replaceDatabaseWithRollback, stageDatabaseSnapshot } from '../lib/databaseFiles'
import { withDatabaseMaintenance } from '../lib/databaseMaintenance'
import { needsRecovery } from '../lib/startupError'
import { damagedFileName } from '../lib/startupRecovery'
import { dateValue } from '../lib/mutationValidation'
import { requireOwner } from '../lib/ownerPin'
import { showMessageBox, showOpenDialog, showSaveDialog } from '../lib/dialogs'

/** Cột rộng vừa chữ để mở ra đọc được ngay; tiền và số lượng lớn có dấu ngăn cách, mã số thì giữ nguyên. */
function dressSheet(ws: XLSX.WorkSheet, rows: Record<string, unknown>[]): void {
  const widths = new Map<string, number>()
  for (const row of rows) for (const [key, value] of Object.entries(row)) {
    const size = value == null ? 0 : typeof value === 'number' ? String(value).length + 3 : String(value).length
    widths.set(key, Math.min(60, Math.max(widths.get(key) ?? key.length, size)))
  }
  ws['!cols'] = [...widths.values()].map((width) => ({ wch: width + 2 }))
  ;[...widths.keys()].forEach((header, column) => {
    if (/^(Mã|ID)/.test(header)) return
    for (let row = 1; row <= rows.length; row++) {
      const cell = ws[XLSX.utils.encode_cell({ r: row, c: column })] as XLSX.CellObject | undefined
      if (cell?.t === 'n' && Number.isInteger(cell.v) && Math.abs(Number(cell.v)) >= 1000) cell.z = '#,##0'
    }
  })
}

function writeWorkbook(sheets: { name: string; rows: Record<string, unknown>[] }[], path: string): void {
  const wb = XLSX.utils.book_new()
  for (const s of sheets) {
    const safeRows = s.rows.map((row) => {
      if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length > 200) throw new Error('Dòng xuất không hợp lệ')
      return Object.fromEntries(Object.entries(row).map(([key, value]) => {
        if (value != null && !['string', 'number', 'boolean'].includes(typeof value)) throw new Error('Ô xuất phải là chữ/số')
        // Primitive strings become XLSX string cells; formula-shaped objects are rejected above.
        return [key, value]
      }))
    })
    const ws = XLSX.utils.json_to_sheet(safeRows.length ? safeRows : [{}])
    dressSheet(ws, safeRows)
    const baseName = String(s.name || 'Sheet').replace(/[\\/\[\]:*?]/g, '-').slice(0, 25)
    XLSX.utils.book_append_sheet(wb, ws, `${baseName}-${wb.SheetNames.length + 1}`)
  }
  // Nén lại cho tệp nhỏ đi vài lần, dễ gửi Zalo hay thư.
  XLSX.writeFile(wb, path, { compression: true })
}

/** Cục bộ, không đụng DB. */
export function registerSystemLocal(): void {
  ipcMain.handle('system:version', () => app.getVersion())
  ipcMain.handle('system:userDataPath', () => app.getPath('userData'))
  ipcMain.handle('system:openUserData', async () => {
    const error = await shell.openPath(app.getPath('userData'))
    return error ? { ok: false, error } : { ok: true }
  })
  ipcMain.handle('system:selectLogo', async () => {
    const res = await showOpenDialog({
      title: 'Chọn logo cửa hàng',
      properties: ['openFile'],
      filters: [{ name: 'Ảnh', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false }
    const src = res.filePaths[0]
    const ext = extname(src).toLowerCase() || '.png'
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext) || (await stat(src)).size > 10 * 1024 * 1024) {
      return { ok: false, error: 'Logo phải là ảnh PNG/JPG/WebP, tối đa 10 MB' }
    }
    const target = join(app.getPath('userData'), `shop-logo-${Date.now()}${ext}`)
    await copyFile(src, target)
    return { ok: true, path: target }
  })
  ipcMain.handle('export:toExcel', async (_e, payload) => {
    const p = payload as { defaultName?: string; sheets: { name: string; rows: Record<string, unknown>[] }[] }
    if (!p || !Array.isArray(p.sheets) || p.sheets.length < 1 || p.sheets.length > 50 || p.sheets.some((s) => !s || !Array.isArray(s.rows) || s.rows.length > 100000)) {
      return { ok: false, error: 'Dữ liệu xuất không hợp lệ hoặc quá lớn' }
    }
    if (JSON.stringify(p).length > 32 * 1024 * 1024) return { ok: false, error: 'Dữ liệu xuất vượt 32 MB' }
    const res = await showSaveDialog({
      title: 'Xuất dữ liệu ra Excel',
      defaultPath: String(p.defaultName || 'xuat-du-lieu').replace(/[\\/:*?"<>|]/g, '-').slice(0, 100) + '.xlsx',
      filters: [{ name: 'Excel', extensions: ['xlsx'] }]
    })
    if (res.canceled || !res.filePath) return { ok: false }
    try { writeWorkbook(p.sheets, res.filePath) }
    catch (error) {
      const code = (error as { code?: string }).code
      // Excel khóa tệp đang mở nên không ghi đè được.
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') return { ok: false, error: 'Tệp này đang mở trong Excel. Hãy đóng tệp rồi xuất lại.' }
      return { ok: false, error: code === 'ENOSPC' ? 'Ổ đĩa đã đầy, chưa ghi được tệp.' : error instanceof Error ? error.message : String(error) }
    }
    return { ok: true, path: res.filePath }
  })
}

/** Đụng DB thật — chỉ đăng ký ở server/standalone. */
export function registerSystemDb(): void {
  ipcMain.handle('inventory:adjust', (_e, args) => {
    try { return adjustProductInventory(rawDb(), args) }
    catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) } }
  })
  ipcMain.handle('data:reset', async (_e, token) => {
    requireOwner(token)
    const confirmation = await showMessageBox({ type: 'warning', title: 'Xóa toàn bộ dữ liệu kinh doanh',
      message: 'Xóa khách hàng, sản phẩm, hóa đơn và lịch sử nhập kho trên máy này?',
      detail: 'Ứng dụng sẽ tạo bản sao lưu trước khi xóa. Nhật ký hoạt động và thiết lập được giữ lại.',
      buttons: ['Hủy', 'Xóa dữ liệu'], defaultId: 0, cancelId: 0, noLink: true })
    if (confirmation.response !== 1) return { ok: false }
    const db = rawDb()
    const run = db.transaction(() => {
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='scan_jobs'").get())db.exec('DELETE FROM scan_invoice_links; DELETE FROM scan_identifiers; DELETE FROM scan_jobs')
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='stock_check_lines'").get()) db.exec('DELETE FROM stock_check_lines; DELETE FROM stock_checks')
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='product_aliases'").get()) db.exec('DELETE FROM product_aliases')
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='invoice_source_evidence'").get()) db.exec('DELETE FROM invoice_source_evidence')
      db.exec(`
        DELETE FROM invoice_items; DELETE FROM prescriptions; DELETE FROM invoices;
        DELETE FROM customers; DELETE FROM stock_in_items; DELETE FROM stock_in;
        DELETE FROM supplier_debts; DELETE FROM lens_stock; DELETE FROM inventory;
        DELETE FROM variants; DELETE FROM products; DELETE FROM brands; DELETE FROM suppliers;
      `)
      // Retained audit entries must never point to an unrelated new entity reusing an old ID.
      // AUTOINCREMENT sequences intentionally remain monotonic across resets.
      db.exec('DROP TABLE IF EXISTS import_records; DROP TABLE IF EXISTS import_cell_corrections; DROP TABLE IF EXISTS import_row_sources; DROP TABLE IF EXISTS import_batches')
      db.exec('DROP TABLE IF EXISTS document_requests')
      db.prepare("INSERT INTO settings(key,value) VALUES('_draft_scope',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(randomUUID())
      db.prepare("INSERT INTO activity_log (entity_type,action,note) VALUES ('system','reset',?)")
        .run('Xóa dữ liệu sau khi tạo bản sao lưu an toàn; giữ nhật ký cũ.')
    })
    try {
      return await withDatabaseMaintenance(async () => {
        const backup = await createDatabaseBackup('before-reset-data')
        run()
        return { ok: true, backupPath: backup.path }
      })
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) }
    }
  })
  ipcMain.handle('system:backupData', async () => {
    const res = await showSaveDialog({
      title: 'Sao lưu dữ liệu',
      defaultPath: `sao-luu-${dateValue(null)}.db`,
      filters: [{ name: 'Tệp CSDL (.db)', extensions: ['db'] }]
    })
    if (res.canceled || !res.filePath) return { ok: false }
    try {
      const backup = await withDatabaseMaintenance(() => createDatabaseBackup('manual', res.filePath))
      return { ok: true, path: backup.path }
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) }
    }
  })

  ipcMain.handle('backup:warning', async (_e, retry) => {
    if (retry === true) {
      await ensureDailyDatabaseBackup().catch((error) => console.error('[Backup tự động thất bại]', error))
      await ensureOutsideBackup().catch((error) => console.error('[Chưa chép được ra ngoài máy]', error))
    }
    return automaticBackupFailure() ?? outsideWarning()
  })

  ipcMain.handle('outside:status', () => outsideStatus())
  ipcMain.handle('outside:choose', async () => {
    const res = await showOpenDialog({ title: 'Chọn USB hoặc thư mục đám mây', properties: ['openDirectory', 'createDirectory'] })
    if (res.canceled || !res.filePaths[0]) return null
    await setOutsideDirectory(res.filePaths[0])
    await copyOutsideNow()
    return outsideStatus()
  })
  ipcMain.handle('outside:copyNow', async () => { await copyOutsideNow(); return outsideStatus() })
  ipcMain.handle('outside:stop', async () => { await setOutsideDirectory(null); return outsideStatus() })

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

  ipcMain.handle('system:restoreData', async (_e, token) => {
    requireOwner(token)
    const res = await showOpenDialog({
      title: 'Chọn tệp sao lưu để phục hồi',
      defaultPath: backupDirectory(),
      properties: ['openFile'],
      filters: [{ name: 'Tệp CSDL (.db)', extensions: ['db'] }]
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false }
    const srcPath = res.filePaths[0]

    try {
      const result = await withDatabaseMaintenance(async () => {
        const target = dbFilePath()
        await assertDifferentDatabaseFile(srcPath, target)
        const staged = `${target}.restore-${randomUUID()}`
        try {
          // Validate integrity, relationships and app schema; stage with SQLite backup
          // while the old connection remains open and usable.
          await stageDatabaseSnapshot(srcPath, staged).catch((error) => {
            throw needsRecovery(error) ? new Error('Tệp vừa chọn không phải bản sao lưu hoặc đã hỏng. Hãy chọn tệp khác.') : error
          })
          const confirmation = await showMessageBox({ type: 'warning', title: 'Phục hồi dữ liệu',
            message: 'Thay dữ liệu hiện tại bằng bản sao lưu vừa chọn?',
            detail: 'Bản sao lưu đã qua kiểm tra. Dữ liệu hiện tại sẽ được sao lưu riêng để có thể quay lại.',
            buttons: ['Hủy', 'Phục hồi'], defaultId: 0, cancelId: 0, noLink: true })
          if (confirmation.response !== 1) return { ok: false }
          // Dữ liệu đang hỏng thì không sao chép được: giữ lại chính tệp cũ, đừng chặn việc phục hồi.
          const backup = await createDatabaseBackup('before-restore-data').catch(() => null)
          const safetyCopy = backup?.path ?? damagedFileName()
          await replaceDatabaseWithRollback(target, staged, safetyCopy, { close: closeDatabase, open: initDatabase }, !backup)
          return { ok: true, backupPath: safetyCopy }
        } finally {
          await removeDatabaseFile(staged)
        }
      })
      // Dữ liệu đã tốt lại thì dải báo "chưa sao lưu được" phải tắt.
      if (result.ok) await ensureDailyDatabaseBackup().catch((error) => console.error('[Backup tự động thất bại]', error))
      return result
    } catch (err) {
      return { ok: false, error: String(err instanceof Error ? err.message : err) }
    }
  })
}
