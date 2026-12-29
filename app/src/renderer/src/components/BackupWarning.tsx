import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

const CHECK_MS = 10 * 60 * 1000

/** Sao lưu tự động chạy ngầm; hỏng mà không báo thì chủ cửa hàng tưởng ngày nào cũng có bản sao. */
export default function BackupWarning(): JSX.Element | null {
  const [reason, setReason] = useState<string | null>(null)
  const [trying, setTrying] = useState(false)
  // Lỗi mạng của máy khách đã có thông báo riêng, không tính là lỗi sao lưu.
  const check = useCallback((retry = false) => window.api.system.backupWarning(retry).then(setReason, () => undefined), [])
  useEffect(() => {
    // Bản sao đầu ngày bắt đầu lúc mở app và xong sau vài giây.
    const first = setTimeout(() => void check(), 8000), timer = setInterval(() => void check(), CHECK_MS)
    void check()
    return () => { clearTimeout(first); clearInterval(timer) }
  }, [check])

  if (!reason) return null
  return (
    <div role="alert" data-backup-warning className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300/40 bg-amber-500/10 px-4 py-3 text-base text-amber-100">
      <AlertTriangle aria-hidden="true" className="h-6 w-6 shrink-0" strokeWidth={1.8} />
      <p className="min-w-[14rem] flex-1">{!reason.includes('ngoài máy') && <b>Hôm nay chưa sao lưu được. </b>}{reason}</p>
      <button type="button" className="btn-ghost" disabled={trying} onClick={() => { setTrying(true); void check(true).finally(() => setTrying(false)) }}>
        <RefreshCw aria-hidden="true" className="h-5 w-5" strokeWidth={1.8} /> {trying ? 'Đang thử...' : 'Thử lại'}
      </button>
    </div>
  )
}
