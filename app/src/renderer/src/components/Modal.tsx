import { type ReactNode, useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

interface Props {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: string
  busy?: boolean
}

export default function Modal({ open, title, onClose, children, footer, width = 'max-w-lg', busy = false }: Props): JSX.Element | null {
  const dialog = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  const busyRef = useRef(busy)
  const wasOpen = useRef(false)
  const returnFocus = useRef<HTMLElement | null>(null)
  const headingId = useId()
  onCloseRef.current = onClose
  busyRef.current = busy
  // Capture the opener before child autoFocus runs during the DOM commit.
  if (open && !wasOpen.current) returnFocus.current = document.activeElement as HTMLElement | null
  wasOpen.current = open
  useEffect(() => {
    if (!open) return
    const focusable = (): HTMLElement[] => Array.from(dialog.current?.querySelectorAll<HTMLElement>(
      'input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), a[href], [tabindex="0"]'
    ) ?? []).filter(element => !element.hidden && element.getClientRects().length > 0)
    if (!dialog.current?.contains(document.activeElement)) (focusable().find(element => element.tagName !== 'BUTTON') ?? focusable()[0] ?? dialog.current)?.focus()
    const onKey = (e: KeyboardEvent): void => {
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]')
      if (dialogs[dialogs.length - 1] !== dialog.current) return
      if (e.key === 'Escape') { e.preventDefault(); if (!busyRef.current) onCloseRef.current() }
      if (e.key === 'Tab') {
        const elements = focusable(), first = elements[0], last = elements[elements.length - 1]
        if (!first) { e.preventDefault(); dialog.current?.focus(); return }
        if (!dialog.current?.contains(document.activeElement)) { e.preventDefault(); first.focus() }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      const remaining = document.querySelectorAll('[role="dialog"][aria-modal="true"]')
      const top = remaining[remaining.length - 1]
      if (returnFocus.current?.isConnected && (!top || top.contains(returnFocus.current))) returnFocus.current.focus()
    }
  }, [open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div aria-hidden="true" className="absolute inset-0 bg-ink-950/70 backdrop-blur-sm animate-fade-in" />
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={headingId} aria-busy={busy} tabIndex={-1} className={`relative flex max-h-[calc(100vh-2rem)] w-full flex-col ${width} glass-card animate-fade-up overflow-hidden border-white/15 bg-ink-900/95`}>
        <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
          <h3 id={headingId} className="text-2xl text-white">{title}</h3>
          <button
            type="button" aria-label="Đóng hộp thoại" disabled={busy}
            onClick={onClose}
            className="grid h-11 w-11 place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {/* Phần cuộn phải là div: fieldset không chịu co trong khung flex nên nội dung sẽ đè lên hàng nút. */}
        <div data-dialog-body className="min-h-0 overflow-y-auto">
          <fieldset disabled={busy} className="min-w-0 px-5 py-5">{children}</fieldset>
        </div>
        {footer && (
          <fieldset disabled={busy} className="flex min-w-0 shrink-0 justify-end gap-3 border-t border-white/10 px-5 py-4">{footer}</fieldset>
        )}
      </div>
    </div>
  )
}
