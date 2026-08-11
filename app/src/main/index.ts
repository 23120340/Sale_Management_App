import { app, BrowserWindow, shell } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { registerNetworkConfigIpc } from './ipc/network'
import { registerImportLocal, registerSystemLocal } from './ipc'
import { initDataLayer, teardownDataLayer } from './network/lifecycle'

const isDev = !app.isPackaged
let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  const configuredIconPath = isDev ? join(__dirname, '../../build/icon.ico') : join(process.resourcesPath, 'icon.ico')
  const icon = existsSync(configuredIconPath) ? configuredIconPath : undefined

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    icon,
    autoHideMenuBar: true,
    backgroundColor: '#0b1020',
    title: 'Quản lý Mắt Kính',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
    mainWindow?.setAlwaysOnTop(true)
    mainWindow?.focus()
    mainWindow?.setAlwaysOnTop(false)
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
    // KHÔNG tự mở DevTools nữa — mở tay bằng F12 khi cần debug (xem bên dưới)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  // Mở/tắt DevTools thủ công bằng F12, tránh DevTools tự mở cướp focus lúc khởi động
  mainWindow.webContents.on('before-input-event', (_e, input) => {
    if (input.key === 'F12') mainWindow?.webContents.toggleDevTools()
  })
}

app.whenReady().then(() => {
  registerNetworkConfigIpc()
  registerImportLocal()
  registerSystemLocal()

  try {
    initDataLayer()
  } catch (err) {
    console.error('[Khởi tạo thất bại]', err)
  }

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    teardownDataLayer() // đóng DB + dừng server mạng (nếu đang mở) trước khi thoát
    app.quit()
  }
})
