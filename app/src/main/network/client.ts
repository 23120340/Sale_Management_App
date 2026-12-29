import { ipcMain } from 'electron'
import { CLIENT_LOCAL_ONLY_CHANNELS, FORWARDED_CHANNELS } from './channels'
import { isPairingKey, rpcEndpoint } from './security'
import { remoteCall } from './transport'

export function registerForwarding(serverHost: string, port: number, pairingKey: string): void {
  rpcEndpoint(serverHost, port)
  if (!isPairingKey(pairingKey)) throw new Error('Thiếu mã ghép nối Máy chủ')
  for (const channel of FORWARDED_CHANNELS) {
    ipcMain.handle(channel, (_e, ...args) => remoteCall(serverHost, port, pairingKey, channel, args))
  }
  for (const channel of CLIENT_LOCAL_ONLY_CHANNELS) {
    ipcMain.handle(channel, () => { throw new Error('Chức năng này chỉ thực hiện trực tiếp trên Máy chủ') })
  }
}
