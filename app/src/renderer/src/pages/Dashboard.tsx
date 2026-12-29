import { useEffect, useRef, useState } from 'react'
import { Glasses, AlertTriangle, Wallet, TrendingUp, Calendar } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import StatCard from '../components/StatCard'
import { formatDate, formatNumber, formatVND, localISO } from '../lib/format'
import { useToday } from '../lib/useToday'
import LoadFailed from '../components/LoadFailed'
import { useToast } from '../components/Toast'

/** 28000000 → "28 tr", 1500000000 → "1,5 tỷ" cho trục biểu đồ. */
function shortMoney(value: number): string {
  const short = (n: number): string => n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })
  if (value >= 1e9) return `${short(value / 1e9)} tỷ`
  if (value >= 1e6) return `${short(value / 1e6)} tr`
  return value >= 1000 ? `${short(value / 1000)}k` : formatNumber(value)
}

export default function Dashboard(): JSX.Element {
  const toast = useToast()
  const loadRequest = useRef(0)
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)
  const today = useToday()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  // Hai việc cần xem mỗi ngày: kính chưa giao khách và hàng sắp hết.
  const [undelivered, setUndelivered] = useState<number | null>(null)
  const [lowStock, setLowStock] = useState<{ count: number; threshold: number } | null>(null)

  function loadTodo(): void {
    window.api.sales.undelivered().then((r) => setUndelivered(r.length)).catch(() => setUndelivered(null))
    Promise.all([window.api.products.list(), window.api.settings.all()])
      .then(([products, s]) => {
        const t = Number(s.lowStockThreshold)
        const threshold = Number.isFinite(t) ? t : 1
        // Cùng cách đếm với nút "Sắp hết hàng" ở trang Sản phẩm (gọng / kính mát).
        const count = products.filter((p) => (p.categoryGroup ?? '') !== 'Tròng' && p.stock <= threshold).length
        setLowStock({ count, threshold })
      })
      .catch(() => setLowStock(null))
  }
  useEffect(loadTodo, [today])

  async function load(f?: string, t?: string): Promise<void> {
    const request = ++loadRequest.current
    setLoading(true)
    try {
      const s = await window.api.dashboard.stats({ from: f || undefined, to: t || undefined })
      if (request !== loadRequest.current) return
      setStats(s)
      setFrom(s.from)
      setTo(s.to)
    } catch (error) {
      if (request !== loadRequest.current) return
      setStats(null)
      toast.error('Chưa tải được tổng quan', error instanceof Error ? error.message : String(error))
    } finally {
      if (request === loadRequest.current) setLoading(false)
    }
  }

  // Máy ở quầy thường để mở cả tuần: sang ngày mới thì tính lại 7 ngày gần nhất.
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [today])

  function quick(kind: 'today' | 'week' | 'month' | 'year'): void {
    const today = new Date()
    const iso = (d: Date): string => localISO(d)
    let f: Date
    if (kind === 'today') f = today
    else if (kind === 'week') {
      // tuần này: tính từ Thứ 2
      f = new Date(today)
      const dow = (today.getDay() + 6) % 7 // 0 = Thứ 2
      f.setDate(f.getDate() - dow)
    } else if (kind === 'month') f = new Date(today.getFullYear(), today.getMonth(), 1)
    else f = new Date(today.getFullYear(), 0, 1)
    const fs = iso(f)
    const ts = iso(today)
    setFrom(fs)
    setTo(ts)
    load(fs, ts)
  }

  const s = stats

  return (
    <div className="space-y-5">
      {/* Bộ chọn khoảng thời gian */}
      <div className="glass-card flex flex-wrap items-end gap-3 p-4">
        <Calendar aria-hidden="true" className="mb-3 h-6 w-6 text-brand-300" />
        <div>
          <label className="label" htmlFor="dash-from">Từ ngày</label>
          <input id="dash-from" type="date" className="input w-44" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="dash-to">Đến ngày</label>
          <input id="dash-to" type="date" className="input w-44" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <button className="btn-primary" onClick={() => load(from, to)}>
          Xem
        </button>
        <div className="ml-auto flex flex-wrap gap-2">
          {[
            ['Hôm nay', () => quick('today')],
            ['Tuần này', () => quick('week')],
            ['Tháng này', () => quick('month')],
            ['Năm nay', () => quick('year')]
          ].map(([l, fn]) => (
            <button
              key={l as string}
              onClick={fn as () => void}
              className="btn-ghost"
            >
              {l as string}
            </button>
          ))}
        </div>
      </div>

      {!s && !loading && <div className="glass-card"><LoadFailed onRetry={() => { loadTodo(); void load(from, to) }} /></div>}

      <div aria-busy={loading} className={`grid grid-cols-1 gap-4 transition-opacity sm:grid-cols-2 xl:grid-cols-4 ${loading && s ? 'opacity-60' : ''}`}>
        <StatCard
          label="Doanh thu"
          to="/reports"
          value={s ? formatVND(s.rangeRevenue) : '—'}
          hint={s ? `${formatNumber(s.rangeInvoices)} đơn · Hôm nay: ${formatVND(s.revenueToday)}` : ''}
          icon={TrendingUp}
          accent="from-emerald-500/30 to-emerald-600/5"
        />
        <StatCard
          label="Kính chưa giao"
          to="/customers?tab=undelivered"
          value={undelivered == null ? '—' : formatNumber(undelivered)}
          hint={undelivered == null ? '' : undelivered ? 'Đơn đang chờ lắp / chờ khách lấy' : 'Không có đơn nào đang chờ'}
          icon={Glasses}
          accent="from-amber-500/30 to-amber-600/5"
          delay={60}
        />
        <StatCard
          label="Sắp hết hàng"
          to="/products?low=1"
          value={lowStock == null ? '—' : formatNumber(lowStock.count)}
          hint={lowStock ? `Gọng / kính mát còn ≤ ${lowStock.threshold} cái` : ''}
          icon={AlertTriangle}
          accent="from-rose-500/30 to-rose-600/5"
          delay={120}
        />
        <StatCard
          label="Giá trị tồn kho"
          to="/products"
          value={s ? formatVND(s.stockValue) : '—'}
          hint={s ? `${formatNumber(s.stock)} sản phẩm trong kho` : ''}
          icon={Wallet}
          accent="from-brand-500/30 to-brand-600/5"
          delay={180}
        />
      </div>

      <div className="glass-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-2xl text-white">Doanh thu theo ngày</h2>
            <p className="text-sm text-slate-300">
              {s ? `${formatDate(s.from)} → ${formatDate(s.to)}` : loading ? 'Đang tải...' : 'Chưa tải được'}
            </p>
          </div>
        </div>
        {s && s.rangeInvoices === 0 ? (
          <div className="grid h-40 place-items-center rounded-xl border border-dashed border-white/15 text-base text-slate-300">
            Chưa có đơn bán nào trong khoảng ngày này. Thử bấm “Tháng này” hoặc “Năm nay”.
          </div>
        ) : (
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={s?.series ?? []} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <defs>
                <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1f86ff" stopOpacity={0.5} />
                  <stop offset="100%" stopColor="#1f86ff" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="label" stroke="#cbd5e1" fontSize={14} tickLine={false} axisLine={false} />
              <YAxis
                stroke="#cbd5e1"
                fontSize={14}

                tickLine={false}
                axisLine={false}
                width={70}
                tickFormatter={(v) => shortMoney(Number(v))}
              />
              <Tooltip
                contentStyle={{
                  background: 'rgba(11,16,32,0.95)',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 12,
                  color: '#fff'
                }}
                formatter={(v) => [formatVND(v as number), 'Doanh thu']}
              />
              <Area type="monotone" dataKey="total" stroke="#46a3ff" strokeWidth={2.5} fill="url(#rev)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        )}
      </div>
    </div>
  )
}
