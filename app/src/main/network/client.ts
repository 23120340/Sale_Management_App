import { ipcMain } from 'electron'
import { FORWARDED_CHANNELS } from './channels'

interface RpcResponse {
  result?: unknown
  error?: string
}

export function registerForwarding(serverHost: string, port: number): void {
  const endpoint = `http://${serverHost}:${port}/rpc`

  const call = async (channel: string, args: unknown[]): Promise<unknown> => {
    console.log('[Network][Client] Preparing to call:', channel, endpoint) // THÊM
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 8000)
    try {
        const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel, args }),
        signal: controller.signal
        })
        console.log('[Network][Client] Response received:', channel, res.status) 
        const data = (await res.json()) as RpcResponse
        if (data.error) throw new Error(data.error)
        return data.result
    } catch (err) {
        console.error('[Network][Client] LỖI khi gọi:', channel, err) 
        if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Không kết nối được tới Máy chủ (hết thời gian chờ)')
        }
        throw err
    } finally {
        clearTimeout(timeout)
    }
  }

  for (const channel of FORWARDED_CHANNELS) {
    ipcMain.handle(channel, (_e, ...args) => call(channel, args))
  }
}