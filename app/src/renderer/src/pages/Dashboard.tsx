import { useEffect, useState } from 'react'
import { Boxes, Users, Wallet, TrendingUp, Receipt, Calendar } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import StatCard from '../components/StatCard'
import { formatNumber, formatVND } from '../lib/format'

export default function Dashboard(): JSX.Element {
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  async function load(f?: string, t?: string): Promise<void> {
    const s = await window.api.dashboard.stats({ from: f || undefined, to: t || undefined })
    setStats(s)
    if (!from) setFrom(s.from)
    if (!to) setTo(s.to)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function quick(kind: 'today' | 'week' | 'month' | 'year'): void {
    const today = new Date()
    const iso = (d: Date): string => d.toISOString().slice(0, 10)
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
        <Calendar className="mb-2 h-5 w-5 text-brand-300" />
        <div>
          <label className="label">Từ ngày</label>
          <input type="date" className="input w-44" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label">Đến ngày</label>
          <input type="date" className="input w-44" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <button className="btn-primary" onClick={() => load(from, to)}>
          Xem
        </button>
        <div className="ml-auto flex gap-1.5">
          {[
            ['Hôm nay', () => quick('today')],
            ['Tuần này', () => quick('week')],
            ['Tháng này', () => quick('month')],
            ['Năm nay', () => quick('year')]
          ].map(([l, fn]) => (
            <button
              key={l as string}
              onClick={fn as () => void}
              className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10"
            >
              {l as string}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Doanh thu (khoảng đã chọn)"
          value={formatVND(s?.rangeRevenue)}
          hint={`${formatNumber(s?.rangeInvoices)} đơn · Hôm nay: ${formatVND(s?.revenueToday)}`}
          icon={TrendingUp}
          accent="from-emerald-500/30 to-emerald-600/5"
        />
        <StatCard
          label="Giá trị tồn kho"
          value={formatVND(s?.stockValue)}
          hint={`${formatNumber(s?.stock)} sản phẩm trong kho`}
          icon={Wallet}
          accent="from-brand-500/30 to-brand-600/5"
          delay={60}
        />
        <StatCard
          label="Mặt hàng"
          value={formatNumber(s?.products)}
          hint={`${formatNumber(s?.suppliers)} nhà cung cấp`}
          icon={Boxes}
          accent="from-violet-500/30 to-violet-600/5"
          delay={120}
        />
        <StatCard
          label="Khách hàng"
          value={formatNumber(s?.customers)}
          hint="Tổng số khách đã lưu"
          icon={Users}
          accent="from-cyan-500/30 to-cyan-600/5"
          delay={180}
        />
      </div>

      <div className="glass-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-2xl text-white">Doanh thu theo ngày</h2>
            <p className="text-xs text-slate-400">
              {s?.from} → {s?.to}
            </p>
          </div>
          <span className="chip">
            <Receipt className="mr-1 h-3.5 w-3.5" /> {formatNumber(s?.rangeInvoices)} đơn
          </span>
        </div>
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
              <XAxis dataKey="label" stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
              <YAxis
                stroke="#94a3b8"
                fontSize={12}
                tickLine={false}
                axisLine={false}
                width={70}
                tickFormatter={(v) => formatNumber(v as number)}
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
              <Area type="monotone" dataKey="total" stroke="#46a3ff" strokeWidth={2} fill="url(#rev)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}
