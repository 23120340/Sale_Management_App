import { ipcMain } from 'electron'
import { activeNetworkConfig, loadNetworkConfig, prepareNetworkConfig, publicNetworkConfig, requestNetworkSetup, saveNetworkConfig } from '../network/config'
import { localNetworkAddress } from '../network/lanAddress'
import { applyNetworkModeChange, notifyNetworkChanged, teardownDataLayer } from '../network/lifecycle'
import { isDatabaseMaintenanceActive } from '../lib/databaseMaintenance'
import { startupErrorText } from '../lib/startupError'
import { remoteCall } from '../network/transport'
import { showMessageBox } from '../lib/dialogs'

let changing = false
let revealing = false
async function changeConfig(value: unknown): Promise<{ ok: boolean }> {
  if (changing || revealing || isDatabaseMaintenanceActive()) throw new Error('Đang có thao tác dữ liệu hoặc đổi kết nối; vui lòng thử lại')
  // Sau một lần khởi động lỗi, cửa sổ đang ở bước thiết lập (active = null) nhưng thiết lập cũ vẫn còn trên đĩa.
  const next = prepareNetworkConfig(value), stored = loadNetworkConfig(), active = activeNetworkConfig()
  changing = true
  try {
    if (active.mode !== null) {
      const confirmation = await showMessageBox({
        type: 'warning', title: 'Thay đổi kết nối dữ liệu',
        message: 'Đổi chế độ kết nối của máy này?',
        detail: 'Các cửa sổ đang dùng dữ liệu sẽ ngắt kết nối. Chỉ tiếp tục nếu bạn đang chủ động thiết lập lại máy.',
        buttons: ['Hủy', 'Đổi kết nối'], defaultId: 0, cancelId: 0, noLink: true
      })
      if (confirmation.response !== 1) return { ok: false }
    }
    if (next.mode === 'client') await remoteCall(next.serverHost!, next.port, next.pairingKey!)
    saveNetworkConfig(next)
    try { await applyNetworkModeChange() }
    catch (error) {
      const reason = startupErrorText(error)
      saveNetworkConfig(stored)
      try {
        if (active.mode === null) throw error
        await applyNetworkModeChange()
      } catch {
        await teardownDataLayer()
        requestNetworkSetup()
        notifyNetworkChanged()
        throw new Error(`Chưa mở được kết nối: ${reason} Dữ liệu đã lưu vẫn được giữ.`)
      }
      throw new Error(reason)
    }
    notifyNetworkChanged()
    return { ok: true }
  } finally { changing = false }
}

export function registerNetworkConfigIpc(): void {
  ipcMain.handle('network:getConfig', () => publicNetworkConfig(activeNetworkConfig()))

  ipcMain.handle('network:revealPairingKey', async () => {
    if (changing || revealing) throw new Error('Đang có thao tác thiết lập kết nối; vui lòng thử lại')
    const cfg = loadNetworkConfig()
    if (cfg.mode !== 'server' || !cfg.pairingKey) return { ok: false }
    revealing = true
    try {
      const confirmation = await showMessageBox({
        type: 'warning', title: 'Hiện mã ghép nối Máy chủ',
        message: 'Cho phép hiện mã ghép nối trên cửa sổ ứng dụng?',
        detail: 'Mã này cho phép Máy khách xem và sửa dữ liệu. Chỉ đồng ý khi bạn đang chủ động thêm một máy tin cậy.',
        buttons: ['Hủy', 'Hiện mã ghép nối'], defaultId: 0, cancelId: 0, noLink: true
      })
      return confirmation.response === 1 ? { ok: true, pairingKey: cfg.pairingKey } : { ok: false }
    } finally { revealing = false }
  })

  ipcMain.handle('network:setConfig', (_e, cfg: unknown) => changeConfig(cfg))

  ipcMain.handle('network:resetConfig', () => changeConfig({ mode: null, port: 4321 }))

  ipcMain.handle('network:localIp', () => localNetworkAddress())
}
