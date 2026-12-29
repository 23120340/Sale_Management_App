import { useEffect, useRef, useState } from 'react'
import { Trash2, Save, PackagePlus, Pencil, RotateCcw, PlusCircle, Eye, Minus, Plus } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import VariantPicker from '../components/VariantPicker'
import LensStockModal from '../components/LensStockModal'
import Modal from '../components/Modal'

import MoneyInput from '../components/MoneyInput'
import QuantityInput from '../components/QuantityInput'
import { useToast } from '../components/Toast'
import { formatVND, formatNumber, formatDate, localISO } from '../lib/format'
import { useFormDraft } from '../lib/useFormDraft'
import { useDefaultToday } from '../lib/useToday'
import DraftBanner from '../components/DraftBanner'
import LoadFailed from '../components/LoadFailed'
import { focusInvalidField } from '../lib/fieldValidation'

interface Line {
  variantId: number
  name: string
  sku: string | null
  quantity: number
  costPrice: number
  costPriceText?:string
  refPrice: number
  customPrice: boolean
}

type NewForm = {
  name: string
  sku: string
  brandId: string
  categoryId: string
  gender: string
  cost: string
  sale: string
  costText?:string
  saleText?:string
  quantity: string
  lensType: 'single' | 'multi'
}
const NEW_EMPTY: NewForm = { name: '', sku: '', brandId: '', categoryId: '', gender: '', cost: '', sale: '', quantity: '1', lensType: 'single' }

export default function StockIn(): JSX.Element {
  const toast = useToast()
  const pending = useRef(false)
  const detailRequest = useRef(0)
  const entryForm = useRef<HTMLFieldSetElement>(null)
  const [history, setHistory] = useState<StockInRow[]>([])
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([])
  const [brands, setBrands] = useState<BrandRow[]>([])
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const [supplierId, setSupplierId] = useState('')
  const [date, setDate] = useState(() => localISO())
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [saving, setSaving] = useState(false)
  const [kind, setKind] = useState<'gong' | 'trong'>('gong')
  const [mode, setMode] = useState<'existing' | 'new'>('existing')

  const [newForm, setNewForm] = useState<NewForm>(NEW_EMPTY)
  const [creating, setCreating] = useState(false)
  // nhập tròng theo số độ (mở modal số độ)
  const [lensModal, setLensModal] = useState<{ id: number; name: string; lensType: string | null; targetQty?: number } | null>(null)
  const [detail, setDetail] = useState<StockInDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [requestKey,setRequestKey]=useState(()=>crypto.randomUUID())
  const dirty=lines.length>0 || !!note || !!newForm.name
  const today=useDefaultToday(!dirty,setDate)
  const draft=useFormDraft('stock-in',{supplierId,date,note,lines,kind,mode,newForm,requestKey},dirty, value=>{
    if(!value || !Array.isArray(value.lines) || value.lines.length>500 || typeof value.date!=='string' || !value.newForm || typeof value.requestKey!=='string' || !/^[a-f0-9-]{36}$/i.test(value.requestKey))throw Error('Invalid draft')
    setSupplierId(value.supplierId);setDate(value.date);setNote(value.note);setLines(value.lines);setKind(value.kind);setMode(value.mode);setNewForm(value.newForm)
    setRequestKey(value.requestKey)
    toast.notify('Đã khôi phục phiếu nhập nháp. Chưa ghi phiếu hoặc tăng tồn.',{type:'info'})
  })

  async function load(): Promise<void> {
    setLoading(true)
    try {
      const [h, s, b, c] = await Promise.all([
      window.api.stockIn.list(),
      window.api.suppliers.list(),
      window.api.brands.list(),
      window.api.categories.list()
    ])
      setHistory(h)
      setSuppliers(s)
      setBrands(b)
      setCategories(c)
      setFailed(false)
    } catch (error) { setFailed(true); toast.error('Chưa tải được dữ liệu nhập kho', error instanceof Error ? error.message : '') }
    finally { setLoading(false) }
  }
  useEffect(() => {
    load()
  }, [])

  const trongCatId = categories.find((c) => (c.group_name ?? '') === 'Tròng')?.id ?? null

  async function addNewProduct(): Promise<void> {
    if (pending.current || !newForm.name.trim()) return
    if(focusInvalidField(entryForm.current)){toast.error('Kiểm tra ô đang báo lỗi trước khi tạo sản phẩm');return}
    pending.current = true
    setCreating(true)
    try {
      const cost = newForm.cost.trim() ? Number(newForm.cost) : 0
      const isTrong = kind === 'trong'
      const targetQty = Number(newForm.quantity)
      const sale = newForm.sale.trim() ? Number(newForm.sale) : 0
      if (!Number.isSafeInteger(targetQty) || targetQty <= 0) throw new Error('Số lượng nhập phải là số nguyên lớn hơn 0')
      if (!Number.isFinite(cost) || cost < 0 || !Number.isFinite(sale) || sale < 0) throw new Error('Giá nhập và giá bán phải là số không âm')
      if (isTrong && !trongCatId) throw new Error('Chưa có danh mục Tròng để tạo sản phẩm; vui lòng kiểm tra danh mục')
      const res = await window.api.products.create({
        name: newForm.name.trim(),
        sku: newForm.sku.trim() || null,
        brandId: isTrong ? null : newForm.brandId ? Number(newForm.brandId) : null,
        categoryId: isTrong ? trongCatId : newForm.categoryId ? Number(newForm.categoryId) : null,
        supplierId: isTrong ? null : supplierId ? Number(supplierId) : null,
        gender: newForm.gender || null,
        lensType: isTrong ? newForm.lensType : null,
        costPrice: cost,
        salePrice: sale,
        quantity: 0,
        minQuantity: 0
      })
      if (!res || 'error' in res) throw new Error(res && 'error' in res ? String(res.error) : 'Không tạo được sản phẩm')
      if (!Number.isSafeInteger(res.id) || !Number.isSafeInteger(res.variantId)) throw new Error('Máy chủ chưa xác nhận mã sản phẩm; kiểm tra danh sách trước khi tạo lại')
      const name = newForm.name.trim()
      if (isTrong) {
        // Tròng: nhập tồn theo số độ qua modal; tổng theo độ phải bằng số lượng phiếu nhập
        const lt = newForm.lensType
        setNewForm(NEW_EMPTY)
        setLensModal({ id: res.id, name, lensType: lt, targetQty })
        toast.success('Đã tạo tròng mới', `Nhập đủ ${targetQty} miếng theo số độ trong cửa sổ vừa mở`)
        return
      }
      setLines((prev) => [
        ...prev,
        {
          variantId: res.variantId,
          name,
          sku: newForm.sku.trim() || null,
          quantity: targetQty,
          costPrice: cost,
          refPrice: cost,
          customPrice: cost <= 0
        }
      ])
      toast.success('Đã tạo sản phẩm mới & thêm vào phiếu', name)
      setNewForm(NEW_EMPTY)
    } catch (error) {
      toast.error('Không tạo được sản phẩm', error instanceof Error ? error.message : '')
    } finally {
      pending.current = false
      setCreating(false)
    }
  }

  function addLine(v: VariantPick): void {
    if (pending.current) return
    // Tròng nhập theo số độ -> mở modal số độ (Cận/Viễn/Cận loạn/Viễn loạn)
    if (v.categoryGroup === 'Tròng') {
      setLensModal({ id: v.productId, name: v.name, lensType: v.lensType })
      return
    }
    setLines((prev) => {
      const found = prev.find((l) => l.variantId === v.variantId)
      if (found) return prev.map((l) => (l.variantId === v.variantId ? { ...l, quantity: l.quantity + 1 } : l))
      // Giá nhập tham chiếu ĐÚNG giá vốn của sản phẩm; nếu chưa có thì để 0 (hiển thị "Không").
      const ref = v.costPrice && v.costPrice > 0 ? v.costPrice : 0
      return [
        ...prev,
        {
          variantId: v.variantId,
          name: v.name,
          sku: v.sku,
          quantity: 1,
          costPrice: ref,
          refPrice: ref,
          customPrice: ref <= 0
        }
      ]
    })
  }

  function patch(variantId: number, p: Partial<Line>): void {
    if (pending.current) return
    setLines((prev) => prev.map((l) => (l.variantId === variantId ? { ...l, ...p } : l)))
  }

  async function openDetail(id: number): Promise<void> {
    const request = ++detailRequest.current
    setDetail(null)
    setDetailLoading(true)
    try {
      const value = await window.api.stockIn.get(id)
      if (request === detailRequest.current) setDetail(value)
    } catch (error) {
      if (request === detailRequest.current) toast.error('Không tải được phiếu nhập', error instanceof Error ? error.message : '')
    } finally {
      if (request === detailRequest.current) setDetailLoading(false)
    }
  }

  const total = lines.reduce((s, l) => s + l.quantity * l.costPrice, 0)

  function lensDegreeLabel(item: StockInDetail['items'][number]): string {
    if (!item.sph && !item.cyl && !item.addPower && !item.eye) return ''
    if (item.addPower) return `${item.eye ? `${item.eye} ` : ''}${item.sph ?? '0'} / ADD ${item.addPower}`
    return `${item.sph ?? '0'} / CYL ${item.cyl ?? '0'}`
  }

  async function save(): Promise<void> {
    if (pending.current || lines.length === 0) return
    if(focusInvalidField(entryForm.current)){toast.error('Kiểm tra ô đang báo lỗi trước khi lưu');return}
    pending.current = true
    setSaving(true)
    try {
      const count = lines.length
      const res = await window.api.stockIn.create({
        requestKey,
        supplierId: supplierId ? Number(supplierId) : null,
        date,
        note,
        items: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, costPrice: l.costPrice }))
      })
      if (!res || 'error' in res) throw new Error(res && 'error' in res ? String(res.error) : 'Không lưu được phiếu nhập')
      if (!Number.isSafeInteger(res.id) || !Number.isFinite(res.total)) throw new Error('Máy chủ chưa xác nhận phiếu nhập; kiểm tra lịch sử trước khi nhập lại')
      draft.clear()
      setRequestKey(crypto.randomUUID())
      setLines([])
      setNote('')
      setDate(localISO())
      toast.success('Đã lưu phiếu nhập', `${count} dòng · Tổng ${formatVND(res.total)} · Tồn kho đã cập nhật`)
      await load()
    } catch (error) {
      toast.error('Không lưu được phiếu nhập', error instanceof Error ? error.message : '')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  const histCols: Column<StockInRow>[] = [
    {
      key: 'id',
      header: 'Phiếu',
      render: (r) => (
        <div>
          <p className="flex flex-wrap items-baseline gap-x-2 font-semibold text-white">PN{String(r.id).padStart(5, '0')}<span className="text-sm font-normal text-slate-300">{formatDate(r.date)}</span></p>
          <p className="text-brand-100">{formatVND(r.total)} · {formatNumber(r.qty)} cái</p>
          {r.supplierName && <p className="break-words text-sm text-slate-300">{r.supplierName}</p>}
        </div>
      )
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <button type="button" className="btn-row" aria-label={`Xem phiếu nhập ${r.id}`} onClick={() => openDetail(r.id)}>
          <Eye aria-hidden="true" className="h-5 w-5" /> Xem
        </button>
      )
    }
  ]

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
      <DraftBanner draft={draft} />
      {failed && !loading && <div className="glass-card col-span-full"><LoadFailed onRetry={load} /></div>}
      {/* Form nhập */}
      <fieldset ref={entryForm} disabled={saving || creating} className="glass-card min-w-0 animate-fade-up p-5 xl:col-span-3">
        <div data-card-heading className="mb-4 border-b border-white/15 pb-3">
          <span className="flex items-center gap-2.5">
            <PackagePlus aria-hidden="true" className="h-6 w-6 text-brand-300" strokeWidth={1.8} />
            <h2 className="text-2xl text-white">Phiếu nhập mới</h2>
          </span>
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          <div className="inline-flex gap-1 rounded-lg bg-white/5 p-1">
            {(
              [
                ['gong', 'Nhập gọng'],
                ['trong', 'Nhập tròng']
              ] as ['gong' | 'trong', string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`min-h-[44px] rounded-md px-4 text-base font-semibold transition ${
                  kind === k ? 'bg-brand-500/30 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="inline-flex gap-1 rounded-lg bg-white/5 p-1">
            {(
              [
                ['existing', 'Sản phẩm có sẵn'],
                ['new', 'Sản phẩm mới']
              ] as ['existing' | 'new', string][]
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`min-h-[44px] rounded-md px-4 text-base font-semibold transition ${
                  mode === m ? 'bg-accent-500/25 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          {kind === 'gong' && (
            <div>
              <label className="label">Nhà cung cấp</label>
              <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">— Chọn —</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="label" htmlFor="stock-in-date">Ngày nhập</label>
            <div className="flex flex-wrap gap-2">
              <input id="stock-in-date" className="input min-w-[10rem] flex-1" type="date" value={date} aria-invalid={!date} onChange={(e) => setDate(e.target.value)} />
              {date !== today && <button type="button" className="btn shrink-0 border border-amber-300/40 bg-amber-500/10 text-amber-100" onClick={() => setDate(today)}>Về hôm nay</button>}
            </div>
          </div>
        </div>

        {mode === 'existing' ? (
          <div className="mt-4">
            <label className="label">{kind === 'trong' ? 'Chọn tròng để nhập tồn theo số độ' : 'Thêm sản phẩm có sẵn vào phiếu'}</label>
            <VariantPicker onPick={addLine} kind={kind} placeholder={kind === 'trong' ? 'Tìm tròng để nhập theo số độ...' : 'Tìm gọng / kính mát để nhập thêm...'} />
            {kind === 'trong' && <p className="mt-2 text-sm text-slate-300">Chọn tròng để mở bảng số độ.</p>}
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-accent-400/20 bg-accent-500/5 p-4">
            <div className="mb-3 flex items-center gap-2">
              <PlusCircle className="h-4 w-4 text-accent-300" />
              <span className="font-sans text-sm font-semibold text-white">
                Tạo {kind === 'trong' ? 'tròng' : 'gọng / kính mát'} mới rồi thêm vào phiếu
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {kind === 'trong' && (
                <div className="col-span-2">
                  <label className="label">Loại tròng</label>
                  <div className="inline-flex gap-1 rounded-lg bg-white/5 p-1">
                    {(
                      [
                        ['single', 'Đơn tròng (Cận/Viễn/Loạn)'],
                        ['multi', 'Đa tròng / Hai tròng (Cận/ADD theo mắt)']
                      ] as ['single' | 'multi', string][]
                    ).map(([lt, label]) => (
                      <button
                        key={lt}
                        type="button"
                        onClick={() => setNewForm({ ...newForm, lensType: lt })}
                        className={`min-h-[44px] rounded-md px-3 text-sm font-semibold transition ${
                          newForm.lensType === lt ? 'bg-brand-500/30 text-white' : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="col-span-2">
                <label className="label">Tên sản phẩm *</label>
                <input className="input" value={newForm.name} onChange={(e) => setNewForm({ ...newForm, name: e.target.value })} />
              </div>
              <div>
                <label className="label">Mã (SKU)</label>
                <input className="input" value={newForm.sku} onChange={(e) => setNewForm({ ...newForm, sku: e.target.value })} />
              </div>
              {kind === 'gong' && (
                <div>
                  <label className="label">Thương hiệu</label>
                  <select className="input" value={newForm.brandId} onChange={(e) => setNewForm({ ...newForm, brandId: e.target.value })}>
                    <option value="">—</option>
                    {brands
                      .filter((b) => !supplierId || String(b.supplierId) === supplierId)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              {kind === 'gong' && (
                <div>
                  <label className="label">Loại / Chất liệu</label>
                  <select className="input" value={newForm.categoryId} onChange={(e) => setNewForm({ ...newForm, categoryId: e.target.value })}>
                    <option value="">—</option>
                    {categories
                      .filter((c) => (c.group_name ?? '') !== 'Tròng')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
              <div>
                <label className="label">Giá nhập (₫)</label>
                <MoneyInput className="input" aria-label="Giá nhập sản phẩm mới" warnSmall draftText={newForm.costText} onDraftText={text=>setNewForm(current=>({...current,costText:text}))} value={newForm.cost} onValue={(n) => setNewForm(current=>({ ...current, cost: String(n) }))} />
              </div>
              <div>
                <label className="label">Giá bán (₫)</label>
                <MoneyInput className="input" aria-label="Giá bán sản phẩm mới" warnSmall draftText={newForm.saleText} onDraftText={text=>setNewForm(current=>({...current,saleText:text}))} value={newForm.sale} onValue={(n) => setNewForm(current=>({ ...current, sale: String(n) }))} />
              </div>
              <div>
                <label className="label">{kind === 'trong' ? 'Số lượng nhập (mục tiêu theo độ)' : 'Số lượng nhập'}</label>
                <QuantityInput className="input" aria-label="Số lượng nhập sản phẩm mới" value={Number(newForm.quantity) || 1} onValue={(n) => setNewForm(current=>({ ...current, quantity: String(n) }))} />
              </div>
            </div>
            <button className="btn-primary mt-3" onClick={addNewProduct} disabled={creating || !newForm.name.trim() || (kind === 'gong' && !supplierId)}>
              <PlusCircle className="h-4 w-4" /> {creating ? 'Đang tạo...' : 'Tạo & thêm vào phiếu'}
            </button>
            {kind === 'gong' && !supplierId && (
              <p className="mt-2 text-sm text-amber-200">Chọn nhà cung cấp ở trên trước.</p>
            )}
          </div>
        )}

        <div className="mt-4 space-y-2">
          {lines.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-sm text-slate-400">
              Chưa có dòng hàng nào
            </div>
          ) : (
            lines.map((l) => (
              <div key={l.variantId} className="rounded-xl glass p-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold text-white">{l.name}</p>
                    <p className="truncate text-sm text-slate-300">{l.sku || '—'}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((x) => x.variantId !== l.variantId))}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-rose-300 hover:bg-rose-500/15"
                    aria-label={`Bỏ ${l.name} khỏi phiếu`}
                  >
                    <Trash2 aria-hidden="true" className="h-5 w-5" />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" aria-label={`Giảm số lượng ${l.name}`} disabled={l.quantity <= 1} onClick={() => patch(l.variantId, { quantity: l.quantity - 1 })} className="btn-row w-11 justify-center px-0">
                    <Minus aria-hidden="true" className="h-5 w-5" />
                  </button>
                  <QuantityInput className="input w-20 text-center font-semibold" title="Số lượng" aria-label={`Số lượng nhập ${l.name}`} value={l.quantity} onValue={(quantity) => patch(l.variantId, { quantity })} />
                  <button type="button" aria-label={`Tăng số lượng ${l.name}`} onClick={() => patch(l.variantId, { quantity: l.quantity + 1 })} className="btn-row w-11 justify-center px-0">
                    <Plus aria-hidden="true" className="h-5 w-5" />
                  </button>
                  <span className="text-slate-300">×</span>
                  {/* Giá nhập: mặc định lấy từ kho. Bấm "Sửa giá" để nhập giá khác. */}
                  {l.customPrice ? (
                    <>
                      <MoneyInput
                        warnSmall
                        referencePrice={l.refPrice}
                        draftText={l.costPriceText}
                        onDraftText={text=>patch(l.variantId,{costPriceText:text})}
                        className="input w-36 text-right"
                        autoFocus
                        value={l.costPrice}
                        onValue={(n) => patch(l.variantId, { costPrice: n })}
                        title="Giá nhập (tùy chỉnh)"
                      />
                      {l.refPrice > 0 && (
                        <button type="button" onClick={() => patch(l.variantId, { customPrice: false, costPrice: l.refPrice, costPriceText: undefined })} className="btn-row">
                          <RotateCcw aria-hidden="true" className="h-5 w-5" /> Giá cũ
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="text-base text-slate-100">{l.costPrice > 0 ? formatVND(l.costPrice) : 'Chưa có giá'}</span>
                      <button type="button" onClick={() => patch(l.variantId, { customPrice: true })} className="btn-row">
                        <Pencil aria-hidden="true" className="h-4 w-4" /> Sửa giá
                      </button>
                    </>
                  )}
                  <span className="ml-auto text-base font-semibold text-brand-200">{formatVND(l.quantity * l.costPrice)}</span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="mt-4">
          <label className="label">Ghi chú</label>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4">
          <div>
            <p className="text-sm text-slate-400">Tổng tiền nhập</p>
            <p className="text-2xl font-bold text-white">{formatVND(total)}</p>
          </div>
          <button className="btn-primary" onClick={save} disabled={saving || lines.length === 0}>
            <Save className="h-4 w-4" /> {saving ? 'Đang lưu...' : 'Lưu phiếu nhập'}
          </button>
        </div>
      </fieldset>

      {/* Lịch sử */}
      <div className="space-y-3 xl:col-span-2">
        <h2 className="text-2xl text-white">Phiếu nhập gần đây</h2>
        <DataTable columns={histCols} rows={history} loading={loading} rowKey={(r) => r.id} empty={failed ? '—' : 'Chưa có phiếu nhập nào'} />
      </div>

      <Modal
        open={!!detail || detailLoading}
        title={detail ? `Chi tiết PN${String(detail.stockIn.id).padStart(5, '0')}` : 'Chi tiết phiếu nhập'}
        onClose={() => { detailRequest.current++; setDetail(null); setDetailLoading(false) }}
        width="max-w-4xl"
      >
        {detailLoading && !detail ? (
          <p className="py-8 text-center text-sm text-slate-400">Đang tải...</p>
        ) : detail ? (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm sm:grid-cols-4">
              <div>
                <p className="text-sm text-slate-400">Ngày nhập</p>
                <p className="font-medium text-white">{formatDate(detail.stockIn.date)}</p>
              </div>
              <div>
                <p className="text-sm text-slate-400">Nhà cung cấp</p>
                <p className="font-medium text-white">{detail.stockIn.supplierName || '---'}</p>
              </div>
              <div>
                <p className="text-sm text-slate-400">Tổng số lượng</p>
                <p className="font-medium text-white">{formatNumber(detail.items.reduce((s, it) => s + it.quantity, 0))}</p>
              </div>
              <div>
                <p className="text-sm text-slate-400">Tổng tiền</p>
                <p className="font-medium text-brand-200">{formatVND(detail.stockIn.total)}</p>
              </div>
              {detail.stockIn.note && <p className="text-sm text-slate-400 sm:col-span-4">Ghi chú: {detail.stockIn.note}</p>}
            </div>
            <div className="overflow-hidden rounded-xl border border-white/10">
              <table className="w-full text-sm">
                <thead className="bg-white/[0.04] text-sm uppercase text-slate-400">
                  <tr>
                    <th className="px-3 py-2 text-left">Sản phẩm</th>
                    <th className="px-3 py-2 text-left">Mã</th>
                    <th className="px-3 py-2 text-left">Độ</th>
                    <th className="px-3 py-2 text-right">SL</th>
                    <th className="px-3 py-2 text-right">Giá nhập</th>
                    <th className="px-3 py-2 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((it) => (
                    <tr key={it.id} className="border-t border-white/5">
                      <td className="px-3 py-2 text-white">{it.productName}</td>
                      <td className="px-3 py-2 text-slate-400">{it.sku || '---'}</td>
                      <td className="px-3 py-2 text-slate-300">{lensDegreeLabel(it) || '---'}</td>
                      <td className="px-3 py-2 text-right text-white">{formatNumber(it.quantity)}</td>
                      <td className="px-3 py-2 text-right text-slate-300">{formatVND(it.costPrice)}</td>
                      <td className="px-3 py-2 text-right font-medium text-brand-200">{formatVND(it.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-slate-400">Không tìm thấy phiếu nhập.</p>
        )}
      </Modal>

      {lensModal && (
        <LensStockModal
          productId={lensModal.id}
          productName={lensModal.name}
          lensType={lensModal.lensType}
          targetQty={lensModal.targetQty}
          onClose={() => setLensModal(null)}
          onChanged={load}
        />
      )}
    </div>
  )
}
