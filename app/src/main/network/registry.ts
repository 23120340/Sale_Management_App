import { ipcMain, type IpcMainInvokeEvent } from 'electron'

type Handler = (...args: unknown[]) => unknown | Promise<unknown>
export const handlerRegistry = new Map<string, Handler>()
let patched = false

export function patchIpcMainForRegistry(): void {
  if (patched) return
  patched = true
  const original = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = ((channel: string, listener: (e: IpcMainInvokeEvent, ...a: unknown[]) => unknown) => {
    handlerRegistry.set(channel, (...args: unknown[]) => listener({} as IpcMainInvokeEvent, ...args))
    return original(channel, listener)
  }) as typeof ipcMain.handle
}

/** Gỡ TOÀN BỘ handler đang biết tới trong registry — dùng khi chuyển mode để đảm bảo sạch. */
export function clearAllTrackedHandlers(): void {
  for (const channel of handlerRegistry.keys()) {
    try { ipcMain.removeHandler(channel) } catch { /* chưa đăng ký thì bỏ qua */ }
  }
  handlerRegistry.clear()
}