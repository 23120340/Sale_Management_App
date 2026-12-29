import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { isIP } from 'node:net'

export const MAX_REQUEST_BYTES = 2 * 1024 * 1024
export const MAX_RESPONSE_BYTES = 32 * 1024 * 1024
export const RPC_TIMEOUT_MS = 12000
export const CLOCK_WINDOW_MS = 2 * 60 * 1000
export const isPairingKey = (key: unknown): key is string => typeof key === 'string' && /^[a-f\d]{64}$/i.test(key)
export const createPairingKey = (): string => randomBytes(32).toString('hex')

export function validatePort(port: unknown): number {
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('Cổng kết nối phải là số nguyên từ 1024 đến 65535')
  }
  return port
}

export function validateHost(host: unknown): string {
  // Explicit IP addresses avoid URL injection, DNS rebinding and credential-bearing URLs.
  if (typeof host !== 'string' || !isIP(host.trim())) throw new Error('Nhập địa chỉ IP hợp lệ của Máy chủ')
  const value = host.trim()
  if (value === '0.0.0.0' || value === '::' || value.includes('%')) throw new Error('Địa chỉ Máy chủ không hợp lệ')
  return value
}

export function rpcEndpoint(host: string, port: number): string {
  const value = validateHost(host)
  return `http://${isIP(value) === 6 ? `[${value}]` : value}:${validatePort(port)}/rpc`
}

function keyBytes(key: string): Buffer {
  if (!isPairingKey(key)) throw new Error('Mã ghép nối không hợp lệ')
  return Buffer.from(key, 'hex')
}

export function sealMessage(value: unknown, key: string, direction: 'request' | 'response' | 'session'): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyBytes(key), iv)
  cipher.setAAD(Buffer.from(`SaleManagementApp:rpc:v1:${direction}`))
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') })
}

export function openMessage(body: string, key: string, direction: 'request' | 'response' | 'session'): unknown {
  const envelope = JSON.parse(body) as Record<string, unknown>
  if (!envelope || envelope.v !== 1 || typeof envelope.iv !== 'string' || typeof envelope.tag !== 'string' || typeof envelope.data !== 'string') throw new Error('Gói kết nối không hợp lệ')
  const iv = Buffer.from(envelope.iv, 'base64'), tag = Buffer.from(envelope.tag, 'base64')
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Gói kết nối không hợp lệ')
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(key), iv)
  decipher.setAAD(Buffer.from(`SaleManagementApp:rpc:v1:${direction}`))
  decipher.setAuthTag(tag)
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]).toString('utf8'))
}

export class ReplayGuard {
  private readonly seen = new Map<string, number>()
  accept(id: unknown, timestamp: unknown, now = Date.now()): boolean {
    if (typeof id !== 'string' || !/^[a-f\d]{32}$/.test(id) || typeof timestamp !== 'number' || !Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > CLOCK_WINDOW_MS) return false
    for (const [nonce, expires] of this.seen) if (expires < now) this.seen.delete(nonce)
    if (this.seen.has(id) || this.seen.size >= 10000) return false
    // Keep future-dated accepted requests until their complete acceptance window ends.
    this.seen.set(id, timestamp + CLOCK_WINDOW_MS)
    return true
  }
}

export function readRpcResponse(value: unknown, requestId: string): { result?: unknown; error?: string } {
  if (!value || typeof value !== 'object' || (value as { requestId?: unknown }).requestId !== requestId) throw new Error('Phản hồi Máy chủ không khớp yêu cầu')
  const response = value as { result?: unknown; error?: unknown }
  if (response.error !== undefined && typeof response.error !== 'string') throw new Error('Phản hồi Máy chủ không hợp lệ')
  return response as { result?: unknown; error?: string }
}
