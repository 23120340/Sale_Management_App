import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { CalendarDays } from 'lucide-react'
import { NAV_ITEMS } from '../lib/nav'
import DisplayPreferences from './DisplayPreferences'

export default function Topbar(): JSX.Element {
  const { pathname } = useLocation()
  const current = NAV_ITEMS.find((n) => (n.path === '/' ? pathname === '/' : pathname.startsWith(n.path)))
  const [now, setNow] = useState(new Date())

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000 * 30)
    return () => clearInterval(t)
  }, [])

  return (
    <header className="glass-card mb-5 flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
      <div className="grow">
        <h1 className="whitespace-nowrap text-4xl leading-none text-white">{current?.label ?? 'Tổng quan'}</h1>
        <p title={current?.desc} className="mt-1.5 w-0 min-w-full truncate text-sm text-slate-300">{current?.desc}</p>
      </div>

      <div className="flex items-center gap-3">
        <DisplayPreferences />
        <div className="flex min-h-[44px] items-center gap-2 rounded-xl glass px-3 py-2 text-base font-semibold text-white">
          <CalendarDays aria-hidden="true" className="h-5 w-5 text-brand-300" strokeWidth={1.8} />
          <span className="whitespace-nowrap">
            {/* Cửa sổ hẹp: bỏ phần thứ để thanh trên luôn nằm gọn một dòng. */}
            <span className="max-[1300px]:hidden">{now.toLocaleDateString('vi-VN', { weekday: 'long' })}, </span>
            {now.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}
          </span>
        </div>

      </div>
    </header>
  )
}
