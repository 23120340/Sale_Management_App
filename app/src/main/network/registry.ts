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