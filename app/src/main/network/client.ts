import { ipcMain } from 'electron'
import { FORWARDED_CHANNELS } from './channels'

interface RpcResponse {
  result?: unknown
  error?: string
}

export function registerForwarding(serverHost: string, port: number): void {
  const endpoint = `http://${serverHost}:${port}/rpc`

  const call = async (channel: string, args: unknown[]): Promise<unknown> => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel, args })
    })
    const data = (await res.json()) as RpcResponse
    if (data.error) throw new Error(data.error)
    return data.result
  }

  for (const channel of FORWARDED_CHANNELS) {
    ipcMain.handle(channel, (_e, ...args) => call(channel, args))
  }
}