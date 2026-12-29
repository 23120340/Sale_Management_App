import { useEffect, useState, type KeyboardEvent } from 'react'
import { Search, Building2 } from 'lucide-react'
import { formatVND, formatNumber } from '../lib/format'
import { commitLensPowerInput, type LensPowerSignMode } from '../lib/lensPowerInput'
import LoadFailed from './LoadFailed'

/** Độ đang lọc trong ô tìm, để dòng vừa thêm chọn sẵn đúng độ đó. */
export interface PickedDegree { sph?: string; cyl?: string }

interface Props {
  onPick: (v: VariantPick, degree?: PickedDegree) => void
  placeholder?: string
  kind?: 'gong' | 'trong'
}

export default function VariantPicker({ onPick, placeholder = 'Tìm theo tên / mã...', kind }: Props): JSX.Element {
  const [companies, setCompanies] = useState<CompanyRow[]>([])
  const [supplierId, setSupplierId] = useState<string>('')
  const [q, setQ] = useState('')
  const [sphHas, setSphHas] = useState('')
  const [cylHas, setCylHas] = useState('')
  const [results, setResults] = useState<VariantPick[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const isTrong = kind === 'trong'

  function powerInputHandlers(value: string, setValue: (value: string) => void, signMode: LensPowerSignMode = 'preserve'): {
    onBlur: () => void
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  } {
    return {
      onBlur: () => commitLensPowerInput(value, setValue, signMode),
      onKeyDown: (event) => {
        if (event.key === 'Enter') commitLensPowerInput(value, setValue, signMode)
      }
    }
  }

  useEffect(() => {
    if (!isTrong) window.api.variants.companies().then(setCompanies).catch(console.error)
  }, [isTrong, attempt])

  // Tròng: hiện sẵn danh sách (không cần chọn công ty). Gọng: cần chọn công ty hoặc gõ tìm.
  const active = isTrong || supplierId !== '' || q.trim() !== ''

  useEffect(() => {
    setFailed(false)
    if (!active) {
      setResults([])
      setLoading(false)
      return
    }
    // Gõ nhanh thì câu trả lời cũ có thể về sau câu mới; chỉ nhận kết quả của lần tìm đang hiện.
    let current = true
    setLoading(true)
    const t = setTimeout(async () => {
      try {
        const list = await window.api.variants.pickList({
          keyword: q,
          supplierId: isTrong ? null : supplierId ? Number(supplierId) : null,
          kind: kind ?? null,
          sphHas: isTrong && sphHas.trim() ? sphHas.trim() : null,
          cylHas: isTrong && cylHas.trim() ? cylHas.trim() : null
        })
        if (current) setResults(list)
      } catch {
        if (current) { setResults([]); setFailed(true) }
      } finally {
        if (current) setLoading(false)
      }
    }, 200)
    return () => { current = false; clearTimeout(t) }
  }, [q, supplierId, kind, active, isTrong, sphHas, cylHas, attempt])

  return (
    <div className="space-y-2">
      <div className={`grid grid-cols-1 gap-2 ${isTrong ? '' : 'sm:grid-cols-2'}`}>
        {!isTrong && (
          <div className="relative">
            <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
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
        )}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {isTrong && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-slate-300">Độ còn hàng:</span>
          <input className="input w-40" aria-label="Lọc độ cận" placeholder="Cận (vd -2.5)" value={sphHas} onChange={(e) => setSphHas(e.target.value)} {...powerInputHandlers(sphHas, setSphHas)} />
          <input className="input w-40" aria-label="Lọc độ loạn" placeholder="Loạn (vd -0.5)" value={cylHas} onChange={(e) => setCylHas(e.target.value)} {...powerInputHandlers(cylHas, setCylHas, 'negative')} />
          {(sphHas || cylHas) && (
            <button type="button" onClick={() => { setSphHas(''); setCylHas('') }} className="btn-ghost">
              Bỏ lọc
            </button>
          )}
        </div>
      )}

      <div className="max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-ink-900">
        {!active ? (
          <p className="px-4 py-6 text-center text-base text-slate-300">Gõ tên hoặc mã để tìm</p>
        ) : failed ? (
          <LoadFailed onRetry={() => setAttempt((n) => n + 1)} />
        ) : loading && results.length === 0 ? (
          <p className="px-4 py-6 text-center text-base text-slate-300">Đang tải...</p>
        ) : results.length === 0 ? (
          <p className="px-4 py-6 text-center text-base text-slate-300">Không tìm thấy sản phẩm</p>
        ) : (
          results.map((v) => (
            <button
              key={v.variantId}
              type="button"
              onClick={() => onPick(v, isTrong ? { sph: sphHas.trim() || undefined, cyl: cylHas.trim() || undefined } : undefined)}
              className="flex min-h-[56px] w-full items-center justify-between gap-3 border-b border-white/10 px-3 py-2.5 text-left text-base transition last:border-0 hover:bg-brand-500/20"
            >
              <span className="min-w-0">
                <span className="block truncate font-semibold text-white">{v.name}</span>
                <span className="block truncate text-xs text-slate-300">
                  {[v.sku, v.brandName, isTrong ? null : v.supplierName].filter(Boolean).join(' · ') || '—'}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-brand-200">{formatVND(v.salePrice)}</span>
                <span className={`block text-sm ${v.stock <= 0 ? 'text-rose-300' : 'text-slate-300'}`}>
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
