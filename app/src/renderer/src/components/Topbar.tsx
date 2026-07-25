import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { UserCircle2 } from 'lucide-react'
import { NAV_ITEMS } from '../lib/nav'

export default function Topbar(): JSX.Element {
  const { pathname } = useLocation()
  const current = NAV_ITEMS.find((n) => (n.path === '/' ? pathname === '/' : pathname.startsWith(n.path)))
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000 * 30)
    return () => clearInterval(t)
  }, [])

  return (
    <header className="glass-card mb-5 flex items-center justify-between gap-4 px-5 py-3.5">
      <div>
        <h1 className="text-3xl leading-none text-white">{current?.label ?? 'Tổng quan'}</h1>
        <p className="mt-1 text-xs text-slate-400">{current?.desc}</p>
      </div>

      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2.5 rounded-xl glass px-3 py-2">
          <UserCircle2 className="h-6 w-6 text-brand-300" strokeWidth={1.6} />
          <div className="leading-tight">
            <p className="text-sm font-semibold text-white">Quản trị</p>
            <p className="text-[11px] text-slate-400">
              {now.toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit' })}
            </p>
          </div>
        </div>
      </div>
    </header>
  )
}