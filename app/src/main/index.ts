import { app, BrowserWindow, screen, shell } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { registerNetworkConfigIpc } from './ipc/network'
import { registerImportLocal, registerSystemLocal, registerScanLocal, registerCameraLocal } from './ipc'
import { teardownDataLayer } from './network/lifecycle'
import { patchIpcMainForRegistry } from './network/registry'
import { safeExternalUrl, trustRenderer } from './network/sender'
import { openDataLayer } from './startup'
import { showMessageBox } from './lib/dialogs'

const isDev = !app.isPackaged
// Ô chọn ngày hiện ngày/tháng/năm dù Windows cài tiếng Anh; phải đặt trước khi cửa sổ mở.
app.commandLine?.appendSwitch('lang', 'vi')
let mainWindow: BrowserWindow | null = null
const ownsInstance = app.requestSingleInstanceLock()
let quitting = false
let quitAllowed = false

if (!ownsInstance) app.quit()
else app.on('second-instance', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
})

function createWindow(): void {
  const configuredIconPath = isDev ? join(__dirname, '../../build/icon.ico') : join(process.resourcesPath, 'icon.ico')
  const icon = existsSync(configuredIconPath) ? configuredIconPath : undefined

  // Không bao giờ lớn hơn phần màn hình còn trống, nếu không nút ở cuối trang nằm ngoài màn hình.
  const free = screen.getPrimaryDisplay().workAreaSize
  mainWindow = new BrowserWindow({
    width: Math.min(1320, free.width),
    height: Math.min(860, free.height),
    minWidth: Math.min(1080, free.width),
    minHeight: Math.min(700, free.height),
    show: false,
    icon,
    autoHideMenuBar: true,
    backgroundColor: '#0b1020',
    title: 'Quản lý Mắt Kính',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      // Tên khách, mã hàng, số độ không phải từ trong từ điển: gạch đỏ chỉ gây rối.
      spellcheck: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.maximize()
    mainWindow?.show()
    mainWindow?.setAlwaysOnTop(true)
    mainWindow?.focus()
    mainWindow?.setAlwaysOnTop(false)
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    const url = safeExternalUrl(details.url)
    if (url) void shell.openExternal(url).catch(error => console.error('[Liên kết]', error))
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', event => event.preventDefault())
  mainWindow.webContents.on('will-redirect', event => event.preventDefault())
  mainWindow.webContents.on('will-attach-webview', event => event.preventDefault())
  mainWindow.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  mainWindow.webContents.session.setPermissionCheckHandler(() => false)

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    const rendererUrl = new URL(process.env['ELECTRON_RENDERER_URL'])
    if (rendererUrl.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(rendererUrl.hostname)) throw new Error('Dev renderer must use a loopback HTTP address')
    trustRenderer(mainWindow.webContents, rendererUrl.href)
    void mainWindow.loadURL(rendererUrl.href)
    // KHÔNG tự mở DevTools nữa — mở tay bằng F12 khi cần debug (xem bên dưới)
  } else {
    const page = join(__dirname, '../renderer/index.html')
    trustRenderer(mainWindow.webContents, pathToFileURL(page).href)
    void mainWindow.loadFile(page)
  }

  // F12 mở/tắt DevTools khi phát triển; bản cài cho cửa hàng cần Ctrl+Shift+F12 để khỏi bấm nhầm.
  mainWindow.webContents.on('before-input-event', (_e, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F12') return
    if (isDev || (input.control && input.shift)) mainWindow?.webContents.toggleDevTools()
  })

  // Cửa sổ hỏng (thiếu bộ nhớ, driver) thì tự tải lại; đơn đang nhập nằm trong bản nháp nên không mất.
  let lastReload = 0
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    if (quitting || details.reason === 'clean-exit') return
    console.error('[Cửa sổ dừng đột ngột]', details.reason, details.exitCode)
    const repeated = Date.now() - lastReload < 30000
    lastReload = Date.now()
    if (!repeated) { mainWindow?.webContents.reload(); return }
    void showMessageBox({
      type: 'error', title: 'Quản lý Mắt Kính', message: 'Màn hình bán hàng bị dừng nhiều lần',
      detail: 'Dữ liệu đã lưu vẫn an toàn. Nếu lặp lại, hãy khởi động lại máy tính.',
      buttons: ['Mở lại', 'Thoát'], defaultId: 0, cancelId: 1, noLink: true
    }).then(({ response }) => { if (response === 0) mainWindow?.webContents.reload(); else app.quit() })
  })
}

if (ownsInstance) void app.whenReady().then(async () => {
  patchIpcMainForRegistry()
  registerNetworkConfigIpc()
  registerImportLocal()
  registerSystemLocal()
  registerScanLocal()
  registerCameraLocal()

  if (!(await openDataLayer(() => quitting)) || quitting) return
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}).catch(error => { console.error('[Khởi tạo cửa sổ thất bại]', error); app.quit() })

if (ownsInstance) app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

if (ownsInstance) app.on('before-quit', event => {
  if (quitAllowed) return
  event.preventDefault()
  if (quitting) return
  quitting = true
  void teardownDataLayer().then(() => { quitAllowed = true; app.quit() }).catch(error => {
    console.error('[Đóng dữ liệu thất bại]', error)
    app.exit(1)
  })
})
