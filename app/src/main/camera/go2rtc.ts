/* Camera quầy qua go2rtc: iPhone mở trang /camera bằng Safari (HTTPS + chứng chỉ quầy), phát camera
   bằng WebRTC vào go2rtc trên máy Windows; app xem trực tiếp trên chính máy này và cắt khung hình để đọc tem.

   Ranh giới an toàn:
   - API go2rtc chỉ nghe 127.0.0.1 (cổng ngẫu nhiên). iPhone không gọi thẳng go2rtc: SDP đi qua máy chủ HTTPS
     của quầy, nơi kiểm token có được từ QR một lần.
   - Không mở RTSP/RTMP; không dùng STUN/Internet.
   - Chỉ chạy khi chủ cửa hàng bật camera, tắt cùng app. */
import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { closeCameraPairings, scanHosts, startCameraPairing } from '../scan/service'
import { preferPhysicalHosts } from '../network/lanAddress'

export const CAMERA_STREAM = 'quay'

export interface CameraInfo {
  running: boolean
  /** iPhone đang phát hình vào hay chưa. */
  live: boolean
  hosts: string[]
  error?: string
}

let child: ChildProcess | null = null
let apiPort = 0
let lastError = ''
let starting: Promise<void> | null = null

function dir(): string {
  const d = join(app.getPath('userData'), 'go2rtc')
  mkdirSync(d, { recursive: true })
  return d
}

/** Địa chỉ LAN cho iPhone. */
export function lanHosts(): string[] {
  return preferPhysicalHosts(scanHosts())
}

export function go2rtcBinary(): string {
  const candidates = app.isPackaged
    ? [join(process.resourcesPath, 'go2rtc', 'go2rtc.exe')]
    : [join(app.getAppPath(), 'vendor', 'go2rtc', 'go2rtc.exe'), join(process.cwd(), 'vendor', 'go2rtc', 'go2rtc.exe')]
  const found = candidates.find((p) => existsSync(p))
  if (!found) throw Error('Thiếu go2rtc.exe. Chạy "npm run fetch:go2rtc" rồi mở lại app.')
  return found
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => (address && typeof address === 'object' ? resolve(address.port) : reject(Error('Không lấy được cổng trống'))))
    })
  })
}

function yaml(apiPortValue: number, webrtcPort: number): string {
  return [
    'api:',
    `  listen: "127.0.0.1:${apiPortValue}"`,
    'rtsp:',
    '  listen: ""',
    'rtmp:',
    '  listen: ""',
    'srtp:',
    '  listen: ""',
    'webrtc:',
    // Nghe mọi địa chỉ để iPhone trong LAN gửi được hình; khai báo thêm 127.0.0.1 cho khung xem trên máy này.
    `  listen: ":${webrtcPort}"`,
    '  candidates:',
    `    - 127.0.0.1:${webrtcPort}`,
    '  ice_servers: []',
    'streams:',
    `  ${CAMERA_STREAM}:`,
    'log:',
    '  level: warn',
    ''
  ].join('\n')
}

async function api(path: string, init?: RequestInit): Promise<Response> {
  if (!child || !apiPort) throw Error('Camera quầy chưa bật')
  return fetch(`http://127.0.0.1:${apiPort}${path}`, { ...init, signal: AbortSignal.timeout(5000) })
}

export async function startCamera(): Promise<CameraInfo> {
  if (child) return cameraStatus()
  if (!starting) {
    starting = (async () => {
      const binary = go2rtcBinary()
      const [a, w] = [await freePort(), await freePort()]
      const configPath = join(dir(), 'go2rtc.yaml')
      writeFileSync(configPath, yaml(a, w), { mode: 0o600 })
      lastError = ''
      const proc = spawn(binary, ['-config', configPath], { cwd: dir(), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
      proc.stderr?.resume()
      proc.once('exit', (code) => {
        if (child === proc) { child = null; apiPort = 0 }
        if (code) lastError = `go2rtc dừng bất thường (mã ${code}). Bật lại camera.`
      })
      // Phần mềm diệt virus chặn go2rtc.exe: báo lỗi trên màn hình thay vì làm dừng cả ứng dụng.
      proc.once('error', (error) => {
        console.error('[Camera quầy]', error)
        if (child === proc) { child = null; apiPort = 0 }
        lastError = 'Windows đang chặn bộ nhận hình camera. Cho phép go2rtc.exe trong phần mềm diệt virus rồi bật lại.'
      })
      child = proc
      apiPort = a
      // Chờ API sẵn sàng tối đa 8 giây.
      const deadline = Date.now() + 8000
      for (;;) {
        if (!child) throw Error(lastError || 'go2rtc không khởi động được')
        try { if ((await api('/api')).ok) break } catch { /* chưa sẵn sàng */ }
        if (Date.now() > deadline) { stopCamera(); throw Error('go2rtc không phản hồi. Thử bật lại camera.') }
        await new Promise((r) => setTimeout(r, 200))
      }
    })().finally(() => { starting = null })
  }
  await starting
  return cameraStatus()
}

export function isCameraRunning(): boolean {
  return !!child
}

export function stopCamera(): void {
  closeCameraPairings()
  const proc = child
  child = null
  apiPort = 0
  if (proc && proc.exitCode === null) proc.kill()
}

export async function cameraStatus(): Promise<CameraInfo> {
  let live = false
  if (child) {
    try {
      const r = await api(`/api/streams?src=${CAMERA_STREAM}`)
      if (r.ok) {
        const body = (await r.json()) as { producers?: unknown[] | null }
        live = Array.isArray(body.producers) && body.producers.length > 0
      }
    } catch { /* coi như chưa có hình */ }
  }
  return { running: !!child, live, hosts: lanHosts(), ...(lastError ? { error: lastError } : {}) }
}

/** iPhone (Safari) đẩy hình vào go2rtc qua WebRTC/WHIP. Chỉ gọi từ máy chủ HTTPS của quầy sau khi kiểm token. */
export async function cameraPublish(sdp: string): Promise<string> {
  if (!child) throw Error('Camera trên Windows chưa bật. Bấm Bật camera iPhone trên máy tính.')
  if (!sdp.startsWith('v=0') || sdp.length > 20000) throw Error('Yêu cầu phát camera không hợp lệ')
  const r = await api(`/api/webrtc?dst=${CAMERA_STREAM}`, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: sdp })
  const text = await r.text()
  if (!r.ok || !text.startsWith('v=0')) throw Error(`go2rtc chưa nhận hình (mã ${r.status})`)
  return text
}

/** QR để iPhone mở trang camera bằng Safari (không cần app). */
export async function cameraPairPhone(): Promise<{ url: string; qr: string; expiresAt: number; host: string; fingerprint: string }> {
  if (!child) throw Error('Bật camera trên Windows trước')
  const host = lanHosts()[0]
  if (!host) throw Error('Máy tính chưa vào Wi-Fi/LAN của cửa hàng')
  return startCameraPairing(host)
}

/** Trao đổi SDP cho khung xem trực tiếp. Renderer không gọi thẳng go2rtc nên CSP của trang giữ nguyên. */
export async function cameraOffer(sdp: unknown): Promise<string> {
  if (typeof sdp !== 'string' || !sdp.startsWith('v=0') || sdp.length > 20000) throw Error('Yêu cầu xem camera không hợp lệ')
  const r = await api(`/api/webrtc?src=${CAMERA_STREAM}`, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: sdp })
  const text = await r.text()
  if (!r.ok) throw Error(r.status === 500 ? 'Chưa có hình từ iPhone. Mở trang camera trên iPhone và bấm Bắt đầu phát.' : `go2rtc báo lỗi ${r.status}`)
  if (!text.startsWith('v=0')) throw Error('go2rtc trả về dữ liệu không hợp lệ')
  return text
}
