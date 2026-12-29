import type { IpcMainInvokeEvent, WebContents } from 'electron'

const renderers = new Map<number, string>()

export function sameRendererDocument(actual: string, expected: string): boolean {
  try {
    const a = new URL(actual), b = new URL(expected)
    a.hash = ''; b.hash = ''
    return a.href === b.href
  } catch { return false }
}

export function trustRenderer(contents: WebContents, documentUrl: string): void {
  renderers.set(contents.id, documentUrl)
  contents.once('destroyed', () => renderers.delete(contents.id))
}

export function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const expected = renderers.get(event.sender.id)
  if (!expected || event.sender.isDestroyed() || !event.senderFrame || event.senderFrame !== event.sender.mainFrame || !sameRendererDocument(event.senderFrame.url, expected)) {
    throw new Error('Yêu cầu không đến từ cửa sổ ứng dụng được phép')
  }
}

export function safeExternalUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch { return null }
}
