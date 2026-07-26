import { createServer, type Server } from 'node:http'
import { handlerRegistry } from './registry'

let serverInstance: Server | null = null

export function startNetworkServer(port: number): void {
  if (serverInstance) return
  const server = createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/rpc') {
      res.writeHead(404).end()
      return
    }
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', async () => {
      try {
        const { channel, args } = JSON.parse(body || '{}') as { channel: string; args: unknown[] }
        console.log('[Network][Server] Request received:', channel)
        const handler = handlerRegistry.get(channel)
        if (!handler) {
          res.writeHead(404, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: `Không có channel: ${channel}` }))
          return
        }
        const result = await handler(...(args ?? []))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ result }))
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
      }
    })
  })
  server.listen(port, '0.0.0.0', () => {
    console.log(`[Network] Server running on port ${port}`)
  })
  serverInstance = server
}

export function stopNetworkServer(): void {
  serverInstance?.close()
  serverInstance = null
}