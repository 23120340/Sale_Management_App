import { app } from 'electron'
import { join } from 'node:path'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

export interface NetworkConfig {
  mode: 'server' | 'client' | 'standalone' | null
  serverHost?: string
  port: number
}

const configPath = (): string => join(app.getPath('userData'), 'network-config.json')

export function loadNetworkConfig(): NetworkConfig {
  const p = configPath()
  if (!existsSync(p)) return { mode: null, port: 4321 }
  try {
    return JSON.parse(readFileSync(p, 'utf-8'))
  } catch {
    return { mode: null, port: 4321 }
  }
}

export function saveNetworkConfig(cfg: NetworkConfig): void {
  writeFileSync(configPath(), JSON.stringify(cfg, null, 2))
}