import {
  BrowserWindow, dialog,
  type MessageBoxOptions, type MessageBoxReturnValue,
  type OpenDialogOptions, type OpenDialogReturnValue,
  type SaveDialogOptions, type SaveDialogReturnValue
} from 'electron'

/** Hộp thoại rời sẽ khuất sau app đang phóng to, còn nút vừa bấm thì chờ mãi. Lúc khởi động chưa có cửa sổ thì đứng riêng. */
const appWindow = (): BrowserWindow | undefined => BrowserWindow.getAllWindows().find((win) => win.isVisible())

export function showMessageBox(options: MessageBoxOptions): Promise<MessageBoxReturnValue> {
  const win = appWindow()
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)
}

export function showOpenDialog(options: OpenDialogOptions): Promise<OpenDialogReturnValue> {
  const win = appWindow()
  return win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options)
}

export function showSaveDialog(options: SaveDialogOptions): Promise<SaveDialogReturnValue> {
  const win = appWindow()
  return win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options)
}
