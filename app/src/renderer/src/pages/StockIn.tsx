import { useEffect, useState } from 'react'
import { Trash2, Save, PackagePlus, Pencil, RotateCcw, PlusCircle, Eye } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import VariantPicker from '../components/VariantPicker'
import LensStockModal from '../components/LensStockModal'
import Modal from '../components/Modal'
import MoneyInput from '../components/MoneyInput'
import { useToast } from '../components/Toast'
import { formatVND, formatNumber, formatDate, localISO } from '../lib/format'

interface Line {
  variantId: number
  name: string
  sku: string | null
  quantity: number
  costPrice: number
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
  quantity: string
  lensType: 'single' | 'multi'
}
const NEW_EMPTY: NewForm = { name: '', sku: '', brandId: '', categoryId: '', gender: '', cost: '', sale: '', quantity: '1', lensType: 'single' }

const today = (): string => localISO()

export default function StockIn(): JSX.Element {
  const toast = useToast()
  const [history, setHistory] = useState<StockInRow[]>([])
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([])
  const [brands, setBrands] = useState<BrandRow[]>([])
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [loading, setLoading] = useState(true)

  const [supplierId, setSupplierId] = useState('')
  const [date, setDate] = useState(today())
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

  async function load(): Promise<void> {
    setLoading(true)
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
    setLoading(false)
  }
  useEffect(() => {
    load()
  }, [])

  const trongCatId = categories.find((c) => (c.group_name ?? '') === 'Tròng')?.id ?? null

  async function addNewProduct(): Promise<void> {
    if (!newForm.name.trim()) return
    setCreating(true)
    try {
      const cost = Number(newForm.cost) || 0
      const isTrong = kind === 'trong'
      const targetQty = Math.max(0, Number(newForm.quantity) || 0)
      const res = await window.api.products.create({
        name: newForm.name.trim(),
        sku: newForm.sku.trim() || null,
        brandId: isTrong ? null : newForm.brandId ? Number(newForm.brandId) : null,
        categoryId: isTrong ? trongCatId : newForm.categoryId ? Number(newForm.categoryId) : null,
        supplierId: isTrong ? null : supplierId ? Number(supplierId) : null,
        gender: newForm.gender || null,
        lensType: isTrong ? newForm.lensType : null,
        costPrice: cost,
        salePrice: Number(newForm.sale) || 0,
        quantity: 0,
        minQuantity: 0
      })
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
          quantity: Number(newForm.quantity) || 1,
          costPrice: cost,
          refPrice: cost,
          customPrice: cost <= 0
        }
      ])
      toast.success('Đã tạo sản phẩm mới & thêm vào phiếu', name)
      setNewForm(NEW_EMPTY)
    } finally {
      setCreating(false)
    }
  }

  function addLine(v: VariantPick): void {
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
    setLines((prev) => prev.map((l) => (l.variantId === variantId ? { ...l, ...p } : l)))
  }

  async function openDetail(id: number): Promise<void> {
    setDetail(null)
    setDetailLoading(true)
    try {
      setDetail(await window.api.stockIn.get(id))
    } finally {
      setDetailLoading(false)
    }
  }

  const total = lines.reduce((s, l) => s + l.quantity * l.costPrice, 0)

  function lensDegreeLabel(item: StockInDetail['items'][number]): string {
    if (!item.sph && !item.cyl && !item.addPower && !item.eye) return ''
    if (item.addPower) return `${item.eye ? `${item.eye} ` : ''}${item.sph ?? '0'} / ADD ${item.addPower}`
    return `${item.sph ?? '0'} / CYL ${item.cyl ?? '0'}`
  }

  async function save(): Promise<void> {
    if (lines.length === 0) return
    setSaving(true)
    try {
      const count = lines.length
      const res = await window.api.stockIn.create({
        supplierId: supplierId ? Number(supplierId) : null,
        date,
        note,
        items: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, costPrice: l.costPrice }))
      })
      setLines([])
      setNote('')
      await load()
      toast.success('Đã lưu phiếu nhập', `${count} dòng · Tổng ${formatVND(res.total)} · Tồn kho đã cập nhật`)
    } finally {
      setSaving(false)
    }
  }

  const histCols: Column<StockInRow>[] = [
    { key: 'id', header: 'Mã phiếu', render: (r) => <span className="font-medium text-white">PN{String(r.id).padStart(5, '0')}</span> },
    { key: 'date', header: 'Ngày', render: (r) => formatDate(r.date) },
    { key: 'supplierName', header: 'Nhà cung cấp', render: (r) => r.supplierName || '—' },
    { key: 'qty', header: 'SL', align: 'right', render: (r) => formatNumber(r.qty) },
    { key: 'total', header: 'Tổng tiền', align: 'right', render: (r) => formatVND(r.total) },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <button className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white" onClick={() => openDetail(r.id)} title="Xem chi tiết phiếu nhập">
          <Eye className="h-4 w-4" />
        </button>
      )
    }
  ]

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
      {/* Form nhập */}
      <div className="glass-card animate-fade-up p-5 xl:col-span-3">
        <div className="mb-4 flex items-center gap-2 text-slate-200">
          <PackagePlus className="h-5 w-5 text-brand-300" />
          <h2 className="text-2xl text-white">Phiếu nhập mới</h2>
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
                onClick={() => setKind(k)}
                className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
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
                onClick={() => setMode(m)}
                className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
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
            <label className="label">Ngày nhập</label>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>

        {mode === 'existing' ? (
          <div className="mt-4">
            <label className="label">{kind === 'trong' ? 'Chọn tròng để nhập tồn theo số độ' : 'Thêm sản phẩm có sẵn vào phiếu'}</label>
            <VariantPicker onPick={addLine} kind={kind} placeholder={kind === 'trong' ? 'Tìm tròng để nhập theo số độ...' : 'Tìm gọng / kính mát để nhập thêm...'} />
            <p className="mt-1 text-xs text-slate-500">
              {kind === 'trong'
                ? 'Chọn 1 loại tròng để mở bảng số độ (Cận / Viễn / Cận loạn / Viễn loạn) và nhập số lượng theo từng độ.'
                : 'Giá nhập lấy đúng giá vốn của sản phẩm (khóa); nếu chưa có ghi “Không”. Bấm ✎ để tùy chỉnh.'}
            </p>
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
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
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
                <MoneyInput className="input" value={newForm.cost} onValue={(n) => setNewForm({ ...newForm, cost: String(n) })} />
              </div>
              <div>
                <label className="label">Giá bán (₫)</label>
                <MoneyInput className="input" value={newForm.sale} onValue={(n) => setNewForm({ ...newForm, sale: String(n) })} />
              </div>
              <div>
                <label className="label">{kind === 'trong' ? 'Số lượng nhập (mục tiêu theo độ)' : 'Số lượng nhập'}</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={newForm.quantity}
                  onChange={(e) => setNewForm({ ...newForm, quantity: String(Math.max(0, Number(e.target.value) || 0)) })}
                />
              </div>
            </div>
            <button className="btn-primary mt-3" onClick={addNewProduct} disabled={creating || !newForm.name.trim() || (kind === 'gong' && !supplierId)}>
              <PlusCircle className="h-4 w-4" /> {creating ? 'Đang tạo...' : 'Tạo & thêm vào phiếu'}
            </button>
            {kind === 'gong' && !supplierId && (
              <p className="mt-1 text-xs text-amber-300">Hãy chọn nhà cung cấp ở trên trước khi tạo gọng mới.</p>
            )}
          </div>
        )}

        <div className="mt-4 space-y-2">
          {lines.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-sm text-slate-500">
              Chưa có dòng hàng nào
            </div>
          ) : (
            lines.map((l) => (
              <div key={l.variantId} className="flex items-center gap-2 rounded-xl glass px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">{l.name}</p>
                  <p className="truncate text-xs text-slate-400">{l.sku || '—'}</p>
                </div>

                <div className="flex flex-col items-center">
                  <span className="text-[10px] uppercase text-slate-500">SL</span>
                  <input
                    className="input h-9 w-16 py-1 text-center"
                    type="number"
                    min={1}
                    value={l.quantity}
                    onChange={(e) => {
                      const q = Number(e.target.value)
                      if (q < 1) {
                        toast.error('Số lượng nhập phải ≥ 1')
                        patch(l.variantId, { quantity: 1 })
                      } else {
                        patch(l.variantId, { quantity: q })
                      }
                    }}
                    title="Số lượng"
                  />
                </div>

                {/* Giá nhập: mặc định lấy từ kho (khóa). Bấm bút chì để tùy chỉnh. */}
                <div className="flex flex-col items-end">
                  <span className="text-[10px] uppercase text-slate-500">Giá nhập</span>
                  {l.customPrice ? (
                    <div className="flex items-center gap-1">
                      <MoneyInput
                        className="input h-9 w-28 py-1 text-right"
                        autoFocus
                        value={l.costPrice}
                        onValue={(n) => patch(l.variantId, { costPrice: n })}
                        title="Giá nhập (tùy chỉnh)"
                      />
                      {l.refPrice > 0 && (
                        <button
                          onClick={() => patch(l.variantId, { customPrice: false, costPrice: l.refPrice })}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10"
                          title="Dùng lại giá trong kho"
                        >
                          <RotateCcw className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      onClick={() => patch(l.variantId, { customPrice: true })}
                      className="flex h-9 w-32 items-center justify-end gap-1.5 rounded-lg px-2 hover:bg-white/5"
                      title="Bấm để tùy chỉnh giá"
                    >
                      <span className="text-sm text-slate-100">{l.costPrice > 0 ? formatVND(l.costPrice) : 'Không'}</span>
                      <Pencil className="h-3.5 w-3.5 text-slate-500" />
                    </button>
                  )}
                </div>

                <div className="flex w-28 flex-col items-end">
                  <span className="text-[10px] uppercase text-slate-500">Thành tiền</span>
                  <span className="text-sm font-semibold text-brand-200">{formatVND(l.quantity * l.costPrice)}</span>
                </div>

                <button
                  onClick={() => setLines((prev) => prev.filter((x) => x.variantId !== l.variantId))}
                  className="rounded-lg p-2 text-rose-300 hover:bg-rose-500/15"
                  title="Xóa dòng"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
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
            <p className="text-xs text-slate-400">Tổng tiền nhập</p>
            <p className="text-2xl font-bold text-white">{formatVND(total)}</p>
          </div>
          <button className="btn-primary" onClick={save} disabled={saving || lines.length === 0}>
            <Save className="h-4 w-4" /> {saving ? 'Đang lưu...' : 'Lưu phiếu nhập'}
          </button>
        </div>
      </div>

      {/* Lịch sử */}
      <div className="space-y-3 xl:col-span-2">
        <h2 className="text-2xl text-white">Phiếu nhập gần đây</h2>
        <DataTable columns={histCols} rows={history} loading={loading} rowKey={(r) => r.id} empty="Chưa có phiếu nhập nào" />
      </div>

      <Modal
        open={!!detail || detailLoading}
        title={detail ? `Chi tiết PN${String(detail.stockIn.id).padStart(5, '0')}` : 'Chi tiết phiếu nhập'}
        onClose={() => setDetail(null)}
        width="max-w-4xl"
      >
        {detailLoading && !detail ? (
          <p className="py-8 text-center text-sm text-slate-500">Đang tải...</p>
        ) : detail ? (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm sm:grid-cols-4">
              <div>
                <p className="text-xs text-slate-500">Ngày nhập</p>
                <p className="font-medium text-white">{formatDate(detail.stockIn.date)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Nhà cung cấp</p>
                <p className="font-medium text-white">{detail.stockIn.supplierName || '---'}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Tổng số lượng</p>
                <p className="font-medium text-white">{formatNumber(detail.items.reduce((s, it) => s + it.quantity, 0))}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Tổng tiền</p>
                <p className="font-medium text-brand-200">{formatVND(detail.stockIn.total)}</p>
              </div>
              {detail.stockIn.note && <p className="text-xs text-slate-400 sm:col-span-4">Ghi chú: {detail.stockIn.note}</p>}
            </div>
            <div className="overflow-hidden rounded-xl border border-white/10">
              <table className="w-full text-sm">
                <thead className="bg-white/[0.04] text-xs uppercase text-slate-400">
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
          <p className="py-8 text-center text-sm text-slate-500">Không tìm thấy phiếu nhập.</p>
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
