import { app, ipcMain } from 'electron'
import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { rawDb } from '../db'
import { integerValue, recordInput, textValue } from '../lib/mutationValidation'
import { ownerStatus, setOwnerPin, unlockOwner } from '../lib/ownerPin'

const KEYS = new Set(['lowStockThreshold', 'reorderPoint', 'shopName', 'shopPhone', 'shopAddress', 'shopLogoPath'])

function logoPath(value: unknown): string {
  const path = textValue(value, 'Đường dẫn logo')
  if (!path) return ''
  const target = resolve(path)
  const userData = realpathSync(app.getPath('userData'))
  const samePath = (a: string, b: string): boolean => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
  if (!/^shop-logo-\d+\.(?:png|jpe?g|webp)$/i.test(basename(target)) || !samePath(dirname(target), userData)) {
    throw new Error('Logo phải được chọn bằng nút Chọn logo của ứng dụng')
  }
  const stat = lstatSync(target)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 10 * 1024 * 1024 || !samePath(realpathSync(target), target)) {
    throw new Error('File logo không hợp lệ hoặc vượt 10 MB')
  }
  return target
}

function settingValue(key: string, value: unknown): string {
  if (key === 'lowStockThreshold' || key === 'reorderPoint') {
    const number = integerValue(value, 'Mốc tồn kho')
    if (number > 10000000) throw new Error('Mốc tồn kho tối đa 10.000.000')
    return String(number)
  }
  if (key === 'shopLogoPath') return logoPath(value)
  const text = textValue(value, 'Thông tin cửa hàng') ?? ''
  const maxLength = key === 'shopName' ? 200 : key === 'shopPhone' ? 100 : 1000
  if (text.length > maxLength) throw new Error(`Thông tin cửa hàng tối đa ${maxLength} ký tự`)
  if (key === 'shopPhone' && text && (!/^[+\d\s()./,-]+$/.test(text) || text.replace(/\D/g, '').length < 5 || text.replace(/\D/g, '').length > 40)) {
    throw new Error('Điện thoại cửa hàng không hợp lệ')
  }
  return text
}

export function registerSettings(): void {
  ipcMain.handle('owner:status', (_e, token) => ownerStatus(token))
  ipcMain.handle('owner:unlock', (_e, pin) => unlockOwner(pin))
  ipcMain.handle('owner:setPin', (_e, pin, token) => { setOwnerPin(pin, token); return { ok: true } })
  ipcMain.handle('settings:draftScope', () => {
    const row=rawDb().prepare("SELECT value FROM settings WHERE key='_draft_scope'").get() as {value:string}|undefined
    if (!row?.value) throw new Error('Chưa xác định được dữ liệu để lưu nháp')
    return row.value
  })
  ipcMain.handle('settings:all', () => {
    const rows = rawDb().prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
    const out: Record<string, string> = Object.create(null)
    for (const r of rows) {
      if (!KEYS.has(r.key)) continue
      if (r.key === 'shopLogoPath') {
        try { out[r.key] = logoPath(r.value) } catch { out[r.key] = '' }
      } else out[r.key] = r.value ?? ''
    }
    return out
  })

  const saveSettings = (entries: [string, unknown][]): { ok: true } => {
    if (!entries.length || entries.length > KEYS.size) throw new Error('Số cài đặt không hợp lệ')
    const normalized = entries.map(([key, value]) => {
      if (!KEYS.has(key)) throw new Error('Khóa cài đặt không được hỗ trợ')
      return [key, settingValue(key, value)] as const
    })
    const db = rawDb()
    db.transaction(() => {
      const save = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      for (const [key, value] of normalized) save.run(key, value)
    })()
    return { ok: true }
  }
  ipcMain.handle('settings:set', (_e, key, value) => {
    if (typeof key !== 'string') throw new Error('Khóa cài đặt không được hỗ trợ')
    return saveSettings([[key, value]])
  })
  ipcMain.handle('settings:setMany', (_e, values) => saveSettings(Object.entries(recordInput(values, 'Cài đặt'))))
}
