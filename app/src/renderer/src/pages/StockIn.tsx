import { useEffect, useState } from 'react'
import { Trash2, Save, PackagePlus, Pencil, RotateCcw, PlusCircle } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import VariantPicker from '../components/VariantPicker'
import Modal from '../components/Modal'
import { useToast } from '../components/Toast'
import { formatVND, formatNumber, formatDate } from '../lib/format'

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
}
const NEW_EMPTY: NewForm = { name: '', sku: '', brandId: '', categoryId: '', gender: '', cost: '', sale: '', quantity: '1' }

const today = (): string => new Date().toISOString().slice(0, 10)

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

  const [newOpen, setNewOpen] = useState(false)
  const [newForm, setNewForm] = useState<NewForm>(NEW_EMPTY)
  const [creating, setCreating] = useState(false)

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

  function openNew(): void {
    if (!supplierId) {
      toast.error('Hãy chọn nhà cung cấp trước', 'Sản phẩm mới sẽ thuộc công ty này')
      return
    }
    setNewForm(NEW_EMPTY)
    setNewOpen(true)
  }

  async function addNewProduct(): Promise<void> {
    if (!newForm.name.trim()) return
    setCreating(true)
    try {
      const cost = Number(newForm.cost) || 0
      const res = await window.api.products.create({
        name: newForm.name.trim(),
        sku: newForm.sku.trim() || null,
        brandId: newForm.brandId ? Number(newForm.brandId) : null,
        categoryId: newForm.categoryId ? Number(newForm.categoryId) : null,
        supplierId: supplierId ? Number(supplierId) : null,
        gender: newForm.gender || null,
        costPrice: cost,
        salePrice: Number(newForm.sale) || 0,
        quantity: 0,
        minQuantity: 0
      })
      setLines((prev) => [
        ...prev,
        {
          variantId: res.variantId,
          name: newForm.name.trim(),
          sku: newForm.sku.trim() || null,
          quantity: Number(newForm.quantity) || 1,
          costPrice: cost,
          refPrice: cost,
          customPrice: cost <= 0
        }
      ])
      setNewOpen(false)
      toast.success('Đã tạo sản phẩm mới & thêm vào phiếu', newForm.name)
    } finally {
      setCreating(false)
    }
  }

  function addLine(v: VariantPick): void {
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

  const total = lines.reduce((s, l) => s + l.quantity * l.costPrice, 0)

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
    { key: 'total', header: 'Tổng tiền', align: 'right', render: (r) => formatVND(r.total) }
  ]

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
      {/* Form nhập */}
      <div className="glass-card animate-fade-up p-5 xl:col-span-3">
        <div className="mb-4 flex items-center gap-2 text-slate-200">
          <PackagePlus className="h-5 w-5 text-brand-300" />
          <h2 className="text-2xl text-white">Phiếu nhập mới</h2>
        </div>

        <div className="grid grid-cols-2 gap-4">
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
          <div>
            <label className="label">Ngày nhập</label>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between">
            <label className="label mb-0">Thêm sản phẩm vào phiếu</label>
            <button onClick={openNew} className="inline-flex items-center gap-1.5 text-sm text-brand-200 hover:text-white">
              <PlusCircle className="h-4 w-4" /> Sản phẩm mới
            </button>
          </div>
          <VariantPicker onPick={addLine} placeholder="Tìm sản phẩm đã có để nhập thêm..." />
          <p className="mt-1 text-xs text-slate-500">
            Giá nhập lấy đúng giá vốn của sản phẩm (khóa); nếu chưa có ghi “Không”. Bấm ✎ để tùy chỉnh. Hàng chưa có
            trong kho → bấm “Sản phẩm mới”.
          </p>
        </div>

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
                      <input
                        className="input h-9 w-28 py-1 text-right"
                        type="number"
                        autoFocus
                        value={l.costPrice}
                        onChange={(e) => patch(l.variantId, { costPrice: Number(e.target.value) })}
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

      {/* Modal: tạo sản phẩm mới ngay trong phiếu nhập */}
      <Modal
        open={newOpen}
        title="Sản phẩm mới"
        onClose={() => setNewOpen(false)}
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setNewOpen(false)}>
              Hủy
            </button>
            <button className="btn-primary" onClick={addNewProduct} disabled={creating || !newForm.name.trim()}>
              {creating ? 'Đang tạo...' : 'Tạo & thêm vào phiếu'}
            </button>
          </>
        }
      >
        <p className="mb-3 text-sm text-slate-400">
          Công ty: <span className="font-semibold text-brand-200">{suppliers.find((s) => String(s.id) === supplierId)?.name ?? '—'}</span>{' '}
          (sản phẩm sẽ thuộc công ty này)
        </p>
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="label">Tên sản phẩm *</label>
            <input className="input" value={newForm.name} onChange={(e) => setNewForm({ ...newForm, name: e.target.value })} autoFocus />
          </div>
          <div>
            <label className="label">Mã (SKU)</label>
            <input className="input" value={newForm.sku} onChange={(e) => setNewForm({ ...newForm, sku: e.target.value })} />
          </div>
          <div>
            <label className="label">Giới tính</label>
            <select className="input" value={newForm.gender} onChange={(e) => setNewForm({ ...newForm, gender: e.target.value })}>
              <option value="">—</option>
              <option value="Nam">Nam</option>
              <option value="Nữ">Nữ</option>
              <option value="Unisex">Unisex</option>
            </select>
          </div>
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
          <div>
            <label className="label">Loại / Chất liệu</label>
            <select className="input" value={newForm.categoryId} onChange={(e) => setNewForm({ ...newForm, categoryId: e.target.value })}>
              <option value="">—</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Giá nhập (₫)</label>
            <input className="input" type="number" value={newForm.cost} onChange={(e) => setNewForm({ ...newForm, cost: e.target.value })} />
          </div>
          <div>
            <label className="label">Giá bán (₫)</label>
            <input className="input" type="number" value={newForm.sale} onChange={(e) => setNewForm({ ...newForm, sale: e.target.value })} />
          </div>
          <div>
            <label className="label">Số lượng nhập</label>
            <input className="input" type="number" min={1} value={newForm.quantity} onChange={(e) => setNewForm({ ...newForm, quantity: e.target.value })} />
          </div>
        </div>
      </Modal>
    </div>
  )
}
