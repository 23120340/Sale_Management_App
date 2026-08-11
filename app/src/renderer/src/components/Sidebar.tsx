import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { NAV_ITEMS } from '../lib/nav'
import defaultLogoUrl from '../assets/app-logo.png'

function toFileUrl(path?: string): string | null {
  if (!path) return null
  if (path.startsWith('file://')) return path
  return encodeURI(`file:///${path.replace(/\\/g, '/')}`)
}

export default function Sidebar(): JSX.Element {
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [logoFailed, setLogoFailed] = useState(false)

  useEffect(() => {
    window.api.settings.all().then(setSettings).catch(console.error)
  }, [])

  const customLogo = toFileUrl(settings.shopLogoPath)
  const logoSrc = customLogo && !logoFailed ? customLogo : defaultLogoUrl
  const shopName = settings.shopName?.trim() || 'Mắt Kính Thiên Quang'

  useEffect(() => {
    setLogoFailed(false)
  }, [customLogo])

  return (
    <aside className="flex w-64 shrink-0 flex-col gap-2 p-4">
      <div className="glass-card mb-2 flex items-center gap-3 p-4">
        <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-white shadow-glow">
          <img src={logoSrc} className="h-full w-full object-contain" onError={() => setLogoFailed(true)} />
        </div>
        <div className="min-w-0 leading-tight" title={shopName}>
          <p className="truncate font-heading text-xl tracking-wide text-white">{shopName}</p>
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

      <div className="glass-card p-3 text-center text-[11px] text-slate-500">Phiên bản 2.0.0 · Bản nội bộ</div>
    </aside>
  )
}
