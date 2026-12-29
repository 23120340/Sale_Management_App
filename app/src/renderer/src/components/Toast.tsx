import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, AlertTriangle, Info, Undo2, X } from 'lucide-react'

type ToastType = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  message: string
  type: ToastType
  detail?: string
  duration: number
  action?: { label: string; onClick: () => void }
}

interface ToastApi {
  notify: (message: string, opts?: { type?: ToastType; detail?: string; action?: ToastItem['action']; duration?: number }) => void
  success: (message: string, detail?: string) => void
  error: (message: string, detail?: string) => void
}

const Ctx = createContext<ToastApi | null>(null)

// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastApi {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useToast phải dùng trong <ToastProvider>')
  return ctx
}

const ICON: Record<ToastType, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: AlertTriangle,
  info: Info
}
const COLOR: Record<ToastType, string> = {
  success: 'border-emerald-400/40 text-emerald-200',
  error: 'border-rose-400/50 text-rose-200',
  info: 'border-brand-400/40 text-brand-100'
}
/** Lỗi và nút Hoàn tác phải đứng đủ lâu để đọc xong và kịp bấm. */
const DURATION: Record<ToastType, number> = { success: 4500, info: 6000, error: 10000 }
const ACTION_DURATION = 15000
const MAX_VISIBLE = 4

function ToastCard({ item, onClose }: { item: ToastItem; onClose: (id: number) => void }): JSX.Element {
  // Đang rê chuột đọc hoặc đang chọn nút thì chưa tắt.
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (held) return
    const timer = setTimeout(() => onClose(item.id), item.duration)
    return () => clearTimeout(timer)
  }, [held, item.id, item.duration, onClose])
  const Icon = ICON[item.type]
  return (
    <div
      role={item.type === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className={`pointer-events-auto animate-fade-up rounded-2xl border bg-ink-800 p-4 shadow-2xl ring-1 ring-black/40 ${COLOR[item.type]}`}
    >
      <div className="flex items-start gap-3">
        <Icon aria-hidden="true" className="mt-0.5 h-6 w-6 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-base font-semibold text-white">{item.message}</p>
          {item.detail && <p className="mt-1 break-words text-sm text-slate-200">{item.detail}</p>}
          {item.action && (
            <button
              type="button"
              onClick={() => {
                item.action?.onClick()
                onClose(item.id)
              }}
              className="btn-ghost mt-3 text-white"
            >
              <Undo2 aria-hidden="true" className="h-5 w-5" /> {item.action.label}
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label="Đóng thông báo"
          onClick={() => onClose(item.id)}
          className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>
    </div>
  )
}

export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const [items, setItems] = useState<ToastItem[]>([])
  const idRef = useRef(0)

  const remove = useCallback((id: number) => setItems((p) => p.filter((t) => t.id !== id)), [])

  // Một đối tượng cố định cho cả phiên: trang nào cũng dùng được trong useEffect mà không chạy lại vô cớ.
  const api = useMemo<ToastApi>(() => {
    const notify: ToastApi['notify'] = (message, opts) => {
      const type = opts?.type ?? 'info'
      const item: ToastItem = {
        id: ++idRef.current,
        message,
        type,
        // String(error) sinh ra tiền tố "Error: " mà người bán không cần thấy.
        detail: opts?.detail?.replace(/^(?:\w*Error:\s*)+/, '') || undefined,
        action: opts?.action,
        duration: opts?.duration ?? (opts?.action ? ACTION_DURATION : DURATION[type])
      }
      // Cùng một thông báo, hoặc lỗi cùng một nguyên nhân, thì thay chỗ chứ không xếp chồng che màn hình.
      const repeats = (t: ToastItem): boolean =>
        t.type === type && !t.action && (t.message === message || (type === 'error' && !!item.detail && t.detail === item.detail))
      setItems((p) => [...p.filter((t) => !repeats(t)), item].slice(-MAX_VISIBLE))
    }
    return {
      notify,
      success: (message, detail) => notify(message, { type: 'success', detail }),
      error: (message, detail) => notify(message, { type: 'error', detail })
    }
  }, [])

  return (
    <Ctx.Provider value={api}>
      {children}
      {/* Giữa mép trên: góc phải dưới là chỗ của các nút Lưu, In, Thanh toán. */}
      <div data-toasts className="pointer-events-none fixed left-1/2 top-2 z-[100] flex w-[24rem] max-w-[calc(100vw-2.5rem)] -translate-x-1/2 flex-col-reverse gap-2">
        {items.map((item) => <ToastCard key={item.id} item={item} onClose={remove} />)}
      </div>
    </Ctx.Provider>
  )
}
