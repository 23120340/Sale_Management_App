import { useLayoutEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import BackupWarning from './BackupWarning'
import ErrorBoundary from './ErrorBoundary'
import Sidebar from './Sidebar'
import Topbar from './Topbar'

export default function Layout(): JSX.Element {
  const { pathname } = useLocation()
  const page = useRef<HTMLDivElement>(null)
  // Khung cuộn dùng chung cho mọi trang: sang trang khác phải về đầu, không mở ra ở giữa trang.
  useLayoutEffect(() => { page.current?.scrollTo(0, 0) }, [pathname])
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden py-4 pr-4">
        <Topbar />
        <BackupWarning />
        <div ref={page} className="flex-1 overflow-y-auto pr-1">
          <div className="animate-fade-in pb-6">
            {/* Theo từng trang: trang này lỗi thì vẫn bấm được sang trang khác. */}
            <ErrorBoundary key={pathname}>
              <Outlet />
            </ErrorBoundary>
          </div>
        </div>
      </main>
    </div>
  )
}
