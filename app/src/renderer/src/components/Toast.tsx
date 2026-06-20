import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, AlertTriangle, Info, Undo2, X } from 'lucide-react'

type ToastType = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  message: string
  type: ToastType
  detail?: string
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
  success: 'border-emerald-400/30 text-emerald-200',
  error: 'border-rose-400/30 text-rose-200',
  info: 'border-brand-400/30 text-brand-100'
}

export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const [items, setItems] = useState<ToastItem[]>([])
  const idRef = useRef(0)

  const remove = useCallback((id: number) => setItems((p) => p.filter((t) => t.id !== id)), [])

  const notify = useCallback<ToastApi['notify']>(
    (message, opts) => {
      const id = ++idRef.current
      const item: ToastItem = { id, message, type: opts?.type ?? 'info', detail: opts?.detail, action: opts?.action }
      setItems((p) => [...p, item])
      const dur = opts?.duration ?? (opts?.action ? 7000 : 3500)
      setTimeout(() => remove(id), dur)
    },
    [remove]
  )

  const api: ToastApi = {
    notify,
    success: (m, d) => notify(m, { type: 'success', detail: d }),
    error: (m, d) => notify(m, { type: 'error', detail: d })
  }

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex w-80 flex-col gap-2">
        {items.map((t) => {
          const Icon = ICON[t.type]
          return (
            <div
              key={t.id}
              className={`pointer-events-auto animate-fade-up rounded-xl border bg-ink-800 p-3.5 shadow-2xl ring-1 ring-black/40 ${COLOR[t.type]}`}
            >
              <div className="flex items-start gap-2.5">
                <Icon className="mt-0.5 h-5 w-5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-white">{t.message}</p>
                  {t.detail && <p className="mt-0.5 text-xs text-slate-300">{t.detail}</p>}
                  {t.action && (
                    <button
                      onClick={() => {
                        t.action?.onClick()
                        remove(t.id)
                      }}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/20"
                    >
                      <Undo2 className="h-3.5 w-3.5" /> {t.action.label}
                    </button>
                  )}
                </div>
                <button onClick={() => remove(t.id)} className="shrink-0 text-slate-500 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </Ctx.Provider>
  )
}
