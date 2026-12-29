import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { PackagePlus, Search } from 'lucide-react'
import Modal from './Modal'
import VariantPicker from './VariantPicker'
import { formatNumber } from '../lib/format'
import { commitLensPowerInput, type LensPowerSignMode } from '../lib/lensPowerInput'
import { useToast } from './Toast'
import { powerText } from '../../../shared/lensPower'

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

/** Cho phép gõ "-2", "-2.5", "1.75"... khớp cả khi số độ hiển thị có dấu +/- khác kiểu gõ. */
function matchesSearch(raw: string, kw: string): boolean {
  if (!kw) return true
  const n = parseFloat(kw.replace(',', '.'))
  if (!isNaN(n)) {
    const target = parseFloat(raw)
    if (!isNaN(target) && Math.abs(target - n) < 0.001) return true
  }
  return powerText(raw).toLowerCase().includes(kw.toLowerCase()) || raw.toLowerCase().includes(kw.toLowerCase())
}

interface Props {
  onClose: () => void
  onConfirm: (product: VariantPick, lens: LensDeg[], specs: BulkLineSpec[]) => void
}

export default function BulkTrongModal({ onClose, onConfirm }: Props): JSX.Element {
  const toast = useToast()
  const pending = useRef(false)
  const [confirming, setConfirming] = useState(false)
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

  async function pick(v: VariantPick): Promise<void> {
    if (pending.current) return
    pending.current = true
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
    } catch (error) {
      toast.error('Không tải được số độ', error instanceof Error ? error.message : '')
    } finally {
      pending.current = false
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

  /** Một dòng số độ: tên độ, số còn, ô số lượng. Gõ quá số còn thì báo ngay tại dòng. */
  function degreeRow(key: string, label: string, stock: number, value: string, onValue: (text: string) => void): JSX.Element {
    const over = Number(value) > stock
    return (
      <div key={key} className="flex items-center gap-3 rounded-lg bg-white/5 px-3 py-1.5">
        <span className="min-w-0 flex-1 text-base text-slate-100">{label}</span>
        <span className={`shrink-0 text-sm ${over ? 'font-semibold text-rose-300' : 'text-slate-300'}`}>{over ? `Chỉ còn ${formatNumber(stock)}` : `Còn ${formatNumber(stock)}`}</span>
        <input
          inputMode="numeric"
          className="input w-24 text-center"
          aria-label={`Số lượng ${label}`}
          aria-invalid={over || undefined}
          value={value}
          onChange={(e) => { if (/^\d{0,6}$/.test(e.target.value)) onValue(e.target.value) }}
        />
      </div>
    )
  }

  async function confirm(): Promise<void> {
    if (pending.current || !product) return
    pending.current = true
    setConfirming(true)
    try {
    const quantities = isMulti ? [...Object.values(qtyLeft), ...Object.values(qtyRight)] : Object.values(qtySingle)
    for (const value of quantities) {
      if (value.trim() && (!Number.isSafeInteger(Number(value)) || Number(value) < 0)) throw new Error('Số lượng bán phải là số nguyên không âm')
    }
    const specs: BulkLineSpec[] = []
    if (isMulti) {
      for (const c of leftCombosAll) {
        const q = Number(qtyLeft[`${c.sph}|${c.add}`]) || 0
        if (q > c.quantity) throw new Error(`Mắt trái ${c.sph}/${c.add}: số lượng vượt tồn ${c.quantity}`)
        if (q > 0) specs.push({ isMulti: true, quantity: q, sphL: c.sph, addL: c.add, sellL: true, sellR: false })
      }
      for (const c of rightCombosAll) {
        const q = Number(qtyRight[`${c.sph}|${c.add}`]) || 0
        if (q > c.quantity) throw new Error(`Mắt phải ${c.sph}/${c.add}: số lượng vượt tồn ${c.quantity}`)
        if (q > 0) specs.push({ isMulti: true, quantity: q, sphR: c.sph, addR: c.add, sellR: true, sellL: false })
      }
    } else {
      for (const c of singleCombos) {
        const q = Number(qtySingle[`${c.sph}|${c.cyl}`]) || 0
        if (q > c.quantity) throw new Error(`Số độ ${c.sph}/${c.cyl}: số lượng vượt tồn ${c.quantity}`)
        if (q > 0) specs.push({ isMulti: false, quantity: q, sph: c.sph, cyl: c.cyl })
      }
    }
    if (!specs.length) return
    await onConfirm(product, lens, specs)
    } catch (error) { toast.error('Chưa thêm được vào giỏ', error instanceof Error ? error.message : '') }
    finally { pending.current = false; setConfirming(false) }
  }

  return (
    <Modal
      open
      title="Bán nhiều số độ"
      onClose={() => { if (!pending.current) onClose() }}
      width="max-w-3xl"
      footer={
        product ? (
          <>
            <button disabled={loading || confirming} className="btn-ghost" onClick={() => setProduct(null)}>
              Chọn tròng khác
            </button>
            <button className="btn-primary" onClick={confirm} disabled={loading || confirming || totalEntered === 0}>
              <PackagePlus className="h-4 w-4" /> Thêm {totalEntered > 0 ? `${formatNumber(totalEntered)} vào giỏ` : 'vào giỏ'}
            </button>
          </>
        ) : undefined
      }
    >
      {!product ? (
        <div className="space-y-2">
          <p className="text-base text-slate-300">Chọn loại tròng cần bán.</p>
          <VariantPicker onPick={pick} kind="trong" placeholder="Tìm tròng theo tên..." />
          {loading && <p className="text-base text-slate-300">Đang tải số độ...</p>}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
            <div>
              <p className="font-medium text-white">{product.name}</p>
              {product.sku && <p className="text-sm text-slate-300">{product.sku}</p>}
            </div>
          </div>

          {/* Thanh mục tiêu + tìm kiếm */}
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/10 bg-white/5 p-3">
            <div className="flex items-center gap-2">
              <label htmlFor="bulk-target" className="whitespace-nowrap text-base text-slate-200">Tổng cần bán</label>
              <input
                id="bulk-target"
                inputMode="numeric"
                className="input w-24 text-center"
                placeholder="50"
                value={targetQty}
                onChange={(e) => { if (/^\d{0,6}$/.test(e.target.value)) setTargetQty(e.target.value) }}
              />
            </div>
            <div className="text-base text-slate-200">
              Đã nhập: <span className="font-semibold text-white">{formatNumber(totalEntered)}</span>
              {target > 0 && (
                <span className={`ml-1.5 font-semibold ${remaining === 0 ? 'text-emerald-300' : remaining > 0 ? 'text-amber-300' : 'text-rose-300'}`}>
                  ({remaining === 0 ? 'Đủ ✓' : remaining > 0 ? `Còn thiếu ${formatNumber(remaining)}` : `Dư ${formatNumber(-remaining)}`})
                </span>
              )}
            </div>
            <div className="ml-auto grid min-w-[260px] flex-1 grid-cols-2 gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className="input w-full pl-9"
                  placeholder={isMulti ? 'Độ trên' : 'Cận / Viễn'}
                  value={isMulti ? multiSphSearch : singleSphSearch}
                  onChange={(e) => (isMulti ? setMultiSphSearch(e.target.value) : setSingleSphSearch(e.target.value))}
                  {...(isMulti ? powerInputHandlers(multiSphSearch, setMultiSphSearch) : powerInputHandlers(singleSphSearch, setSingleSphSearch))}
                />
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  className="input w-full pl-9"
                  placeholder={isMulti ? 'Độ dưới' : 'Loạn'}
                  value={isMulti ? multiAddSearch : singleCylSearch}
                  onChange={(e) => (isMulti ? setMultiAddSearch(e.target.value) : setSingleCylSearch(e.target.value))}
                  {...(isMulti ? powerInputHandlers(multiAddSearch, setMultiAddSearch, 'positive') : powerInputHandlers(singleCylSearch, setSingleCylSearch, 'negative'))}
                />
              </div>
            </div>
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 whitespace-nowrap text-base text-slate-200">
              <input type="checkbox" className="h-6 w-6 accent-brand-500" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} />
              Ẩn độ hết hàng
            </label>
          </div>

          {isMulti ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-2 text-base font-semibold text-sky-300">Mắt trái ({leftCombos.length})</p>
                <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                  {leftCombos.map((c) => {
                    const key = `${c.sph}|${c.add}`
                    return degreeRow(key, `${powerText(c.sph)} / ${powerText(c.add)}`, c.quantity, qtyLeft[key] ?? '', (text) => setQtyLeft((s) => ({ ...s, [key]: text })))
                  })}
                  {leftCombos.length === 0 && <p className="text-base text-slate-300">Không có độ phù hợp</p>}
                </div>
              </div>
              <div>
                <p className="mb-2 text-base font-semibold text-emerald-300">Mắt phải ({rightCombos.length})</p>
                <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
                  {rightCombos.map((c) => {
                    const key = `${c.sph}|${c.add}`
                    return degreeRow(key, `${powerText(c.sph)} / ${powerText(c.add)}`, c.quantity, qtyRight[key] ?? '', (text) => setQtyRight((s) => ({ ...s, [key]: text })))
                  })}
                  {rightCombos.length === 0 && <p className="text-base text-slate-300">Không có độ phù hợp</p>}
                </div>
              </div>
              <p className="text-sm text-slate-300 sm:col-span-2">Giá tính theo cặp, một mắt tính nửa giá.</p>
            </div>
          ) : (
            <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
              {singleCombosFiltered.map((c) => {
                const key = `${c.sph}|${c.cyl}`
                const label = `${parseFloat(c.sph) > 0 ? 'Viễn' : 'Cận'} ${powerText(c.sph)}${parseFloat(c.cyl) !== 0 ? ` · Loạn ${powerText(c.cyl)}` : ''}`
                return degreeRow(key, label, c.quantity, qtySingle[key] ?? '', (text) => setQtySingle((s) => ({ ...s, [key]: text })))
              })}
              {singleCombosFiltered.length === 0 && <p className="py-6 text-center text-slate-300">Không có độ phù hợp</p>}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
