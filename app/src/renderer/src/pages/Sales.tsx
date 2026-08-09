import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Trash2, CreditCard, UserPlus, Search, Glasses, Eye, Printer, ShoppingCart, ShoppingBag, Wallet, Layers } from 'lucide-react'
import VariantPicker from '../components/VariantPicker'
import MoneyInput from '../components/MoneyInput'
import Modal from '../components/Modal'
import CardTitle from '../components/CardTitle'
import Receipt from '../components/Receipt'
import BulkTrongModal, { type BulkLineSpec } from '../components/BulkTrongModal'
import { useToast } from '../components/Toast'
import { formatVND, formatNumber, localISO } from '../lib/format'
import { commitLensPowerInput } from '../lib/lensPowerInput'

type LineType = 'Gọng' | 'Tròng' | 'Kính mát' | 'Khác'
const LINE_TYPES: LineType[] = ['Gọng', 'Tròng', 'Kính mát', 'Khác']
const PAYMENTS = ['Tiền mặt', 'Chuyển khoản', 'Thẻ']

interface LensDeg {
  sph: string
  cyl: string
  add_power: string
  eye: string
  quantity: number
}
interface CartLine {
  lineId: string
  variantId: number
  name: string
  sku: string | null
  lineType: LineType
  quantity: number
  unitPrice: number
  stock: number
  isTrong?: boolean
  lens?: LensDeg[]
  // đơn tròng
  sph?: string
  cyl?: string
  // đa tròng / hai tròng (mỗi mắt là 1 miếng riêng; đơn giá là giá theo CẶP)
  isMulti?: boolean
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

function availFor(l: CartLine): number {
  if (!l.isTrong) return l.stock
  const lens = l.lens || []
  if (l.isMulti) {
    const lq = l.sellL ? (lens.find((d) => d.eye === 'L' && d.sph === l.sphL && d.add_power === l.addL)?.quantity ?? 0) : Infinity
    const rq = l.sellR ? (lens.find((d) => d.eye === 'R' && d.sph === l.sphR && d.add_power === l.addR)?.quantity ?? 0) : Infinity
    const m = Math.min(lq, rq)
    return Number.isFinite(m) ? m : 0
  }
  return lens.length ? (lens.find((d) => d.sph === l.sph && d.cyl === l.cyl)?.quantity ?? 0) : l.stock
}

function lineTotal(l: CartLine): number {
  if (l.isMulti) {
    const eyes = (l.sellL ? 1 : 0) + (l.sellR ? 1 : 0)
    return l.quantity * eyes * (l.unitPrice / 2)
  }
  return l.quantity * l.unitPrice
}

/** Khóa nhận diện "cùng độ" để gộp dòng đúng, tránh gộp nhầm giữa các độ khác nhau của cùng 1 sản phẩm. */
function lineDegreeKey(l: Pick<CartLine, 'isMulti' | 'sph' | 'cyl' | 'sphL' | 'addL' | 'sphR' | 'addR'>): string {
  if (l.isMulti) return `M|${l.sphL ?? ''}|${l.addL ?? ''}|${l.sphR ?? ''}|${l.addR ?? ''}`
  return `S|${l.sph ?? ''}|${l.cyl ?? ''}`
}

const RX_EMPTY = {
  sphOd: '', cylOd: '', axisOd: '', addOd: '',
  sphOs: '', cylOs: '', axisOs: '', addOs: '',
  pd: '', lensType: '', note: ''
}

function toRxForm(row: any): typeof RX_EMPTY {
  if (!row) return { ...RX_EMPTY }
  return {
    sphOd: row.sph_od ?? '', cylOd: row.cyl_od ?? '', axisOd: row.axis_od ?? '', addOd: row.add_od ?? '',
    sphOs: row.sph_os ?? '', cylOs: row.cyl_os ?? '', axisOs: row.axis_os ?? '', addOs: row.add_os ?? '',
    pd: row.pd ?? '', lensType: row.lens_type ?? '', note: ''
  }
}

function guessType(v: VariantPick): LineType {
  const c = (v.categoryName ?? '').toLowerCase()
  if (c.includes('tròng')) return 'Tròng'
  if (c.includes('mát')) return 'Kính mát'
  if (c.includes('gọng')) return 'Gọng'
  return 'Khác'
}

function TrongDegPicker({ line, onPatch }: { line: CartLine; onPatch: (p: Partial<CartLine>) => void }): JSX.Element {
  const lens = line.lens || []

  if (line.isMulti) {
    const renderEye = (eye: 'L' | 'R'): JSX.Element => {
      const curSph = eye === 'L' ? line.sphL : line.sphR
      const curAdd = eye === 'L' ? line.addL : line.addR
      const sell = eye === 'L' ? line.sellL : line.sellR
      const degs = lens.filter((d) => d.eye === eye)
      const sphOpts = [...new Set(degs.map((d) => d.sph))]
      const addOpts = degs.filter((d) => d.sph === curSph).map((d) => d.add_power)
      const left = degs.find((d) => d.sph === curSph && d.add_power === curAdd)?.quantity ?? 0
      const setSph = (ns: string): void => {
        const firstAdd = degs.filter((d) => d.sph === ns)[0]?.add_power
        onPatch(eye === 'L' ? { sphL: ns, addL: firstAdd } : { sphR: ns, addR: firstAdd })
      }
      const setAdd = (na: string): void => onPatch(eye === 'L' ? { addL: na } : { addR: na })
      const setSell = (b: boolean): void => onPatch(eye === 'L' ? { sellL: b } : { sellR: b })
      return (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex w-24 items-center gap-1.5 text-xs">
            <input type="checkbox" className="h-3.5 w-3.5 accent-brand-500" checked={!!sell} onChange={(e) => setSell(e.target.checked)} />
            <span className={eye === 'L' ? 'text-sky-300' : 'text-emerald-300'}>{eye === 'L' ? 'Mắt trái' : 'Mắt phải'}</span>
          </label>
          <select className="input h-8 w-24 py-0.5 text-xs" value={curSph ?? ''} disabled={!sell} onChange={(e) => setSph(e.target.value)}>
            {sphOpts.map((s) => (
              <option key={s} value={s}>
                Độ trên {fmtPow(s)}
              </option>
            ))}
          </select>
          <select className="input h-8 w-24 py-0.5 text-xs" value={curAdd ?? ''} disabled={!sell} onChange={(e) => setAdd(e.target.value)}>
            {addOpts.map((a) => (
              <option key={a} value={a}>
                Độ dưới {fmtPow(a)}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-400">Còn {left} miếng</span>
        </div>
      )
    }
    return (
      <div className="mt-2 space-y-1.5 border-t border-white/5 pt-2">
        {lens.length > 0 ? (
          <>
            {renderEye('L')}
            {renderEye('R')}
            <p className="text-[11px] text-slate-500">Đa tròng: mỗi mắt là 1 miếng riêng, đơn giá là giá theo cặp (1 cặp = 2 miếng).</p>
          </>
        ) : (
          <span className="text-xs text-amber-300">Chưa có tồn theo độ — sẽ trừ theo loại</span>
        )}
      </div>
    )
  }

  const sphOpts = [...new Set(lens.map((x) => x.sph))].sort((a, b) => parseFloat(a) - parseFloat(b))
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-white/5 pt-2">
      <span className="text-xs text-slate-400">Số độ:</span>
      {lens.length > 0 ? (
        <>
          <select
            className="input h-9 w-40 py-1"
            value={line.sph ?? ''}
            onChange={(e) => {
              const ns = e.target.value
              const firstCyl = lens.filter((x) => x.sph === ns)[0]?.cyl
              onPatch({ sph: ns, cyl: firstCyl })
            }}
          >
            {sphOpts.map((s) => (
              <option key={s} value={s}>
                {parseFloat(s) > 0 ? 'Viễn' : 'Cận'} {fmtPow(s)}
              </option>
            ))}
          </select>
          <select className="input h-9 w-36 py-1" value={line.cyl ?? ''} onChange={(e) => onPatch({ cyl: e.target.value })}>
            {lens
              .filter((x) => x.sph === line.sph)
              .sort((a, b) => parseFloat(a.cyl) - parseFloat(b.cyl))
              .map((x) => (
                <option key={x.cyl} value={x.cyl}>
                  {parseFloat(x.cyl) !== 0 ? `Loạn ${fmtPow(x.cyl)}` : 'Không loạn'}
                </option>
              ))}
          </select>
          <span className="text-xs text-slate-400">Còn {lens.find((x) => x.sph === line.sph && x.cyl === line.cyl)?.quantity ?? 0}</span>
        </>
      ) : (
        <span className="text-xs text-amber-300">Chưa có tồn theo độ — sẽ trừ theo loại</span>
      )}
    </div>
  )
}

export default function Sales(): JSX.Element {
  const toast = useToast()
  const [cart, setCart] = useState<CartLine[]>([])
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({})
  const [discount, setDiscount] = useState(0)
  const [payment, setPayment] = useState(PAYMENTS[0])
  const [pickKind, setPickKind] = useState<'gong' | 'trong'>('gong')
  const [delivered, setDelivered] = useState(true)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)

  const [custName, setCustName] = useState('')
  const [custPhone, setCustPhone] = useState('')
  const [custId, setCustId] = useState<number | null>(null)
  const [custResults, setCustResults] = useState<CustomerRow[]>([])
  const [custOpen, setCustOpen] = useState(false)
  const custBox = useRef<HTMLDivElement>(null)

  const [showRx, setShowRx] = useState(false)
  const [rx, setRx] = useState({ ...RX_EMPTY })

  function commitRxPower(key: keyof typeof rx): void {
    setRx((cur) => {
      const next = { ...cur }
      commitLensPowerInput(String(next[key] ?? ''), (value) => {
        next[key] = value
      })
      return next
    })
  }

  function rxPowerHandlers(key: keyof typeof rx): {
    onBlur?: () => void
    onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  } {
    if (!['sphOd', 'cylOd', 'addOd', 'sphOs', 'cylOs', 'addOs'].includes(key)) return {}
    return {
      onBlur: () => commitRxPower(key),
      onKeyDown: (event) => {
        if (event.key === 'Enter') commitRxPower(key)
      }
    }
  }

  const [receipt, setReceipt] = useState<{ invoice: any; items: any[]; prescription: any } | null>(null)

  useEffect(() => {
    const t = setTimeout(async () => {
      if (custName.trim() && custId === null) setCustResults(await window.api.customers.list(custName))
      else setCustResults([])
    }, 200)
    return () => clearTimeout(t)
  }, [custName, custId])

  useEffect(() => {
    const onDoc = (e: MouseEvent): void => {
      if (custBox.current && !custBox.current.contains(e.target as Node)) setCustOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  useEffect(() => {
    if (!custId) return
    ;(async () => {
      const latest = await window.api.prescriptions.latest(custId)
      if (latest) {
        setRx(toRxForm(latest))
        setShowRx(true)
        toast.notify(`Đã lấy độ gần nhất (${latest.date ?? ''})`, { type: 'info' })
      }
    })()
  }, [custId])

  async function addToCart(v: VariantPick): Promise<void> {
    let lens: LensDeg[] | undefined
    let sph: string | undefined
    let cyl: string | undefined
    const isTrong = v.categoryGroup === 'Tròng'
    const isMulti = isTrong && (v.lensType === 'multi' || false)
    let sphL: string | undefined
    let addL: string | undefined
    let sphR: string | undefined
    let addR: string | undefined
    if (isTrong) {
      lens = await window.api.lens.byProduct(v.productId)
      if (isMulti || lens.some((d) => d.add_power)) {
        const firstL = lens.find((d) => d.eye === 'L')
        const firstR = lens.find((d) => d.eye === 'R')
        sphL = firstL?.sph
        addL = firstL?.add_power
        sphR = firstR?.sph
        addR = firstR?.add_power
      } else if (lens.length) {
        sph = lens[0].sph
        cyl = lens[0].cyl
      }
    }
    const resolvedIsMulti = isMulti || (lens?.some((d) => d.add_power) ?? false)
    setCart((prev) => {
      const key = lineDegreeKey({ isMulti: resolvedIsMulti, sph, cyl, sphL, addL, sphR, addR })
      const f = prev.find((l) => l.variantId === v.variantId && lineDegreeKey(l) === key)
      if (f) return prev.map((l) => (l.lineId === f.lineId ? { ...l, quantity: l.quantity + 1 } : l))
      return [
        ...prev,
        {
          lineId: crypto.randomUUID(),
          variantId: v.variantId,
          name: v.name,
          sku: v.sku,
          lineType: guessType(v),
          quantity: 1,
          unitPrice: v.salePrice || 0,
          stock: v.stock,
          isTrong,
          lens,
          sph,
          cyl,
          isMulti: resolvedIsMulti,
          sphL,
          addL,
          sellL: true,
          sphR,
          addR,
          sellR: true
        }
      ]
    })
  }

  /** Gộp nhiều dòng (từ modal bán số lượng lớn) vào giỏ — cộng dồn nếu trùng đúng cùng độ, thêm dòng mới nếu là độ khác. */
  function addBulkLines(product: VariantPick, lens: LensDeg[], specs: BulkLineSpec[]): void {
    setCart((prev) => {
      const next = [...prev]
      for (const spec of specs) {
        const key = lineDegreeKey(spec)
        const idx = next.findIndex((l) => l.variantId === product.variantId && lineDegreeKey(l) === key)
        if (idx >= 0) {
          next[idx] = { ...next[idx], quantity: next[idx].quantity + spec.quantity }
        } else {
          next.push({
            lineId: crypto.randomUUID(),
            variantId: product.variantId,
            name: product.name,
            sku: product.sku,
            lineType: 'Tròng',
            quantity: spec.quantity,
            unitPrice: product.salePrice || 0,
            stock: product.stock,
            isTrong: true,
            lens,
            sph: spec.sph,
            cyl: spec.cyl,
            isMulti: spec.isMulti,
            sphL: spec.sphL,
            addL: spec.addL,
            sellL: spec.sellL,
            sphR: spec.sphR,
            addR: spec.addR,
            sellR: spec.sellR
          })
        }
      }
      return next
    })
    setBulkOpen(false)
    toast.success('Đã thêm vào giỏ', `${product.name} · ${specs.reduce((s, x) => s + x.quantity, 0)} sản phẩm theo nhiều độ`)
  }

  function patch(lineId: string, p: Partial<CartLine>): void {
    setCart((prev) => prev.map((l) => (l.lineId === lineId ? { ...l, ...p } : l)))
  }

  function removeCartLine(lineId: string): void {
    setCart((prev) => prev.filter((x) => x.lineId !== lineId))
    setQuantityDrafts((prev) => {
      if (!(lineId in prev)) return prev
      const next = { ...prev }
      delete next[lineId]
      return next
    })
  }

  function setLineQuantity(line: CartLine, quantity: number): void {
    const parsed = Math.floor(Number(quantity))
    const q = Number.isFinite(parsed) && parsed > 0 ? parsed : 1
    const avail = availFor(line)
    if (line.variantId && q > avail)
      toast.error('Vượt tồn theo độ', `Độ đang chọn chỉ còn ${formatNumber(avail)} ${line.isMulti ? 'cặp' : 'cái'}`)
    patch(line.lineId, { quantity: q })
  }

  function commitQuantity(line: CartLine, raw?: string): void {
    const text = raw ?? quantityDrafts[line.lineId] ?? String(line.quantity)
    const parsed = Math.floor(Number(text))
    setLineQuantity(line, Number.isFinite(parsed) && parsed > 0 ? parsed : 1)
    setQuantityDrafts((prev) => {
      if (!(line.lineId in prev)) return prev
      const next = { ...prev }
      delete next[line.lineId]
      return next
    })
  }

  const subtotal = cart.reduce((s, l) => s + lineTotal(l), 0)
  const finalTotal = Math.max(0, subtotal - discount)

  function resetAll(): void {
    setCart([])
    setQuantityDrafts({})
    setDiscount(0)
    setNote('')
    setCustName('')
    setCustPhone('')
    setCustId(null)
    setRx({ ...RX_EMPTY })
    setShowRx(false)
    setDelivered(true)
  }

  async function checkout(): Promise<void> {
    if (cart.length === 0) return
    const wasDelivered = delivered
    setSaving(true)
    try {
      const res = await window.api.sales.create({
        customerId: custId,
        customerName: custName,
        customerPhone: custPhone,
        date: localISO(),
        discount,
        paid: finalTotal,
        paymentMethod: payment,
        delivered,
        note,
        prescription: showRx ? rx : null,
        items: cart.flatMap((l) => {
          if (l.isMulti) {
            const half = l.unitPrice / 2
            const out: Record<string, unknown>[] = []
            if (l.sellL)
              out.push({
                variantId: l.variantId,
                lineType: 'Tròng',
                quantity: l.quantity,
                unitPrice: half,
                sph: l.sphL ?? null,
                addPower: l.addL ?? null,
                eye: 'L'
              })
            if (l.sellR)
              out.push({
                variantId: l.variantId,
                lineType: 'Tròng',
                quantity: l.quantity,
                unitPrice: half,
                sph: l.sphR ?? null,
                addPower: l.addR ?? null,
                eye: 'R'
              })
            return out
          }
          return [
            {
              variantId: l.variantId,
              lineType: l.lineType,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              sph: l.sph ?? null,
              cyl: l.cyl ?? null
            }
          ]
        })
      })
      if ('error' in res) {
        toast.error('Tạo hóa đơn thất bại', res.error)
        return
      }
      const full = await window.api.sales.get(res.id)
      setReceipt(full as { invoice: any; items: any[]; prescription: any })
      resetAll()
      toast.success(`Đã tạo hóa đơn ${res.code}`, `${formatVND(res.finalTotal)}${wasDelivered ? '' : ' · Chưa giao kính'}`)
    } catch (err) {
      toast.error('Lỗi khi thanh toán', String(err instanceof Error ? err.message : err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
      <div className="space-y-4 xl:col-span-3">
        <div className="glass-card space-y-3 p-4">
          <CardTitle icon={ShoppingCart}>Chọn sản phẩm</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex gap-1 rounded-lg bg-white/5 p-1">
              {(
                [
                  ['gong', 'Gọng / Kính mát'],
                  ['trong', 'Tròng']
                ] as ['gong' | 'trong', string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setPickKind(k)}
                  className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
                    pickKind === k ? 'bg-brand-500/30 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {pickKind === 'trong' && (
              <button
                onClick={() => setBulkOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-accent-400/30 bg-accent-500/10 px-3 py-1.5 text-xs font-medium text-accent-300 hover:bg-accent-500/20"
              >
                <Layers className="h-3.5 w-3.5" /> Bán số lượng lớn (nhiều độ)
              </button>
            )}
          </div>
          <VariantPicker
            onPick={addToCart}
            kind={pickKind}
            placeholder={pickKind === 'trong' ? 'Tìm tròng theo tên...' : 'Tìm gọng / kính mát...'}
          />
          {pickKind === 'trong' && (
            <p className="text-xs text-slate-500">
              Thêm nhanh 1 độ: tìm rồi chọn <b>số độ</b> ngay trên dòng trong giỏ. Cần bán nhiều độ khác nhau cùng lúc (đại lý, số
              lượng lớn): dùng nút <b>“Bán số lượng lớn”</b> ở trên.
            </p>
          )}
        </div>

        <div className="glass-card min-h-[320px] p-4">
          <CardTitle icon={ShoppingBag} right={cart.length > 0 ? <span className="chip">{cart.length} mặt hàng</span> : undefined}>
            Giỏ hàng
          </CardTitle>
          {cart.length === 0 ? (
            <div className="grid h-64 place-items-center text-center text-slate-500">
              <div>
                <Glasses className="mx-auto mb-3 h-10 w-10 opacity-40" />
                Chọn sản phẩm để bắt đầu đơn hàng
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {cart.map((l) => (
                <div key={l.lineId} className="rounded-xl glass p-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{l.name}</p>
                      <p className="truncate text-xs text-slate-400">
                        {l.sku || '—'} · Tồn: {formatNumber(l.stock)}
                      </p>
                    </div>
                    <button
                      onClick={() => removeCartLine(l.lineId)}
                      className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select
                      className="input h-9 w-28 py-1"
                      value={l.lineType}
                      onChange={(e) => patch(l.lineId, { lineType: e.target.value as LineType })}
                    >
                      {LINE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input
                      className="input h-9 w-16 py-1 text-center"
                      type="text"
                      inputMode="numeric"
                      value={quantityDrafts[l.lineId] ?? String(l.quantity)}
                      onChange={(e) => {
                        const raw = e.target.value
                        if (!/^\d*$/.test(raw)) return
                        setQuantityDrafts((prev) => ({ ...prev, [l.lineId]: raw }))
                        if (raw === '') return
                        const parsed = Math.floor(Number(raw))
                        setLineQuantity(l, Number.isFinite(parsed) && parsed > 0 ? parsed : 1)
                      }}
                      onBlur={() => commitQuantity(l)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitQuantity(l)
                      }}
                    />
                    <span className="text-slate-500">×</span>
                    <MoneyInput
                      className="input h-9 w-32 py-1 text-right"
                      value={l.unitPrice}
                      onValue={(n) => patch(l.lineId, { unitPrice: n })}
                    />
                    <span className="ml-auto text-sm font-semibold text-brand-200">{formatVND(lineTotal(l))}</span>
                  </div>
                  {l.isTrong && <TrongDegPicker line={l} onPatch={(p) => patch(l.lineId, p)} />}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-4 xl:col-span-2">
        <div className="glass-card p-4">
          <CardTitle icon={UserPlus}>Khách hàng</CardTitle>
          <div className="relative" ref={custBox}>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              className="input pl-9"
              placeholder="Tên khách (gõ để tìm)..."
              value={custName}
              onFocus={() => setCustOpen(true)}
              onChange={(e) => {
                setCustName(e.target.value)
                setCustId(null)
                setCustOpen(true)
              }}
            />
            {custOpen && custResults.length > 0 && (
              <div className="absolute z-50 mt-2 max-h-56 w-full overflow-y-auto rounded-xl border border-white/15 bg-ink-800 p-1.5 shadow-2xl ring-1 ring-black/40">
                {custResults.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setCustId(c.id)
                      setCustName(c.name)
                      setCustPhone(c.phone ?? '')
                      setCustOpen(false)
                    }}
                    className="flex w-full items-center justify-between rounded-lg border-b border-white/5 px-3 py-2.5 text-left text-sm last:border-0 hover:bg-brand-500/20"
                  >
                    <span className="text-white">{c.name}</span>
                    <span className="text-xs text-slate-400">{c.phone || '—'}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <input
            className="input mt-2"
            placeholder="Số điện thoại"
            value={custPhone}
            onChange={(e) => setCustPhone(e.target.value)}
          />
          {custId && <p className="mt-1.5 text-xs text-accent-400">✓ Khách đã có trong hệ thống</p>}
        </div>

        <div className="glass-card p-4">
          <button
            onClick={() => setShowRx((s) => !s)}
            className="flex w-full items-center justify-between text-slate-200"
          >
            <span className="flex items-center gap-2">
              <Eye className="h-5 w-5 text-brand-300" />
              <span className="font-heading text-2xl tracking-wide text-white">Đơn kính (số độ)</span>
            </span>
            <span className="chip">{showRx ? 'Ẩn' : 'Thêm'}</span>
          </button>
          {showRx && (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-5 items-center gap-2 text-xs text-slate-400">
                <span></span>
                <span className="text-center">Cầu (SPH)</span>
                <span className="text-center">Loạn (CYL)</span>
                <span className="text-center">Trục (AX)</span>
                <span className="text-center">ADD</span>
              </div>
              {(['od', 'os'] as const).map((eye) => (
                <div key={eye} className="grid grid-cols-5 items-center gap-2">
                  <span className="text-sm font-medium text-slate-300">{eye === 'od' ? 'Mắt P' : 'Mắt T'}</span>
                  {(['sph', 'cyl', 'axis', 'add'] as const).map((f) => {
                    const key = (f + (eye === 'od' ? 'Od' : 'Os')) as keyof typeof rx
                    return (
                      <input
                        key={f}
                        className="input h-9 px-2 py-1 text-center"
                        value={rx[key]}
                        onChange={(e) => setRx({ ...rx, [key]: e.target.value })}
                        {...rxPowerHandlers(key)}
                      />
                    )
                  })}
                </div>
              ))}
              <div className="grid grid-cols-2 gap-2">
                <input className="input" placeholder="PD (khoảng đồng tử)" value={rx.pd} onChange={(e) => setRx({ ...rx, pd: e.target.value })} />
                <input className="input" placeholder="Loại tròng" value={rx.lensType} onChange={(e) => setRx({ ...rx, lensType: e.target.value })} />
              </div>
              <input className="input" placeholder="Ghi chú đơn kính" value={rx.note} onChange={(e) => setRx({ ...rx, note: e.target.value })} />
            </div>
          )}
        </div>

        <div className="glass-card p-4">
          <CardTitle icon={Wallet}>Thanh toán</CardTitle>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between text-slate-300">
              <span>Tạm tính</span>
              <span>{formatVND(subtotal)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Giảm giá</span>
              <MoneyInput
                className="input h-9 w-36 py-1 text-right"
                value={discount}
                onValue={(n) => setDiscount(n)}
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Thanh toán</span>
              <select className="input h-9 w-36 py-1" value={payment} onChange={(e) => setPayment(e.target.value)}>
                {PAYMENTS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-3">
              <span className="text-slate-300">Tổng cộng</span>
              <span className="text-2xl font-bold text-white">{formatVND(finalTotal)}</span>
            </div>
          </div>
          <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-slate-300">
            <input
              type="checkbox"
              className="h-4 w-4 accent-brand-500"
              checked={delivered}
              onChange={(e) => setDelivered(e.target.checked)}
            />
            Đã giao kính cho khách (bỏ chọn nếu chờ lắp kính)
          </label>
          <button className="btn-primary mt-3 w-full py-3 text-base" onClick={checkout} disabled={saving || cart.length === 0}>
            <CreditCard className="h-5 w-5" /> {saving ? 'Đang xử lý...' : 'Thanh toán'}
          </button>
        </div>
      </div>

      <Modal
        open={!!receipt}
        title="Thanh toán thành công"
        onClose={() => setReceipt(null)}
        footer={
          <>
            <button className="btn-ghost" onClick={() => setReceipt(null)}>
              Đóng
            </button>
            <button className="btn-primary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> In hóa đơn
            </button>
          </>
        }
      >
        {receipt && <Receipt invoice={receipt.invoice} items={receipt.items} prescription={receipt.prescription} />}
      </Modal>

      {bulkOpen && <BulkTrongModal onClose={() => setBulkOpen(false)} onConfirm={addBulkLines} />}
    </div>
  )
}
