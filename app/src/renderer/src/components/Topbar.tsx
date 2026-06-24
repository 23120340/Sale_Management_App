import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Search, Bell, UserCircle2, Package, User, Truck, AlertTriangle } from 'lucide-react'
import { NAV_ITEMS } from '../lib/nav'
import { formatVND } from '../lib/format'

interface SearchData {
  products: { id: number; name: string; sku: string | null; brandName: string | null; supplierName: string | null; stock: number }[]
  customers: { id: number; name: string; phone: string | null }[]
}
interface Notif {
  undelivered: number
  lowStock: number
  lowStockThreshold?: number
  recentSales: { code: string | null; finalTotal: number; date: string | null; customerName: string | null }[]
}

export default function Topbar(): JSX.Element {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const current = NAV_ITEMS.find((n) => (n.path === '/' ? pathname === '/' : pathname.startsWith(n.path)))
  const [now, setNow] = useState(new Date())

  const [q, setQ] = useState('')
  const [results, setResults] = useState<SearchData>({ products: [], customers: [] })
  const [searchOpen, setSearchOpen] = useState(false)
  const searchBox = useRef<HTMLDivElement>(null)

  const [notif, setNotif] = useState<Notif | null>(null)
  const [bellOpen, setBellOpen] = useState(false)
  const bellBox = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000 * 30)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    window.api.system.notifications().then(setNotif).catch(console.error)
  }, [pathname])

  useEffect(() => {
    if (!q.trim()) {
      setResults({ products: [], customers: [] })
      return
    }
    const t = setTimeout(async () => setResults(await window.api.system.search(q)), 200)
    return () => clearTimeout(t)
  }, [q])

  useEffect(() => {
    const onDoc = (e: MouseEvent): void => {
      if (searchBox.current && !searchBox.current.contains(e.target as Node)) setSearchOpen(false)
      if (bellBox.current && !bellBox.current.contains(e.target as Node)) setBellOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  function go(path: string): void {
    setSearchOpen(false)
    setBellOpen(false)
    setQ('')
    navigate(path)
  }

  const notifCount = (notif?.undelivered ?? 0) + (notif?.lowStock ?? 0)
  const hasResults = results.products.length > 0 || results.customers.length > 0

  return (
    <header className="glass-card mb-5 flex items-center justify-between gap-4 px-5 py-3.5">
      <div>
        <h1 className="text-3xl leading-none text-white">{current?.label ?? 'Tổng quan'}</h1>
        <p className="mt-1 text-xs text-slate-400">{current?.desc}</p>
      </div>

      <div className="flex items-center gap-3">
        {/* Tìm kiếm toàn cục */}
        <div className="relative hidden md:block" ref={searchBox}>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            className="input w-72 pl-9"
            placeholder="Tìm sản phẩm, khách hàng..."
            value={q}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setQ(e.target.value)
              setSearchOpen(true)
            }}
          />
          {searchOpen && q.trim() && (
            <div className="absolute right-0 z-50 mt-2 max-h-96 w-96 overflow-y-auto rounded-xl border border-white/15 bg-ink-800 p-2 shadow-2xl ring-1 ring-black/40">
              {!hasResults && <p className="px-3 py-4 text-center text-sm text-slate-500">Không tìm thấy</p>}
              {results.products.length > 0 && (
                <p className="px-2 pb-1 pt-2 text-xs uppercase tracking-wide text-slate-500">Sản phẩm</p>
              )}
              {results.products.map((p) => (
                <button
                  key={'p' + p.id}
                  onClick={() => go(`/products?q=${encodeURIComponent(p.sku || p.name)}`)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-brand-500/20"
                >
                  <Package className="h-4 w-4 shrink-0 text-brand-300" />
                  <span className="min-w-0 flex-1 truncate text-white">{p.name}</span>
                  <span className="shrink-0 text-xs text-slate-400">Tồn {p.stock}</span>
                </button>
              ))}
              {results.customers.length > 0 && (
                <p className="px-2 pb-1 pt-2 text-xs uppercase tracking-wide text-slate-500">Khách hàng</p>
              )}
              {results.customers.map((c) => (
                <button
                  key={'c' + c.id}
                  onClick={() => go(`/customers?q=${encodeURIComponent(c.phone || c.name)}`)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-brand-500/20"
                >
                  <User className="h-4 w-4 shrink-0 text-accent-400" />
                  <span className="min-w-0 flex-1 truncate text-white">{c.name}</span>
                  <span className="shrink-0 text-xs text-slate-400">{c.phone || '—'}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Chuông thông báo */}
        <div className="relative" ref={bellBox}>
          <button
            onClick={() => setBellOpen((v) => !v)}
            className="relative grid h-10 w-10 place-items-center rounded-xl glass text-slate-300 hover:text-white"
          >
            <Bell className="h-[18px] w-[18px]" strokeWidth={1.8} />
            {notifCount > 0 && (
              <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                {notifCount}
              </span>
            )}
          </button>
          {bellOpen && (
            <div className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-white/15 bg-ink-800 p-2 shadow-2xl ring-1 ring-black/40">
              <p className="px-2 py-2 text-xs uppercase tracking-wide text-slate-500">Thông báo</p>
              <button
                onClick={() => go('/customers')}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-white/5"
              >
                <Truck className="h-4 w-4 text-amber-300" />
                <span className="flex-1 text-slate-200">Đơn kính chưa giao</span>
                <span className="font-semibold text-white">{notif?.undelivered ?? 0}</span>
              </button>
              <button
                onClick={() => go('/products')}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-white/5"
              >
                <AlertTriangle className="h-4 w-4 text-rose-300" />
                <span className="flex-1 text-slate-200">Sản phẩm sắp hết (≤{notif?.lowStockThreshold ?? 1})</span>
                <span className="font-semibold text-white">{notif?.lowStock ?? 0}</span>
              </button>
              <p className="px-2 pb-1 pt-3 text-xs uppercase tracking-wide text-slate-500">Đơn mới nhất</p>
              {(notif?.recentSales ?? []).length === 0 && (
                <p className="px-3 py-2 text-xs text-slate-500">Chưa có đơn nào</p>
              )}
              {(notif?.recentSales ?? []).map((s, i) => (
                <div key={i} className="flex items-center justify-between px-3 py-1.5 text-sm">
                  <span className="truncate text-slate-300">
                    {s.code} · {s.customerName || 'Khách lẻ'}
                  </span>
                  <span className="shrink-0 text-brand-200">{formatVND(s.finalTotal)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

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
