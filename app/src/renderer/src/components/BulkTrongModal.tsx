import { useMemo, useState, type KeyboardEvent } from 'react'
import { PackagePlus, Search } from 'lucide-react'
import Modal from './Modal'
import VariantPicker from './VariantPicker'
import { formatNumber } from '../lib/format'
import { commitLensPowerInput } from '../lib/lensPowerInput'

interface LensDeg {
  sph: string
  cyl: string
  add_power: string
  eye: string
  quantity: number
}

export interface BulkLineSpec {
  isMulti: boolean
  quantity: number
  sph?: string
  cyl?: string
  sphL?: string
  addL?: string
  sellL?: boolean
  sphR?: string
  addR?: string
  sellR?: boolean
}

function fmtPow(s: string): string {
  const n = parseFloat(s)
  if (isNaN(n)) return s
  if (n === 0) return '0'
  return (n > 0 ? '+' : '-') + Math.abs(n).toFixed(2)
}

/** Cho phép gõ "-2", "-2.5", "1.75"... khớp cả khi số độ hiển thị có dấu +/- khác kiểu gõ. */
function matchesSearch(raw: string, kw: string): boolean {
  if (!kw) return true
  const n = parseFloat(kw.replace(',', '.'))
  if (!isNaN(n)) {
    const target = parseFloat(raw)
    if (!isNaN(target) && Math.abs(target - n) < 0.001) return true
  }
  return fmtPow(raw).toLowerCase().includes(kw.toLowerCase()) || raw.toLowerCase().includes(kw.toLowerCase())
}

interface Props {
  onClose: () => void
  onConfirm: (product: VariantPick, lens: LensDeg[], specs: BulkLineSpec[]) => void
}

export default function BulkTrongModal({ onClose, onConfirm }: Props): JSX.Element {
  const [product, setProduct] = useState<VariantPick | null>(null)
  const [lens, setLens] = useState<LensDeg[]>([])
  const [isMulti, setIsMulti] = useState(false)
  const [loading, setLoading] = useState(false)
  const [qtySingle, setQtySingle] = useState<Record<string, string>>({})
  const [qtyLeft, setQtyLeft] = useState<Record<string, string>>({})
  const [qtyRight, setQtyRight] = useState<Record<string, string>>({})
  const [targetQty, setTargetQty] = useState('')
  const [singleSphSearch, setSingleSphSearch] = useState('')
  const [singleCylSearch, setSingleCylSearch] = useState('')
  const [multiSphSearch, setMultiSphSearch] = useState('')
  const [multiAddSearch, setMultiAddSearch] = useState('')
  const [hideEmpty, setHideEmpty] = useState(true)

  function powerInputHandlers(value: string, setValue: (value: string) => void): {
    onBlur: () => void
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  } {
    return {
      onBlur: () => commitLensPowerInput(value, setValue),
      onKeyDown: (event) => {
        if (event.key === 'Enter') commitLensPowerInput(value, setValue)
      }
    }
  }

  async function pick(v: VariantPick): Promise<void> {
    setLoading(true)
    try {
      const data: LensDeg[] = await window.api.lens.byProduct(v.productId)
      const multi = v.lensType === 'multi' || data.some((d) => d.add_power)
      setProduct(v)
      setLens(data)
      setIsMulti(multi)
      setQtySingle({})
      setQtyLeft({})
      setQtyRight({})
      setSingleSphSearch('')
      setSingleCylSearch('')
      setMultiSphSearch('')
      setMultiAddSearch('')
    } finally {
      setLoading(false)
    }
  }

  const singleCombos = useMemo(() => {
    if (isMulti) return []
    const map = new Map<string, { sph: string; cyl: string; quantity: number }>()
    for (const d of lens) {
      const key = `${d.sph}|${d.cyl}`
      if (!map.has(key)) map.set(key, { sph: d.sph, cyl: d.cyl, quantity: 0 })
      map.get(key)!.quantity += d.quantity
    }
    return [...map.values()].sort((a, b) => parseFloat(a.sph) - parseFloat(b.sph) || parseFloat(a.cyl) - parseFloat(b.cyl))
  }, [lens, isMulti])

  function eyeCombos(eye: 'L' | 'R'): { sph: string; add: string; quantity: number }[] {
    if (!isMulti) return []
    const map = new Map<string, { sph: string; add: string; quantity: number }>()
    for (const d of lens.filter((x) => x.eye === eye)) {
      const key = `${d.sph}|${d.add_power}`
      if (!map.has(key)) map.set(key, { sph: d.sph, add: d.add_power, quantity: 0 })
      map.get(key)!.quantity += d.quantity
    }
    return [...map.values()].sort((a, b) => parseFloat(a.sph) - parseFloat(b.sph) || parseFloat(a.add) - parseFloat(b.add))
  }

  const leftCombosAll = useMemo(() => eyeCombos('L'), [lens, isMulti])
  const rightCombosAll = useMemo(() => eyeCombos('R'), [lens, isMulti])

  // Áp dụng tìm kiếm + ẩn dòng hết hàng (trừ khi đã lỡ gõ số lượng vào dòng đó — vẫn hiện để không mất dữ liệu đã nhập)
  const singleCombosFiltered = useMemo(
    () =>
      singleCombos.filter((c) => {
        const key = `${c.sph}|${c.cyl}`
        if (Number(qtySingle[key]) > 0) return true
        if (hideEmpty && c.quantity <= 0) return false
        return matchesSearch(c.sph, singleSphSearch) && matchesSearch(c.cyl, singleCylSearch)
      }),
    [singleCombos, singleSphSearch, singleCylSearch, hideEmpty, qtySingle]
  )
  const leftCombos = useMemo(
    () =>
      leftCombosAll.filter((c) => {
        const key = `${c.sph}|${c.add}`
        if (Number(qtyLeft[key]) > 0) return true
        if (hideEmpty && c.quantity <= 0) return false
        return matchesSearch(c.sph, multiSphSearch) && matchesSearch(c.add, multiAddSearch)
      }),
    [leftCombosAll, multiSphSearch, multiAddSearch, hideEmpty, qtyLeft]
  )
  const rightCombos = useMemo(
    () =>
      rightCombosAll.filter((c) => {
        const key = `${c.sph}|${c.add}`
        if (Number(qtyRight[key]) > 0) return true
        if (hideEmpty && c.quantity <= 0) return false
        return matchesSearch(c.sph, multiSphSearch) && matchesSearch(c.add, multiAddSearch)
      }),
    [rightCombosAll, multiSphSearch, multiAddSearch, hideEmpty, qtyRight]
  )

  const totalEntered = useMemo(() => {
    if (isMulti) {
      const l = Object.values(qtyLeft).reduce((s, v) => s + (Number(v) || 0), 0)
      const r = Object.values(qtyRight).reduce((s, v) => s + (Number(v) || 0), 0)
      return l + r
    }
    return Object.values(qtySingle).reduce((s, v) => s + (Number(v) || 0), 0)
  }, [qtySingle, qtyLeft, qtyRight, isMulti])

  const target = Number(targetQty) || 0
  const remaining = target - totalEntered

  function confirm(): void {
    if (!product) return
    const specs: BulkLineSpec[] = []
    if (isMulti) {
      for (const c of leftCombosAll) {
        const q = Number(qtyLeft[`${c.sph}|${c.add}`]) || 0
        if (q > 0) specs.push({ isMulti: true, quantity: q, sphL: c.sph, addL: c.add, sellL: true, sellR: false })
      }
      for (const c of rightCombosAll) {
        const q = Number(qtyRight[`${c.sph}|${c.add}`]) || 0
        if (q > 0) specs.push({ isMulti: true, quantity: q, sphR: c.sph, addR: c.add, sellR: true, sellL: false })
      }
    } else {
      for (const c of singleCombos) {
        const q = Number(qtySingle[`${c.sph}|${c.cyl}`]) || 0
        if (q > 0) specs.push({ isMulti: false, quantity: q, sph: c.sph, cyl: c.cyl })
      }
    }
    if (!specs.length) return
    onConfirm(product, lens, specs)
  }

  return (
    <Modal
      open
      title="Bán số lượng lớn — nhiều số độ cùng lúc"
      onClose={onClose}
      width="max-w-3xl"
      footer={
        product ? (
          <>
            <button className="btn-ghost" onClick={() => setProduct(null)}>
              Chọn tròng khác
            </button>
            <button className="btn-primary" onClick={confirm} disabled={totalEntered === 0}>
              <PackagePlus className="h-4 w-4" /> Thêm {totalEntered > 0 ? `${formatNumber(totalEntered)} vào giỏ` : 'vào giỏ'}
            </button>
          </>
        ) : undefined
      }
    >
      {!product ? (
        <div className="space-y-2">
          <p className="text-sm text-slate-400">Tìm và chọn loại tròng cần bán số lượng lớn.</p>
          <VariantPicker onPick={pick} kind="trong" placeholder="Tìm tròng theo tên..." />
          {loading && <p className="text-sm text-slate-500">Đang tải số độ...</p>}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
            <div>
              <p className="font-medium text-white">{product.name}</p>
              <p className="text-xs text-slate-400">{product.sku || '—'}</p>
            </div>
          </div>

          {/* Thanh mục tiêu + tìm kiếm */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-white/5 p-2.5">
            <div className="flex items-center gap-1.5">
              <label className="text-xs text-slate-400 whitespace-nowrap">Tổng cần bán</label>
              <input
                type="number"
                min={0}
                className="input h-8 w-24 py-0.5 text-center"
                placeholder="VD: 50"
                value={targetQty}
                onChange={(e) => setTargetQty(e.target.value)}
              />
            </div>
            <div className="text-xs">
              Đã nhập: <span className="font-semibold text-white">{formatNumber(totalEntered)}</span>
              {target > 0 && (
                <span className={`ml-1.5 font-semibold ${remaining === 0 ? 'text-emerald-300' : remaining > 0 ? 'text-amber-300' : 'text-rose-300'}`}>
                  ({remaining === 0 ? 'Đủ ✓' : remaining > 0 ? `Còn thiếu ${formatNumber(remaining)}` : `Dư ${formatNumber(-remaining)}`})
                </span>
              )}
            </div>
            <div className="ml-auto grid min-w-[260px] flex-1 grid-cols-2 gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  className="input h-8 w-full py-0.5 pl-8 text-xs"
                  placeholder={isMulti ? 'Độ trên (SPH)' : 'Cận/Viễn (SPH)'}
                  value={isMulti ? multiSphSearch : singleSphSearch}
                  onChange={(e) => (isMulti ? setMultiSphSearch(e.target.value) : setSingleSphSearch(e.target.value))}
                  {...(isMulti ? powerInputHandlers(multiSphSearch, setMultiSphSearch) : powerInputHandlers(singleSphSearch, setSingleSphSearch))}
                />
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  className="input h-8 w-full py-0.5 pl-8 text-xs"
                  placeholder={isMulti ? 'Độ dưới (ADD)' : 'Loạn (CYL)'}
                  value={isMulti ? multiAddSearch : singleCylSearch}
                  onChange={(e) => (isMulti ? setMultiAddSearch(e.target.value) : setSingleCylSearch(e.target.value))}
                  {...(isMulti ? powerInputHandlers(multiAddSearch, setMultiAddSearch) : powerInputHandlers(singleCylSearch, setSingleCylSearch))}
                />
              </div>
            </div>
            <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-400">
              <input type="checkbox" className="h-3.5 w-3.5 accent-brand-500" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} />
              Ẩn độ hết hàng
            </label>
          </div>

          {isMulti ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-2 text-sm font-medium text-sky-300">Mắt trái ({leftCombos.length})</p>
                <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                  {leftCombos.map((c) => {
                    const key = `${c.sph}|${c.add}`
                    const q = Number(qtyLeft[key]) || 0
                    return (
                      <div key={key} className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1.5">
                        <span className="flex-1 text-xs text-slate-300">
                          {fmtPow(c.sph)} / {fmtPow(c.add)}
                        </span>
                        <span className={`text-xs ${q > c.quantity ? 'text-rose-300' : 'text-slate-500'}`}>Còn {c.quantity}</span>
                        <input
                          type="number"
                          min={0}
                          className="input h-8 w-20 py-0.5 text-center"
                          value={qtyLeft[key] ?? ''}
                          onChange={(e) => setQtyLeft((s) => ({ ...s, [key]: e.target.value }))}
                        />
                      </div>
                    )
                  })}
                  {leftCombos.length === 0 && <p className="text-xs text-slate-500">Không tìm thấy độ phù hợp</p>}
                </div>
              </div>
              <div>
                <p className="mb-2 text-sm font-medium text-emerald-300">Mắt phải ({rightCombos.length})</p>
                <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                  {rightCombos.map((c) => {
                    const key = `${c.sph}|${c.add}`
                    const q = Number(qtyRight[key]) || 0
                    return (
                      <div key={key} className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1.5">
                        <span className="flex-1 text-xs text-slate-300">
                          {fmtPow(c.sph)} / {fmtPow(c.add)}
                        </span>
                        <span className={`text-xs ${q > c.quantity ? 'text-rose-300' : 'text-slate-500'}`}>Còn {c.quantity}</span>
                        <input
                          type="number"
                          min={0}
                          className="input h-8 w-20 py-0.5 text-center"
                          value={qtyRight[key] ?? ''}
                          onChange={(e) => setQtyRight((s) => ({ ...s, [key]: e.target.value }))}
                        />
                      </div>
                    )
                  })}
                  {rightCombos.length === 0 && <p className="text-xs text-slate-500">Không tìm thấy độ phù hợp</p>}
                </div>
              </div>
              <p className="col-span-2 text-[11px] text-slate-500">
                Đa tròng: mỗi mắt tính riêng, đơn giá là giá theo cặp (1 cặp = 2 miếng) nên mỗi miếng tính nửa giá.
              </p>
            </div>
          ) : (
            <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
              {singleCombosFiltered.map((c) => {
                const key = `${c.sph}|${c.cyl}`
                const q = Number(qtySingle[key]) || 0
                return (
                  <div key={key} className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-1.5">
                    <span className="flex-1 text-sm text-slate-200">
                      {parseFloat(c.sph) > 0 ? 'Viễn' : 'Cận'} {fmtPow(c.sph)}
                      {parseFloat(c.cyl) !== 0 ? ` · Loạn ${fmtPow(c.cyl)}` : ''}
                    </span>
                    <span className={`text-xs ${q > c.quantity ? 'text-rose-300' : 'text-slate-500'}`}>Còn {c.quantity}</span>
                    <input
                      type="number"
                      min={0}
                      className="input h-9 w-24 text-center"
                      value={qtySingle[key] ?? ''}
                      onChange={(e) => setQtySingle((s) => ({ ...s, [key]: e.target.value }))}
                    />
                  </div>
                )
              })}
              {singleCombosFiltered.length === 0 && <p className="py-6 text-center text-sm text-slate-500">Không tìm thấy độ phù hợp</p>}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
