import { useEffect, useState } from 'react'
import { TrendingUp, Receipt, Package, Trophy, PackageX, Building2, BarChart3 } from 'lucide-react'
import { formatVND, formatNumber, localISO } from '../lib/format'

const SOURCE_LABEL: Record<string, string> = {
  pos: 'Bán tại quầy',
  'xuat-gong': 'Xuất kho (gọng)',
  'xuat-trong': 'Xuất kho (tròng)',
  'danh-ba': 'Danh bạ khách',
  'dieu-chinh': 'Điều chỉnh tồn'
}

function StatCard({ label, value, icon: Icon, hint }: { label: string; value: string; icon: typeof TrendingUp; hint?: string }): JSX.Element {
  return (
    <div className="glass-card p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
          <p className="mt-2 text-2xl font-bold text-white">{value}</p>
          {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
        </div>
        <div className="grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br from-brand-500/30 to-brand-600/5">
          <Icon className="h-6 w-6 text-white" strokeWidth={1.7} />
        </div>
      </div>
    </div>
  )
}

export default function Reports(): JSX.Element {
  const [kind, setKind] = useState<'gong' | 'trong'>('gong')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [companyId, setCompanyId] = useState('')
  const [companies, setCompanies] = useState<CompanyRow[]>([])
  const [data, setData] = useState<ReportSummary | null>(null)
  const [loading, setLoading] = useState(true)

  async function load(): Promise<void> {
    setLoading(true)
    const d = await window.api.reports.summary({
      from: from || undefined,
      to: to || undefined,
      companyId: kind === 'trong' || !companyId ? null : Number(companyId),
      kind
    })
    setData(d)
    setLoading(false)
  }

  useEffect(() => {
    window.api.variants.companies().then(setCompanies).catch(console.error)
  }, [])

  // Tự tải lại khi đổi công ty / loại / khoảng ngày (gồm các nút lọc nhanh)
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, kind, from, to])

  const isTrong = kind === 'trong'

  function quick(days: number | 'month' | 'all'): void {
    const today = new Date()
    const iso = (d: Date): string => localISO(d)
    if (days === 'all') {
      setFrom('')
      setTo('')
    } else if (days === 'month') {
      setFrom(iso(new Date(today.getFullYear(), today.getMonth(), 1)))
      setTo(iso(today))
    } else {
      const f = new Date(today)
      f.setDate(f.getDate() - days + 1)
      setFrom(iso(f))
      setTo(iso(today))
    }
  }

  const maxCompanyRev = Math.max(1, ...(data?.byCompany ?? []).map((c) => c.revenue))
  const maxTrongSold = Math.max(1, ...(data?.bestSellers ?? []).map((p) => p.sold))
  // Khi chọn 1 công ty: hiển thị số liệu của riêng công ty đó
  const scoped = !isTrong && companyId ? data?.byCompany.find((c) => String(c.companyId) === companyId) : null
  const tRevenue = scoped ? scoped.revenue : data?.totals.revenue
  const tInvoices = scoped ? scoped.invoices : data?.totals.invoices
  const tQty = scoped ? scoped.qty : data?.totals.qty

  return (
    <div className="space-y-5">
      {/* Tab loại */}
      <div className="inline-flex gap-1 rounded-xl glass p-1">
        {(
          [
            ['gong', 'Gọng / Kính mát'],
            ['trong', 'Tròng']
          ] as ['gong' | 'trong', string][]
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setKind(k)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              kind === k ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Bộ lọc */}
      <div className="glass-card flex flex-wrap items-end gap-3 p-4">
        <div>
          <label className="label">Từ ngày</label>
          <input type="date" className="input w-44" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label">Đến ngày</label>
          <input type="date" className="input w-44" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        {!isTrong && (
          <div>
            <label className="label">Công ty</label>
            <select className="input w-56" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
              <option value="">— Tất cả —</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.isOfficial ? '★ ' : ''}
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <button className="btn-primary" onClick={load}>
          Xem báo cáo
        </button>
        <div className="ml-auto flex gap-1.5">
          {[
            ['Hôm nay', () => quick(1)],
            ['7 ngày', () => quick(7)],
            ['30 ngày', () => quick(30)],
            ['Tháng này', () => quick('month')],
            ['Tất cả', () => quick('all')]
          ].map(([label, fn]) => (
            <button
              key={label as string}
              onClick={fn as () => void}
              className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10"
            >
              {label as string}
            </button>
          ))}
        </div>
      </div>

      {/* Tổng quan */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label={scoped ? `Doanh thu — ${scoped.company}` : 'Tổng doanh thu'}
          value={formatVND(tRevenue)}
          icon={TrendingUp}
          hint={loading ? 'Đang tải...' : undefined}
        />
        <StatCard label="Số đơn" value={formatNumber(tInvoices)} icon={Receipt} />
        <StatCard label="Số lượng bán" value={formatNumber(tQty)} icon={Package} />
      </div>

      {/* Theo nguồn */}
      {data && data.bySource.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.bySource.map((s) => (
            <span key={s.source} className="chip">
              {SOURCE_LABEL[s.source] ?? s.source}: <span className="ml-1 text-white">{formatVND(s.revenue)}</span>
              <span className="ml-1 text-slate-500">({s.invoices})</span>
            </span>
          ))}
        </div>
      )}

      {/* Doanh thu theo công ty (không áp dụng cho tròng) */}
      {!isTrong && (
      <div className="glass-card p-5">
        <div className="mb-4 flex items-center gap-2 text-slate-200">
          <Building2 className="h-5 w-5 text-brand-300" />
          <h2 className="text-2xl text-white">Doanh thu theo công ty</h2>
        </div>
        <div className="space-y-2">
          {(data?.byCompany ?? []).slice(0, 15).map((c) => (
            <div key={c.companyId ?? c.company} className="flex items-center gap-3">
              <span className="w-44 shrink-0 truncate text-sm text-slate-200">
                {c.isOfficial ? '★ ' : ''}
                {c.company}
              </span>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-500 to-accent-500"
                  style={{ width: `${(c.revenue / maxCompanyRev) * 100}%` }}
                />
              </div>
              <span className="w-32 shrink-0 text-right text-sm text-white">{formatVND(c.revenue)}</span>
              <span className="w-16 shrink-0 text-right text-xs text-slate-400">{formatNumber(c.qty)} cái</span>
            </div>
          ))}
          {(!data || data.byCompany.length === 0) && <p className="py-6 text-center text-sm text-slate-500">Chưa có dữ liệu</p>}
        </div>
      </div>
      )}

      {/* Biểu đồ tròng bán chạy (chỉ cho tròng) */}
      {isTrong && (
        <div className="glass-card p-5">
          <div className="mb-4 flex items-center gap-2 text-slate-200">
            <BarChart3 className="h-5 w-5 text-brand-300" />
            <h2 className="text-2xl text-white">Tròng bán chạy</h2>
          </div>
          <div className="space-y-2.5">
            {(data?.bestSellers ?? []).slice(0, 15).map((p, i) => (
              <div key={p.id} className="flex items-center gap-3">
                <span className="w-5 shrink-0 text-center text-xs text-slate-500">{i + 1}</span>
                <span className="w-48 shrink-0 truncate text-sm text-slate-200" title={p.name}>
                  {p.name}
                </span>
                <div className="flex h-3 flex-1 items-center overflow-hidden rounded-full bg-white/5">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand-500 to-accent-500 transition-all"
                    style={{ width: `${(p.sold / maxTrongSold) * 100}%` }}
                  />
                </div>
                <span className="w-20 shrink-0 text-right text-sm text-accent-300">{formatNumber(p.sold)} cái</span>
                <span className="w-28 shrink-0 text-right text-sm text-slate-300">{formatVND(p.revenue)}</span>
              </div>
            ))}
            {(!data || data.bestSellers.length === 0) && (
              <p className="py-6 text-center text-sm text-slate-500">Chưa có giao dịch</p>
            )}
          </div>
        </div>
      )}

      {/* Bán chạy / Ế (chỉ cho gọng) */}
      {!isTrong && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="glass-card p-5">
            <div className="mb-3 flex items-center gap-2 text-slate-200">
              <Trophy className="h-5 w-5 text-amber-300" />
              <h3 className="text-xl text-white">Bán chạy nhất</h3>
            </div>
            <div className="space-y-1.5">
              {(data?.bestSellers ?? []).map((p, i) => (
                <div key={p.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
                  <span className="w-5 text-center text-xs text-slate-500">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-slate-200">
                    {p.name} <span className="text-xs text-slate-500">· {p.company || '—'}</span>
                  </span>
                  <span className="shrink-0 text-accent-300">{formatNumber(p.sold)} cái</span>
                  <span className="w-24 shrink-0 text-right text-slate-300">{formatVND(p.revenue)}</span>
                </div>
              ))}
              {(!data || data.bestSellers.length === 0) && <p className="py-6 text-center text-sm text-slate-500">Chưa có giao dịch</p>}
            </div>
          </div>

          <div className="glass-card p-5">
            <div className="mb-3 flex items-center gap-2 text-slate-200">
              <PackageX className="h-5 w-5 text-rose-300" />
              <h3 className="text-xl text-white">Còn tồn, chưa bán được</h3>
            </div>
            <div className="space-y-1.5">
              {(data?.worstSellers ?? []).map((p) => (
                <div key={p.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
                  <span className="min-w-0 flex-1 truncate text-slate-200">
                    {p.name} <span className="text-xs text-slate-500">· {p.company || '—'}</span>
                  </span>
                  <span className="shrink-0 text-rose-300">Tồn {formatNumber(p.stock)}</span>
                </div>
              ))}
              {(!data || data.worstSellers.length === 0) && <p className="py-6 text-center text-sm text-slate-500">Không có</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
