import { createServer, type Server } from 'node:http'
import { randomBytes } from 'node:crypto'
import { REMOTE_CHANNELS } from './channels'
import { isPairingKey, MAX_REQUEST_BYTES, MAX_RESPONSE_BYTES, openMessage, ReplayGuard, RPC_TIMEOUT_MS, sealMessage, validatePort } from './security'

type RpcHandler = (...args: unknown[]) => unknown | Promise<unknown>
let serverInstance: Server | null = null

export function createRpcServer(pairingKey: string, handlers: ReadonlyMap<string, RpcHandler>): Server {
  if (!isPairingKey(pairingKey)) throw new Error('Thiếu mã ghép nối Máy chủ')
  const replay = new ReplayGuard()
  const sessionId = randomBytes(16).toString('hex')
  let active = 0
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.headers.origin) { res.writeHead(403).end(); req.resume(); return }
    const challenge = req.url?.match(/^\/session\?requestId=([a-f\d]{32})$/)
    if (req.method === 'GET' && challenge) {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(sealMessage({ requestId: challenge[1], sessionId }, pairingKey, 'session'))
      req.resume(); return
    }
    if (req.method !== 'POST' || req.url !== '/rpc') { res.writeHead(404).end(); req.resume(); return }
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') { res.writeHead(415).end(); req.resume(); return }
    if (active >= 64) { res.writeHead(503).end(); req.resume(); return }
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) { res.writeHead(413).end(); req.resume(); return }
    active++
    let finished = false, size = 0
    const chunks: Buffer[] = []
    const release = (): void => { if (!finished) { finished = true; active-- } }
    res.once('close', release)
    req.once('error', () => { release(); res.destroy() })
    req.on('data', (chunk: Buffer) => {
      if (finished) return
      size += chunk.length
      if (size > MAX_REQUEST_BYTES) { release(); res.writeHead(413).end(); req.resume(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (finished) return
      let request: { requestId: string; sessionId: string; timestamp: number; channel: string; args: unknown[] }
      try {
        const parsed = openMessage(Buffer.concat(chunks).toString('utf8'), pairingKey, 'request')
        if (!parsed || typeof parsed !== 'object') throw new Error('Invalid request')
        request = parsed as typeof request
        if (request.sessionId !== sessionId || !replay.accept(request.requestId, request.timestamp)) throw new Error('Invalid or repeated request')
      } catch { res.writeHead(401).end(); return }
      const reply = (value: object): void => {
        if (res.destroyed || res.writableEnded) return
        let encoded = sealMessage({ requestId: request.requestId, ...value }, pairingKey, 'response')
        if (Buffer.byteLength(encoded) > MAX_RESPONSE_BYTES) encoded = sealMessage({ requestId: request.requestId, error: 'Kết quả quá lớn; vui lòng thu hẹp bộ lọc' }, pairingKey, 'response')
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(encoded)
      }
      if (typeof request.channel !== 'string' || request.channel.length > 128 || !REMOTE_CHANNELS.has(request.channel) || !Array.isArray(request.args) || request.args.length > 32) {
        reply({ error: 'Chức năng này chỉ thực hiện trực tiếp trên Máy chủ' }); return
      }
      const handler = handlers.get(request.channel)
      if (!handler) { reply({ error: 'Chức năng chưa sẵn sàng trên Máy chủ' }); return }
      void Promise.resolve().then(() => handler(...request.args)).then(
        result => reply({ result }),
        error => reply({ error: error instanceof Error ? error.message : 'Không xử lý được yêu cầu' })
      ).catch(() => { if (!res.writableEnded) res.destroy() })
    })
  })
  server.requestTimeout = RPC_TIMEOUT_MS
  server.headersTimeout = RPC_TIMEOUT_MS
  server.timeout = RPC_TIMEOUT_MS
  server.keepAliveTimeout = 1000
  server.maxHeadersCount = 32
  server.maxConnections = 100
  server.on('timeout', socket => socket.destroy())
  return server
}

export async function startNetworkServer(port: number, pairingKey: string, handlers: ReadonlyMap<string, RpcHandler>): Promise<void> {
  if (serverInstance) throw new Error('Máy chủ mạng đã được mở')
  validatePort(port)
  const server = createRpcServer(pairingKey, handlers)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '0.0.0.0', () => { server.removeListener('error', reject); resolve() })
  })
  server.on('error', error => console.error('[Network] Máy chủ gặp lỗi:', error.message))
  serverInstance = server
}

export async function stopNetworkServer(): Promise<void> {
  const server = serverInstance
  serverInstance = null
  if (!server) return
  await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections() })
}
