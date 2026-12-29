import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { KeyRound } from 'lucide-react'
import CardTitle from './CardTitle'
import Modal from './Modal'
import { useToast } from './Toast'
import { useConfirm } from './ConfirmDialog'

type Unlock = () => Promise<boolean>
const Ctx = createContext<Unlock | null>(null)
const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const PIN = /^\d{4,6}$/

/** Gọi trước việc cần chủ tiệm: chưa đặt PIN hoặc vừa nhập xong thì đi tiếp ngay. */
// eslint-disable-next-line react-refresh/only-export-components
export function useOwner(): Unlock {
  const unlock = useContext(Ctx)
  if (!unlock) throw new Error('useOwner phải dùng trong <OwnerProvider>')
  return unlock
}

function PinInput({ label, value, onValue, autoFocus }: { label: string; value: string; onValue: (pin: string) => void; autoFocus?: boolean }): JSX.Element {
  return (
    <label className="block"><span className="label">{label}</span>
      <input className="input text-center text-2xl tracking-[0.4em]" type="password" inputMode="numeric" autoComplete="off" maxLength={6} autoFocus={autoFocus}
        aria-label={label} value={value} onChange={(e) => onValue(e.target.value.replace(/\D/g, ''))} />
    </label>
  )
}

export function OwnerProvider({ children }: { children: ReactNode }): JSX.Element {
  const [answer, setAnswer] = useState<((ok: boolean) => void) | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const unlock = useCallback<Unlock>(async () => {
    try { if ((await window.api.owner.status()).unlocked) return true }
    // Không hỏi được thì cứ để thao tác chạy: máy giữ dữ liệu vẫn tự chặn khi cần.
    catch { return true }
    setPin(''); setError('')
    return new Promise<boolean>((resolve) => setAnswer((previous: ((ok: boolean) => void) | null) => { previous?.(false); return resolve }))
  }, [])
  const finish = (ok: boolean): void => { answer?.(ok); setAnswer(null); setPin('') }
  async function submit(): Promise<void> {
    if (busy || !PIN.test(pin)) return
    setBusy(true); setError('')
    try { await window.api.owner.unlock(pin); finish(true) }
    catch (e) { setError(reason(e)); setPin('') }
    finally { setBusy(false) }
  }
  return (
    <Ctx.Provider value={unlock}>
      {children}
      <Modal open={!!answer} busy={busy} title="Mã PIN chủ tiệm" onClose={() => finish(false)} footer={
        <>
          <button type="button" className="btn-ghost" onClick={() => finish(false)}>Hủy</button>
          <button type="submit" form="owner-pin" className="btn-primary" disabled={busy || !PIN.test(pin)}>Mở</button>
        </>
      }>
        <form id="owner-pin" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <PinInput label="Nhập mã PIN" value={pin} onValue={setPin} autoFocus />
          {error && <p role="alert" className="mt-2 text-base text-rose-300">{error}</p>}
        </form>
      </Modal>
    </Ctx.Provider>
  )
}

/** Thẻ trong Cài đặt: đặt, đổi hoặc bỏ mã. */
export function OwnerPinCard(): JSX.Element {
  const toast = useToast(), unlock = useOwner(), confirm = useConfirm()
  const [hasPin, setHasPin] = useState<boolean | null>(null)
  const [open, setOpen] = useState(false)
  const [first, setFirst] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const refresh = (): Promise<void> => window.api.owner.status().then((s) => setHasPin(s.hasPin), () => undefined)
  useEffect(() => { void refresh() }, [])
  async function save(pin: string | null): Promise<void> {
    setBusy(true)
    try { await window.api.owner.setPin(pin); setOpen(false); toast.success(pin ? 'Đã đặt mã PIN' : 'Đã bỏ mã PIN') }
    catch (error) { toast.error('Chưa đổi được mã PIN', reason(error)) }
    finally { setBusy(false); await refresh() }
  }
  const ready = PIN.test(first) && first === again
  return (
    <div data-owner-pin className="glass-card animate-fade-up p-5">
      <CardTitle icon={KeyRound}>Mã PIN chủ tiệm</CardTitle>
      <p className="text-base text-slate-200">{hasPin ? 'Đang bật.' : 'Chưa đặt.'} Hỏi mã khi xóa hóa đơn, xem báo cáo, xóa hoặc phục hồi dữ liệu.</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" className="btn-primary" disabled={busy || hasPin === null} onClick={async () => { if (await unlock()) { setFirst(''); setAgain(''); setOpen(true) } }}>{hasPin ? 'Đổi mã' : 'Đặt mã'}</button>
        {hasPin && <button type="button" className="btn-ghost" disabled={busy} onClick={async () => {
          if (await unlock() && await confirm({ title: 'Bỏ mã PIN?', text: 'Ai dùng máy cũng xóa được hóa đơn và xem báo cáo.', action: 'Bỏ mã', danger: true })) await save(null)
        }}>Bỏ mã</button>}
      </div>
      <Modal open={open} busy={busy} title={hasPin ? 'Đổi mã PIN' : 'Đặt mã PIN'} onClose={() => setOpen(false)} footer={
        <>
          <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Hủy</button>
          <button type="submit" form="owner-pin-new" className="btn-primary" disabled={busy || !ready}>Lưu mã</button>
        </>
      }>
        <form id="owner-pin-new" className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void save(first) }}>
          <PinInput label="Mã mới (4–6 số)" value={first} onValue={setFirst} autoFocus />
          <PinInput label="Nhập lại" value={again} onValue={setAgain} />
          {again.length >= first.length && first !== again && <p role="alert" className="text-base text-rose-300">Hai mã chưa giống nhau</p>}
        </form>
      </Modal>
    </div>
  )
}
