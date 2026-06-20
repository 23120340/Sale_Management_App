import { NavLink } from 'react-router-dom'
import { Glasses } from 'lucide-react'
import { NAV_ITEMS } from '../lib/nav'

export default function Sidebar(): JSX.Element {
  return (
    <aside className="flex w-64 shrink-0 flex-col gap-2 p-4">
      <div className="glass-card mb-2 flex items-center gap-3 p-4">
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 shadow-glow">
          <Glasses className="h-6 w-6 text-white" strokeWidth={1.8} />
        </div>
        <div className="leading-tight">
          <p className="font-heading text-2xl tracking-wider text-white">MẮT KÍNH</p>
          <p className="text-[11px] uppercase tracking-[0.2em] text-slate-400">Quản lý bán hàng</p>
        </div>
      </div>

      <nav className="glass-card flex flex-1 flex-col gap-1 p-3">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            className={({ isActive }) =>
              [
                'group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition',
                isActive
                  ? 'bg-gradient-to-r from-brand-500/25 to-transparent text-white'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              ].join(' ')
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={[
                    'absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-brand-400 transition-all',
                    isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'
                  ].join(' ')}
                />
                <item.icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
                <span className="font-medium">{item.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="glass-card p-3 text-center text-[11px] text-slate-500">
        Phiên bản 0.1.0 · Bản nội bộ
      </div>
    </aside>
  )
}
