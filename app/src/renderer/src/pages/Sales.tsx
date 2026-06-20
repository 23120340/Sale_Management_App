import { useEffect, useRef, useState } from 'react'
import { Trash2, CreditCard, UserPlus, Search, Glasses, Eye, Printer, ShoppingCart, History, ShoppingBag, Wallet } from 'lucide-react'
import VariantPicker from '../components/VariantPicker'
import Modal from '../components/Modal'
import CardTitle from '../components/CardTitle'
import Receipt from '../components/Receipt'
import SalesHistory from '../components/SalesHistory'
import { useToast } from '../components/Toast'
import { formatVND, formatNumber } from '../lib/format'

type LineType = 'Gọng' | 'Tròng' | 'Kính mát' | 'Khác'
const LINE_TYPES: LineType[] = ['Gọng', 'Tròng', 'Kính mát', 'Khác']
const PAYMENTS = ['Tiền mặt', 'Chuyển khoản', 'Thẻ']

interface CartLine {
  variantId: number
  name: string
  sku: string | null
  lineType: LineType
  quantity: number
  unitPrice: number
  stock: number
}

const RX_EMPTY = {
  sphOd: '', cylOd: '', axisOd: '', addOd: '',
  sphOs: '', cylOs: '', axisOs: '', addOs: '',
  pd: '', lensType: '', note: ''
}

function guessType(v: VariantPick): LineType {
  const c = (v.categoryName ?? '').toLowerCase()
  if (c.includes('tròng')) return 'Tròng'
  if (c.includes('mát')) return 'Kính mát'
  if (c.includes('gọng')) return 'Gọng'
  return 'Khác'
}

export default function Sales(): JSX.Element {
  const toast = useToast()
  const [tab, setTab] = useState<'pos' | 'history'>('pos')
  const [cart, setCart] = useState<CartLine[]>([])
  const [discount, setDiscount] = useState(0)
  const [payment, setPayment] = useState(PAYMENTS[0])
  const [pickGroup, setPickGroup] = useState('')
  const [delivered, setDelivered] = useState(true)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  // customer
  const [custName, setCustName] = useState('')
  const [custPhone, setCustPhone] = useState('')
  const [custId, setCustId] = useState<number | null>(null)
  const [custResults, setCustResults] = useState<CustomerRow[]>([])
  const [custOpen, setCustOpen] = useState(false)
  const custBox = useRef<HTMLDivElement>(null)

  // prescription
  const [showRx, setShowRx] = useState(false)
  const [rx, setRx] = useState({ ...RX_EMPTY })

  // receipt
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

  function addToCart(v: VariantPick): void {
    setCart((prev) => {
      const f = prev.find((l) => l.variantId === v.variantId)
      if (f) return prev.map((l) => (l.variantId === v.variantId ? { ...l, quantity: l.quantity + 1 } : l))
      return [
        ...prev,
        {
          variantId: v.variantId,
          name: v.name,
          sku: v.sku,
          lineType: guessType(v),
          quantity: 1,
          unitPrice: v.salePrice || 0,
          stock: v.stock
        }
      ]
    })
  }

  function patch(id: number, p: Partial<CartLine>): void {
    setCart((prev) => prev.map((l) => (l.variantId === id ? { ...l, ...p } : l)))
  }

  const subtotal = cart.reduce((s, l) => s + l.quantity * l.unitPrice, 0)
  const finalTotal = Math.max(0, subtotal - discount)

  function resetAll(): void {
    setCart([])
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
    setSaving(true)
    try {
      const res = await window.api.sales.create({
        customerId: custId,
        customerName: custName,
        customerPhone: custPhone,
        date: new Date().toISOString().slice(0, 10),
        discount,
        paid: finalTotal,
        paymentMethod: payment,
        delivered,
        note,
        prescription: showRx ? rx : null,
        items: cart.map((l) => ({
          variantId: l.variantId,
          lineType: l.lineType,
          quantity: l.quantity,
          unitPrice: l.unitPrice
        }))
      })
      const full = await window.api.sales.get(res.id)
      setReceipt(full as { invoice: any; items: any[]; prescription: any })
      resetAll()
      toast.success(`Đã tạo hóa đơn ${res.code}`, `${formatVND(res.finalTotal)}${delivered ? '' : ' · Chưa giao kính'}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-xl glass p-1">
        <button
          onClick={() => setTab('pos')}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === 'pos' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <ShoppingCart className="h-4 w-4" /> Bán hàng
        </button>
        <button
          onClick={() => setTab('history')}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === 'history' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <History className="h-4 w-4" /> Lịch sử / Xuất kho
        </button>
      </div>

      {tab === 'history' ? (
        <SalesHistory />
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
      {/* Trái: chọn sản phẩm + giỏ */}
      <div className="space-y-4 xl:col-span-3">
        <div className="glass-card space-y-3 p-4">
          <CardTitle icon={ShoppingCart}>Chọn sản phẩm</CardTitle>
          <div className="inline-flex gap-1 rounded-lg bg-white/5 p-1">
            {[
              ['', 'Tất cả'],
              ['Gọng', 'Gọng'],
              ['Tròng', 'Tròng'],
              ['Kính mát', 'Kính mát']
            ].map(([g, label]) => (
              <button
                key={g || 'all'}
                onClick={() => setPickGroup(g)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  pickGroup === g ? 'bg-brand-500/30 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <VariantPicker onPick={addToCart} group={pickGroup || null} placeholder="Tìm sản phẩm để thêm vào đơn..." />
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
                <div key={l.variantId} className="rounded-xl glass p-3">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-white">{l.name}</p>
                      <p className="truncate text-xs text-slate-400">
                        {l.sku || '—'} · Tồn: {formatNumber(l.stock)}
                      </p>
                    </div>
                    <button
                      onClick={() => setCart((prev) => prev.filter((x) => x.variantId !== l.variantId))}
                      className="rounded-lg p-1.5 text-rose-300 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select
                      className="input h-9 w-28 py-1"
                      value={l.lineType}
                      onChange={(e) => patch(l.variantId, { lineType: e.target.value as LineType })}
                    >
                      {LINE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input
                      className="input h-9 w-16 py-1 text-center"
                      type="number"
                      min={1}
                      value={l.quantity}
                      onChange={(e) => {
                        const q = Number(e.target.value)
                        if (l.variantId && q > l.stock)
                          toast.error('Vượt tồn kho', `Còn ${formatNumber(l.stock)} cái — tồn sẽ bị âm`)
                        patch(l.variantId, { quantity: q })
                      }}
                    />
                    <span className="text-slate-500">×</span>
                    <input
                      className="input h-9 w-32 py-1 text-right"
                      type="number"
                      value={l.unitPrice}
                      onChange={(e) => patch(l.variantId, { unitPrice: Number(e.target.value) })}
                    />
                    <span className="ml-auto text-sm font-semibold text-brand-200">
                      {formatVND(l.quantity * l.unitPrice)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Phải: khách + đơn kính + thanh toán */}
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
              <Eye className="h-4 w-4 text-brand-300" />
              <span className="font-sans text-base font-semibold text-white">Đơn kính (số độ)</span>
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
              <input
                className="input h-9 w-36 py-1 text-right"
                type="number"
                value={discount}
                onChange={(e) => setDiscount(Number(e.target.value) || 0)}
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

      {/* Hóa đơn sau khi bán */}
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
        {receipt && (
          <Receipt invoice={receipt.invoice} items={receipt.items} prescription={receipt.prescription} />
        )}
      </Modal>
        </div>
      )}
    </div>
  )
}
