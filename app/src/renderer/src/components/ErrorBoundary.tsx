import { Component, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

interface Props {
  children: ReactNode
}

/** Một màn hình hỏng không được kéo cả ứng dụng thành trang trắng. */
export default class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: unknown): void {
    console.error('Màn hình gặp lỗi', error)
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="glass-card m-4 grid place-items-center gap-4 px-6 py-16 text-center">
        <AlertTriangle aria-hidden="true" className="h-12 w-12 text-amber-300" strokeWidth={1.6} />
        <h2 className="text-3xl text-white">Màn hình này gặp lỗi</h2>
        <p className="text-slate-200">Dữ liệu đã lưu vẫn còn nguyên.</p>
        <button type="button" className="btn-primary min-h-[56px] px-8" onClick={() => window.location.reload()}>
          <RefreshCw aria-hidden="true" className="h-5 w-5" /> Mở lại
        </button>
      </div>
    )
  }
}
