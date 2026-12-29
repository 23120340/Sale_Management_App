import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FolderOpen, HardDriveUpload } from 'lucide-react'
import { useToast } from './Toast'
import { useConfirm } from './ConfirmDialog'
import { formatDateTime } from '../lib/format'

/** Bản sao trong máy mất cùng với máy; chỗ này chép thêm một bản ra USB hoặc thư mục đám mây. */
export default function OutsideBackup(): JSX.Element {
  const toast = useToast(), confirm = useConfirm()
  const [status, setStatus] = useState<OutsideStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const refresh = (): Promise<void> => window.api.system.outsideStatus().then(setStatus, () => undefined)
  useEffect(() => { void refresh() }, [])

  async function run(action: () => Promise<OutsideStatus | null>, done?: string): Promise<void> {
    if (pending.current) return
    pending.current = true; setBusy(true)
    try { if ((await action()) && done) toast.success(done) }
    catch (error) { toast.error('Chưa chép được ra ngoài máy', error instanceof Error ? error.message : '') }
    finally { await refresh(); pending.current = false; setBusy(false) }
  }
  async function stop(): Promise<void> {
    if (await confirm({ title: 'Ngừng chép ra ngoài máy?', text: 'Các bản đã chép vẫn được giữ.', action: 'Ngừng chép' })) await run(() => window.api.system.stopOutside())
  }
  const ok = !!status?.lastAt && !status.error
  const Icon = ok ? CheckCircle2 : AlertTriangle
  return (
    <div data-outside-backup className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <p className="text-base font-semibold text-white">Bản sao ngoài máy</p>
      {status && (
        <div className={`mt-1 flex items-start gap-2 text-base ${ok ? 'text-emerald-200' : 'text-amber-100'}`}>
          <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <p>{!status.dir ? 'Chưa có. Máy hỏng là mất hết dữ liệu.' : status.error ?? (status.lastAt ? `Đã chép ${formatDateTime(status.lastAt)}. Mỗi ngày app tự chép một bản.` : 'Đang chờ chép.')}</p>
            {status.dir && <p className="break-all text-sm text-slate-300">{status.dir}</p>}
            {status.sameDrive && <p className="text-sm text-amber-100">Thư mục này cùng ổ đĩa với dữ liệu. Nên chọn USB.</p>}
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-3">
        {status?.dir && (
          <button type="button" className="btn-primary" disabled={busy} onClick={() => run(() => window.api.system.copyOutsideNow(), 'Đã chép ra ngoài máy')}>
            <HardDriveUpload aria-hidden="true" className="h-5 w-5" /> {busy ? 'Đang chép...' : 'Chép ngay'}
          </button>
        )}
        <button type="button" className={status?.dir ? 'btn-ghost' : 'btn-primary'} disabled={busy || !status} onClick={() => run(() => window.api.system.chooseOutside(), 'Đã chép ra ngoài máy')}>
          <FolderOpen aria-hidden="true" className="h-5 w-5" /> {status?.dir ? 'Đổi chỗ' : 'Chọn USB'}
        </button>
        {status?.dir && <button type="button" className="btn-ghost" disabled={busy} onClick={stop}>Ngừng</button>}
      </div>
    </div>
  )
}
