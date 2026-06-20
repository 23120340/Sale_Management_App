import { useEffect, useState } from 'react'
import { Search, Building2 } from 'lucide-react'
import { formatVND, formatNumber } from '../lib/format'

interface Props {
  onPick: (v: VariantPick) => void
  placeholder?: string
  group?: string | null
}

export default function VariantPicker({ onPick, placeholder = 'Tìm theo tên / mã...', group }: Props): JSX.Element {
  const [companies, setCompanies] = useState<CompanyRow[]>([])
  const [supplierId, setSupplierId] = useState<string>('')
  const [q, setQ] = useState('')
  const [results, setResults] = useState<VariantPick[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    window.api.variants.companies().then(setCompanies).catch(console.error)
  }, [])

  const active = supplierId !== '' || q.trim() !== '' || !!group

  useEffect(() => {
    if (!active) {
      setResults([])
      return
    }
    setLoading(true)
    const t = setTimeout(async () => {
      const list = await window.api.variants.pickList({
        keyword: q,
        supplierId: supplierId ? Number(supplierId) : null,
        group: group ?? null
      })
      setResults(list)
      setLoading(false)
    }, 200)
    return () => clearTimeout(t)
  }, [q, supplierId, group, active])

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="relative">
          <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <select className="input pl-9" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">— Tất cả công ty —</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.isOfficial ? '★ ' : ''}
                {c.name} ({formatNumber(c.stock)})
              </option>
            ))}
          </select>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input className="input pl-9" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-ink-900">
        {!active ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">Chọn công ty hoặc gõ tìm kiếm để hiện sản phẩm</p>
        ) : loading ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">Đang tải...</p>
        ) : results.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-slate-500">Không tìm thấy sản phẩm</p>
        ) : (
          results.map((v) => (
            <button
              key={v.variantId}
              onClick={() => onPick(v)}
              className="flex w-full items-center justify-between gap-3 border-b border-white/5 px-3 py-2.5 text-left text-sm transition last:border-0 hover:bg-brand-500/20"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium text-white">{v.name}</span>
                <span className="block truncate text-xs text-slate-400">
                  {[v.sku, v.brandName, v.supplierName].filter(Boolean).join(' · ') || '—'}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-brand-200">{formatVND(v.salePrice)}</span>
                <span className={`block text-xs ${v.stock <= 0 ? 'text-rose-300' : 'text-slate-400'}`}>
                  Tồn: {formatNumber(v.stock)}
                </span>
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}
