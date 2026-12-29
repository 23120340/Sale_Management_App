import { app } from 'electron'
import { join } from 'node:path'
import { readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { createPairingKey, isPairingKey, validateHost, validatePort } from './security'

export interface NetworkConfig {
  mode: 'server' | 'client' | 'standalone' | null
  serverHost?: string
  port: number
  pairingKey?: string
}

export type PublicNetworkConfig = Omit<NetworkConfig, 'pairingKey'> & { paired: boolean }

export function publicNetworkConfig(cfg: NetworkConfig): PublicNetworkConfig {
  const { pairingKey, ...visible } = cfg
  return { ...visible, paired: isPairingKey(pairingKey) }
}

const configPath = (): string => join(app.getPath('userData'), 'network-config.json')

export function loadNetworkConfig(): NetworkConfig {
  const p = configPath()
  if (!existsSync(p)) return { mode: null, port: 4321 }
  try {
    const raw: unknown = JSON.parse(readFileSync(p, 'utf-8'))
    const cfg = validateNetworkConfig(raw)
    // Old unpaired LAN configurations must go through secure setup again.
    if ((cfg.mode === 'server' || cfg.mode === 'client') && !isPairingKey(cfg.pairingKey)) return { mode: null, port: 4321 }
    return cfg
  } catch {
    return { mode: null, port: 4321 }
  }
}

let setupRequested = false

/** Khởi động lỗi: mở lại màn hình thiết lập trong lần chạy này; thiết lập cũ (kèm mã ghép nối) vẫn nằm trên đĩa. */
export function requestNetworkSetup(): void {
  setupRequested = true
}

/** Thiết lập mà cửa sổ ứng dụng đang dùng; khác bản lưu trên đĩa khi đang chờ thiết lập lại. */
export function activeNetworkConfig(): NetworkConfig {
  return setupRequested ? { mode: null, port: 4321 } : loadNetworkConfig()
}

export function saveNetworkConfig(cfg: NetworkConfig): void {
  // Ghi tệp tạm rồi đổi tên: mất điện giữa chừng không làm mất mã ghép nối.
  const target = configPath(), staging = `${target}.tmp`
  writeFileSync(staging, JSON.stringify(validateNetworkConfig(cfg), null, 2), { mode: 0o600 })
  renameSync(staging, target)
  setupRequested = false
}

export function validateNetworkConfig(value: unknown): NetworkConfig {
  if (!value || typeof value !== 'object') throw new Error('Thiết lập mạng không hợp lệ')
  const cfg = value as Record<string, unknown>
  if (cfg.mode !== null && cfg.mode !== 'server' && cfg.mode !== 'client' && cfg.mode !== 'standalone') throw new Error('Chế độ mạng không hợp lệ')
  const out: NetworkConfig = { mode: cfg.mode as NetworkConfig['mode'], port: validatePort(cfg.port) }
  if (out.mode === 'client') {
    out.serverHost = validateHost(cfg.serverHost)
    if (!isPairingKey(cfg.pairingKey)) throw new Error('Nhập mã ghép nối 64 ký tự từ Máy chủ')
    out.pairingKey = cfg.pairingKey.toLowerCase()
  } else if (out.mode === 'server') {
    if (!isPairingKey(cfg.pairingKey)) throw new Error('Máy chủ chưa có mã ghép nối; vui lòng thiết lập lại')
    out.pairingKey = cfg.pairingKey.toLowerCase()
  }
  return out
}

export function prepareNetworkConfig(value: unknown): NetworkConfig {
  if (value && typeof value === 'object' && (value as { mode?: unknown }).mode === 'server') {
    const existing = loadNetworkConfig()
    return validateNetworkConfig({ ...value, pairingKey: existing.mode === 'server' ? existing.pairingKey : createPairingKey() })
  }
  return validateNetworkConfig(value)
}
