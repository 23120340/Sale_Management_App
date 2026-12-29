import { BrowserWindow } from 'electron'
import { closeDatabase, initDatabase } from '../db'
import { registerIpc } from '../ipc'
import { patchIpcMainForRegistry, clearAllTrackedHandlers, handlerRegistry, registerDataHandlers } from './registry'
import { startNetworkServer, stopNetworkServer } from './server'
import { registerForwarding } from './client'
import { loadNetworkConfig } from './config'
import { ensureDailyDatabaseBackup } from '../lib/backup'
import { ensureOutsideBackup } from '../lib/outsideBackup'
import { waitForDatabaseMaintenance } from '../lib/databaseMaintenance'
import { stopScanService, resumeScanJobs } from '../scan/service'

const BACKUP_CHECK_MS = 60 * 60 * 1000
let backupTimer: NodeJS.Timeout | null = null

function kickDailyBackup(): void {
  void ensureDailyDatabaseBackup().catch((err) => {
    console.error('[Backup tự động thất bại]', err)
  }).then(() => ensureOutsideBackup()).catch((err) => {
    console.error('[Chưa chép được ra ngoài máy]', err)
  })
}

/** App thường mở suốt nhiều ngày: kiểm tra mỗi giờ để ngày nào cũng có một bản sao. */
function startDailyBackup(): void {
  kickDailyBackup()
  if (backupTimer) return
  backupTimer = setInterval(kickDailyBackup, BACKUP_CHECK_MS)
  backupTimer.unref()
}

function stopDailyBackup(): void {
  if (backupTimer) clearInterval(backupTimer)
  backupTimer = null
}

async function initializeDataLayer(): Promise<void> {
  patchIpcMainForRegistry() // LUÔN patch trước, bất kể mode nào — đảm bảo registry ghi nhận đủ

  const cfg = loadNetworkConfig()
  if (cfg.mode === 'server') {
    initDatabase()
    registerDataHandlers(registerIpc)
    try { await startNetworkServer(cfg.port, cfg.pairingKey!, handlerRegistry) }
    catch (error) { clearAllTrackedHandlers(); closeDatabase(); throw error }
    startDailyBackup()
  } else if (cfg.mode === 'client' && cfg.serverHost) {
    registerDataHandlers(() => registerForwarding(cfg.serverHost!, cfg.port, cfg.pairingKey!))
  } else if (cfg.mode === 'standalone') {
    initDatabase()
    startDailyBackup()
    registerDataHandlers(registerIpc)
  }
}

async function closeDataLayer(): Promise<void> {
  stopDailyBackup()
  await stopScanService()
  clearAllTrackedHandlers() // gỡ TẤT CẢ, không chỉ phần "mới thêm lần này" — an toàn tuyệt đối
  await stopNetworkServer()
  await waitForDatabaseMaintenance()
  closeDatabase()
}

let pendingLifecycle: Promise<void> = Promise.resolve()

function queueLifecycle(operation: () => Promise<void>): Promise<void> {
  const result = pendingLifecycle.then(operation)
  // A failed bind/initialization must not poison later rollback or shutdown work.
  pendingLifecycle = result.catch(() => undefined)
  return result
}

export function initDataLayer(): Promise<void> {
  return queueLifecycle(async()=>{await initializeDataLayer();if(loadNetworkConfig().mode!=='client'&&loadNetworkConfig().mode!==null)resumeScanJobs()})
}

export function teardownDataLayer(): Promise<void> {
  return queueLifecycle(closeDataLayer)
}

export function applyNetworkModeChange(): Promise<void> {
  return queueLifecycle(async () => {
    await closeDataLayer()
    await initializeDataLayer()
    if(loadNetworkConfig().mode!=='client'&&loadNetworkConfig().mode!==null)resumeScanJobs()
  })
}

export function notifyNetworkChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('network:changed') // chỉ báo cho renderer, không reload gì cả
  }
}
