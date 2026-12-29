import { app, ipcMain } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { cameraOffer, cameraPairPhone, cameraPublish, cameraStatus, isCameraRunning, lanHosts, startCamera, stopCamera } from '../camera/go2rtc'
import { scanCertificate } from '../scan/tls'
import { setCameraHandlers } from '../scan/service'
import { normalizeLabelImage } from './scan'
import { CameraCaptureInbox } from '../camera/captures'
import { handlerRegistry } from '../network/registry'
import { showSaveDialog } from '../lib/dialogs'

const captures = new CameraCaptureInbox({
  running: isCameraRunning,
  normalize: frame => normalizeLabelImage(frame, 60_000_000),
  handler: name => handlerRegistry.get(name)
})

/** Camera quầy chỉ chạy trên máy đang ngồi bán (không chuyển qua máy chủ LAN). */
export function registerCameraLocal(): void {
  ipcMain.handle('camera:start', () => startCamera())
  ipcMain.handle('camera:stop', () => { captures.clear(); stopCamera(); return { ok: true } })
  ipcMain.handle('camera:status', () => cameraStatus())
  ipcMain.handle('camera:offer', (_e, sdp: unknown) => cameraOffer(sdp))
  ipcMain.handle('camera:pairPhone', () => cameraPairPhone())
  ipcMain.handle('camera:setContext', (event, value: unknown) => {
    const v = (value ?? {}) as Record<string, unknown>
    return captures.setContext({ownerId:event.sender.id,alive:()=>!event.sender.isDestroyed(),
      draftId:v.draftId,twoSides:v.twoSides,enabled:v.enabled})
  })
  // Chứng chỉ công khai của quầy để cài lên iPhone (chưa có thì tạo; khóa riêng vẫn nằm trên Windows, được DPAPI bảo vệ).
  ipcMain.handle('camera:exportCertificate', async () => {
    const host = lanHosts()[0]
    if (!host) throw Error('Máy tính chưa vào Wi-Fi/LAN của cửa hàng')
    const cert = await scanCertificate(host)
    const choice = await showSaveDialog({ defaultPath: 'ChungChiQuay-iPhone.cer', filters: [{ name: 'Chứng chỉ công khai', extensions: ['cer'] }] })
    if (choice.canceled || !choice.filePath) return { ok: false, fingerprint: cert.fingerprint }
    await writeFile(choice.filePath, await readFile(cert.certificatePath))
    return { ok: true, fingerprint: cert.fingerprint }
  })
  setCameraHandlers({
    offer: cameraPublish,
    state: (clientId, captureId) => captures.state(clientId, captureId),
    photos: (frames, request) => captures.photos(frames, request),
    scan:(image,request)=>captures.scan(image,request),
    resetScan:(clientId,contextId,id,enabled)=>captures.resetScan(clientId,contextId,id,enabled)
  })
  app.on('will-quit', () => stopCamera())
}
