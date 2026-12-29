import { randomBytes } from 'node:crypto'
import { isPairingKey, MAX_REQUEST_BYTES, MAX_RESPONSE_BYTES, openMessage, readRpcResponse, RPC_TIMEOUT_MS, rpcEndpoint, sealMessage } from './security'

async function readBounded(response: Response, maxBytes: number, controller: AbortController): Promise<string> {
  if (!response.ok) throw new Error(response.status === 401 ? 'Mã ghép nối sai, yêu cầu lặp lại hoặc đồng hồ hai máy lệch quá 2 phút' : `Máy chủ từ chối kết nối (${response.status})`)
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) { controller.abort(); throw new Error('Phản hồi Máy chủ quá lớn') }
  if (!response.body) throw new Error('Máy chủ không trả dữ liệu')
  const reader = response.body.getReader(), chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) { controller.abort(); throw new Error('Phản hồi Máy chủ quá lớn') }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function getSession(endpoint: string, key: string, controller: AbortController): Promise<string> {
  const challenge = randomBytes(16).toString('hex')
  const response = await fetch(endpoint.replace(/\/rpc$/, `/session?requestId=${challenge}`), { signal: controller.signal, redirect: 'error', headers: { 'Cache-Control': 'no-store' } })
  const body = await readBounded(response, 4096, controller)
  let session: { requestId?: unknown; sessionId?: unknown }
  try { session = openMessage(body, key, 'session') as typeof session }
  catch { throw new Error('Không xác minh được Máy chủ. Kiểm tra mã ghép nối, địa chỉ và phiên bản ứng dụng.') }
  if (!session || session.requestId !== challenge || typeof session.sessionId !== 'string' || !/^[a-f\d]{32}$/.test(session.sessionId)) throw new Error('Không xác minh được Máy chủ bằng mã ghép nối')
  return session.sessionId
}

export async function remoteCall(host: string, port: number, key: string, channel?: string, args: unknown[] = []): Promise<unknown> {
  const endpoint = rpcEndpoint(host, port)
  if (!isPairingKey(key)) throw new Error('Thiếu mã ghép nối Máy chủ')
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS)
  let sent = false
  try {
    const sessionId = await getSession(endpoint, key, controller)
    if (channel === undefined) return { ok: true }
    const requestId = randomBytes(16).toString('hex')
    const body = sealMessage({ requestId, sessionId, timestamp: Date.now(), channel, args }, key, 'request')
    if (Buffer.byteLength(body) > MAX_REQUEST_BYTES) throw new Error('Yêu cầu quá lớn')
    // Never retry mutations automatically: an interrupted reply may follow a committed write.
    sent = true
    const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: controller.signal, redirect: 'error' })
    const data = readRpcResponse(openMessage(await readBounded(response, MAX_RESPONSE_BYTES, controller), key, 'response'), requestId)
    if (data.error) throw new Error(data.error)
    return data.result
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'AbortError'
    // fetch của Node báo mọi lỗi mạng là TypeError "fetch failed"; người bán cần biết phải làm gì.
    if (!timedOut && !(error instanceof TypeError)) throw error
    throw new Error(sent
      ? `${timedOut ? 'Máy chủ trả lời quá lâu' : 'Mất kết nối khi Máy chủ đang xử lý'}. Kiểm tra lịch sử trước khi nhập lại giao dịch.`
      : `Không kết nối được tới Máy chủ${timedOut ? ' (hết thời gian chờ)' : ''}. Kiểm tra máy chủ đang mở ứng dụng và hai máy cùng mạng.`)
  } finally { clearTimeout(timeout) }
}
