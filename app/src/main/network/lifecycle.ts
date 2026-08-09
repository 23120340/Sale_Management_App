import { BrowserWindow, ipcMain } from 'electron'
import { closeDatabase, initDatabase } from '../db'
import { registerIpc } from '../ipc'
import { patchIpcMainForRegistry, clearAllTrackedHandlers } from './registry'
import { startNetworkServer, stopNetworkServer } from './server'
import { registerForwarding } from './client'
import { loadNetworkConfig } from './config'
import { ensureDailyDatabaseBackup } from '../lib/backup'

let dbChannelsRegistered: string[] = []

function kickDailyBackup(): void {
  void ensureDailyDatabaseBackup().catch((err) => {
    console.error('[Backup tự động thất bại]', err)
  })
}

export function initDataLayer(): void {
  patchIpcMainForRegistry() // LUÔN patch trước, bất kể mode nào — đảm bảo registry ghi nhận đủ

  const cfg = loadNetworkConfig()
  if (cfg.mode === 'server') {
    initDatabase()
    kickDailyBackup()
    registerIpc()
    startNetworkServer(cfg.port)
  } else if (cfg.mode === 'client' && cfg.serverHost) {
    registerForwarding(cfg.serverHost, cfg.port)
  } else if (cfg.mode === 'standalone') {
    initDatabase()
    kickDailyBackup()
    registerIpc()
  }
}

export function teardownDataLayer(): void {
  clearAllTrackedHandlers() // gỡ TẤT CẢ, không chỉ phần "mới thêm lần này" — an toàn tuyệt đối
  stopNetworkServer()
  closeDatabase()
}

export function applyNetworkModeChange(): void {
  teardownDataLayer()
  try {
    initDataLayer()
  } catch (err) {
    console.error('[Khởi tạo thất bại sau khi đổi mode]', err)
  }
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('network:changed') // chỉ báo cho renderer, không reload gì cả
  }
}
