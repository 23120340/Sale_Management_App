import { ipcMain } from 'electron'
import { rawDb } from '../db'

export function registerSettings(): void {
  ipcMain.handle('settings:all', () => {
    const rows = rawDb().prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
    const out: Record<string, string> = {}
    for (const r of rows) out[r.key] = r.value
    return out
  })

  ipcMain.handle('settings:set', (_e, key, value) => {
    rawDb()
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(String(key), value == null ? null : String(value))
    return { ok: true }
  })
}
