import { ipcMain } from 'electron'
import { networkInterfaces } from 'node:os'
import { loadNetworkConfig, saveNetworkConfig, type NetworkConfig } from '../network/config'
import { applyNetworkModeChange } from '../network/lifecycle'

export function registerNetworkConfigIpc(): void {
  ipcMain.handle('network:getConfig', () => loadNetworkConfig())

  ipcMain.handle('network:setConfig', (_e, cfg: NetworkConfig) => {
    saveNetworkConfig(cfg)
    applyNetworkModeChange()
    return { ok: true }
  })

  ipcMain.handle('network:resetConfig', () => {
    saveNetworkConfig({ mode: null, port: 4321 })
    applyNetworkModeChange()
    return { ok: true }
  })

  ipcMain.handle('network:localIp', () => {
    const nets = networkInterfaces()
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] ?? []) {
        if (net.family === 'IPv4' && !net.internal) return net.address
      }
    }
    return null
  })
}