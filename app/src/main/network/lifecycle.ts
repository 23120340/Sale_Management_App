import { BrowserWindow, ipcMain } from 'electron'
import { closeDatabase, initDatabase } from '../db'
import { registerIpc } from '../ipc'
import { patchIpcMainForRegistry, handlerRegistry } from './registry'
import { startNetworkServer, stopNetworkServer } from './server'
import { registerForwarding } from './client'
import { loadNetworkConfig } from './config'

let dbChannelsRegistered: string[] = []

export function initDataLayer(): void {
  const cfg = loadNetworkConfig()
  const before = new Set(handlerRegistry.keys()) // chỉ theo dõi channel MỚI sinh ra lần này

  if (cfg.mode === 'server') {
    patchIpcMainForRegistry()
    initDatabase()
    registerIpc()
    startNetworkServer(cfg.port)
  } else if (cfg.mode === 'client' && cfg.serverHost) {
    patchIpcMainForRegistry()
    registerForwarding(cfg.serverHost, cfg.port)
  } else if (cfg.mode === 'standalone') {
    initDatabase()
    registerIpc()
  }

  dbChannelsRegistered = [...handlerRegistry.keys()].filter((k) => !before.has(k))
}

export function teardownDataLayer(): void {
  for (const ch of dbChannelsRegistered) {
    try { ipcMain.removeHandler(ch) } catch { /* chưa từng đăng ký thì bỏ qua */ }
    handlerRegistry.delete(ch)
  }
  dbChannelsRegistered = []
  stopNetworkServer()
  closeDatabase() // an toàn kể cả khi DB chưa init (mode client) — đã có guard null bên trong
}

/** Gọi khi người dùng đổi mode: gỡ sạch, khởi tạo lại theo config mới, rồi reload cửa sổ. */
export function applyNetworkModeChange(): void {
  teardownDataLayer()
  try {
    initDataLayer()
  } catch (err) {
    console.error('[Khởi tạo thất bại sau khi đổi mode]', err)
  }
  for (const win of BrowserWindow.getAllWindows()) win.reload()
}