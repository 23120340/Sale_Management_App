import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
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
  const { pathname } = useLocation()
  const nav = useRef<HTMLElement>(null)

  useEffect(() => { nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }) }, [pathname])

  useEffect(() => {
    let gone = false, timer: ReturnType<typeof setTimeout> | undefined
    // Máy khách có thể mở trước Máy chủ: chưa đọc được tên và logo thì thử lại sau.
    const load = (): void => {
      clearTimeout(timer)
      window.api.settings.all().then(setSettings).catch(() => { if (!gone) timer = setTimeout(load, 10000) })
    }
    load()
    window.addEventListener('shop-settings-saved', load)
    return () => { gone = true; clearTimeout(timer); window.removeEventListener('shop-settings-saved', load) }
  }, [])

  const customLogo = toFileUrl(settings.shopLogoPath)
  const logoSrc = customLogo && !logoFailed ? customLogo : defaultLogoUrl
  const shopName = settings.shopName?.trim() || 'Mắt Kính Thiên Quang'

  useEffect(() => {
    setLogoFailed(false)
  }, [customLogo])

  return (
    <aside className="flex min-h-0 w-[288px] shrink-0 flex-col gap-1.5 px-3 py-4">
      <div className="glass-card flex shrink-0 items-center gap-3 p-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-white shadow-glow">
          <img src={logoSrc} alt="" className="h-full w-full object-contain" onError={() => setLogoFailed(true)} />
        </div>
        <p title={shopName} className="line-clamp-2 min-w-0 break-words font-heading text-xl leading-6 tracking-wide text-white">{shopName}</p>
      </div>

      <nav ref={nav} className="glass-card flex min-h-0 flex-1 flex-col overflow-y-auto px-2 py-1">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            className={({ isActive }) =>
              [
                'group relative flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-base leading-tight transition',
                isActive
                  ? 'bg-brand-500/30 font-semibold text-white ring-1 ring-brand-400/40'
                  : 'text-slate-200 hover:bg-white/10 hover:text-white'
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
                <item.icon aria-hidden="true" className="h-5 w-5 shrink-0" strokeWidth={1.8} />
                <span className="font-medium">{item.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

    </aside>
  )
}
