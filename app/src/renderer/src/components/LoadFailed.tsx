import { RefreshCw } from 'lucide-react'

/** Đọc dữ liệu bị lỗi thì nói rõ là chưa tải được; ghi "Chưa có sản phẩm" lúc này làm người bán tưởng mất dữ liệu. */
export default function LoadFailed({ onRetry }: { onRetry: () => void }): JSX.Element {
  return (
    <div data-load-failed className="flex flex-wrap items-center justify-center gap-4 px-4 py-6 text-base text-amber-100">
      <p role="alert">Chưa tải được dữ liệu.</p>
      <button type="button" className="btn-ghost" onClick={onRetry}>
        <RefreshCw aria-hidden="true" className="h-5 w-5" strokeWidth={1.8} /> Thử lại
      </button>
    </div>
  )
}
