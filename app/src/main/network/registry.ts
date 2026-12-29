import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { REMOTE_CHANNELS } from './channels'
import { assertTrustedSender } from './sender'
import { isDatabaseMaintenanceActive } from '../lib/databaseMaintenance'

type Handler = (...args: unknown[]) => unknown | Promise<unknown>
export const handlerRegistry = new Map<string, Handler>()
let patched = false
let registeringDataHandlers = false
const trackedChannels = new Set<string>()
let generation = 0

function assertDataAvailable(): void {
  if (isDatabaseMaintenanceActive()) throw new Error('Dữ liệu đang được sao lưu/phục hồi/nhập. Vui lòng thử lại.')
}

export function registerDataHandlers(register: () => void): void {
  registeringDataHandlers = true
  try { register() } finally { registeringDataHandlers = false }
}

export function patchIpcMainForRegistry(): void {
  if (patched) return
  patched = true
  const original = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = ((channel: string, listener: (e: IpcMainInvokeEvent, ...a: unknown[]) => unknown) => {
    const isData = registeringDataHandlers
    const registeredGeneration = generation
    const checkData = (): void => {
      if (registeredGeneration !== generation) throw new Error('Kết nối dữ liệu đã thay đổi; vui lòng thử lại')
      assertDataAvailable()
    }
    if (isData) trackedChannels.add(channel)
    if (isData && REMOTE_CHANNELS.has(channel)) handlerRegistry.set(channel, (...args: unknown[]) => {
      checkData()
      return listener({} as IpcMainInvokeEvent, ...args)
    })
    return original(channel, (event, ...args) => {
      assertTrustedSender(event)
      if (isData) checkData()
      return listener(event, ...args)
    })
  }) as typeof ipcMain.handle
}

/** Gỡ TOÀN BỘ handler đang biết tới trong registry — dùng khi chuyển mode để đảm bảo sạch. */
export function clearAllTrackedHandlers(): void {
  generation++
  for (const channel of trackedChannels) {
    try { ipcMain.removeHandler(channel) } catch { /* chưa đăng ký thì bỏ qua */ }
  }
  handlerRegistry.clear()
  trackedChannels.clear()
}
