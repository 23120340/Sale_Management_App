import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Pencil, Trash2, Search, AlertTriangle } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import Modal from '../components/Modal'
import LensStockModal from '../components/LensStockModal'
import MoneyInput from '../components/MoneyInput'
import { useToast } from '../components/Toast'
import { formatNumber, formatVND } from '../lib/format'
import MissingDegreesModal from '../components/MissingDegreesModal'
import { commitLensPowerInput } from '../lib/lensPowerInput'

interface FormState {
  name: string
  sku: string
  brandId: string
  categoryId: string
  supplierId: string
  gender: string
  costPrice: string
  salePrice: string
  quantity: string
  minQuantity: string
  color: string
  size: string
  description: string
}

const EMPTY: FormState = {
  name: '',
  sku: '',
  brandId: '',
  categoryId: '',
  supplierId: '',
  gender: '',
  costPrice: '',
  salePrice: '',
  quantity: '0',
  minQuantity: '0',
  color: '',
  size: '',
  description: ''
}

function toPayload(f: FormState): Record<string, unknown> {
  return {
    name: f.name.trim(),
    sku: f.sku.trim() || null,
    brandId: f.brandId ? Number(f.brandId) : null,
    categoryId: f.categoryId ? Number(f.categoryId) : null,
    supplierId: f.supplierId ? Number(f.supplierId) : null,
    gender: f.gender || null,
    costPrice: Math.max(0, Number(f.costPrice) || 0),
    salePrice: Math.max(0, Number(f.salePrice) || 0),
    quantity: Math.max(0, Number(f.quantity) || 0),
    minQuantity: Math.max(0, Number(f.minQuantity) || 0),
    color: f.color.trim() || null,
    size: f.size.trim() || null,
    description: f.description.trim() || null
  }
}

const PRICE_RANGES = [
  { label: 'Tất cả giá', min: 0, max: Infinity },
  { label: 'Dưới 200.000đ', min: 0, max: 200000 },
  { label: '200.000 – 500.000đ', min: 200000, max: 500000 },
  { label: '500.000 – 1.000.000đ', min: 500000, max: 1000000 },
  { label: '1 – 2 triệu', min: 1000000, max: 2000000 },
  { label: 'Trên 2 triệu', min: 2000000, max: Infinity }
]

export default function Products(): JSX.Element {
  const [rows, setRows] = useState<ProductRow[]>([])
  const [brands, setBrands] = useState<BrandRow[]>([])
  const [categories, setCategories] = useState<CategoryRow[]>([])
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [searchParams] = useSearchParams()
  const [q, setQ] = useState(searchParams.get('q') ?? '')
  const [lowOnly, setLowOnly] = useState(false)
  const [threshold, setThreshold] = useState(1)
  const [companyFilter, setCompanyFilter] = useState('')
  const [brandFilter, setBrandFilter] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [priceRange, setPriceRange] = useState(0)
  const [sort, setSort] = useState<'none' | 'price-asc' | 'price-desc'>('none')
  const [kindTab, setKindTab] = useState<'gong' | 'trong'>('gong')
  const [materialFilter, setMaterialFilter] = useState('')
  const [lensProduct, setLensProduct] = useState<{ id: number; name: string; lensType: string | null } | null>(null)
  // chỉnh tồn khi sửa sản phẩm (gọng)
  const [editStock, setEditStock] = useState(0)
  const [editIsTrong, setEditIsTrong] = useState(false)
  // lọc tròng theo số độ
  const [degGroup, setDegGroup] = useState('')
  const [degSph, setDegSph] = useState('')
  const [degCyl, setDegCyl] = useState('')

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
  const [degIds, setDegIds] = useState<number[] | null>(null)
  // Tròng: danh sách sản phẩm đang thiếu số độ (dùng cho nút "Sắp hết hàng")
  const [trongMissingIds, setTrongMissingIds] = useState<number[]>([])
  const [missingModal, setMissingModal] = useState<{ id: number; name: string; lensType: string | null } | null>(null)
  const toast = useToast()

  useEffect(() => {
    window.api.settings.all().then((s) => {
      if (s.lowStockThreshold) setThreshold(Number(s.lowStockThreshold) || 1)
    })
  }, [])

  async function load(): Promise<void> {
    setLoading(true)
    const [p, b, c, s] = await Promise.all([
      window.api.products.list(),
      window.api.brands.list(),
      window.api.categories.list(),
      window.api.suppliers.list()
    ])
    setRows(p)
    setBrands(b)
    setCategories(c)
    setSuppliers(s)
    setLoading(false)
  }

  async function loadTrongMissing(): Promise<void> {
    setTrongMissingIds(await window.api.lens.productsWithMissingDegrees())
  }

  useEffect(() => {
    if (kindTab === 'trong') loadTrongMissing()
  }, [kindTab])

  useEffect(() => {
    load()
  }, [])

  // Lọc tròng theo số độ -> lấy danh sách product_id khớp
  useEffect(() => {
    if (kindTab !== 'trong' || (!degGroup && !degSph.trim() && !degCyl.trim())) {
      setDegIds(null)
      return
    }
    let alive = true
    window.api.lens
      .matchProducts({ group: degGroup || undefined, sph: degSph.trim() || undefined, cyl: degCyl.trim() || undefined })
      .then((ids) => {
        if (alive) setDegIds(ids)
      })
      .catch(console.error)
    return () => {
      alive = false
    }
  }, [kindTab, degGroup, degSph, degCyl])

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase()
    let list = rows.filter((r) => {
      const isTrong = (r.categoryGroup ?? '') === 'Tròng'
      if (kindTab === 'trong' && !isTrong) return false
      if (kindTab === 'gong' && isTrong) return false
      if (lowOnly) {
        if (kindTab === 'trong') {
          if (!trongMissingIds.includes(r.id)) return false
        } else if (r.stock > threshold) return false
      }
      if (companyFilter && String(r.supplierId) !== companyFilter) return false
      if (brandFilter && String(r.brandId) !== brandFilter) return false
      if (groupFilter && (r.categoryGroup ?? '') !== groupFilter) return false
      if (materialFilter && (r.material ?? '') !== materialFilter) return false
      if (kindTab === 'trong' && degIds && !degIds.includes(r.id)) return false
      const pr = PRICE_RANGES[priceRange]
      if (r.salePrice < pr.min || r.salePrice >= pr.max) return false
      if (!kw) return true
      return (
        r.name.toLowerCase().includes(kw) ||
        (r.sku ?? '').toLowerCase().includes(kw) ||
        (r.brandName ?? '').toLowerCase().includes(kw) ||
        (r.supplierName ?? '').toLowerCase().includes(kw)
      )
    })
    if (sort === 'price-asc') list = [...list].sort((a, b) => a.salePrice - b.salePrice)
    else if (sort === 'price-desc') list = [...list].sort((a, b) => b.salePrice - a.salePrice)
    return list
  }, [rows, q, lowOnly, threshold, companyFilter, brandFilter, groupFilter, materialFilter, priceRange, sort, kindTab, degIds])

  const trongMaterials = useMemo(
    () => Array.from(new Set(rows.filter((r) => r.categoryGroup === 'Tròng').map((r) => r.material).filter(Boolean))) as string[],
    [rows]
  )

  const lowCount = useMemo(
    () => (kindTab === 'trong' ? trongMissingIds.length : rows.filter((r) => r.stock <= threshold).length),
    [rows, threshold, kindTab, trongMissingIds]
  )
  const brandOptions = useMemo(
    () => brands.filter((b) => !companyFilter || String(b.supplierId) === companyFilter),
    [brands, companyFilter]
  )
  const groups = useMemo(
    () => Array.from(new Set(rows.map((r) => r.categoryGroup).filter(Boolean))) as string[],
    [rows]
  )

  function openCreate(): void {
    setEditId(null)
    setForm(EMPTY)
    setOpen(true)
  }

  function openEdit(r: ProductRow): void {
    setEditId(r.id)
    setEditStock(r.stock)
    setEditIsTrong((r.categoryGroup ?? '') === 'Tròng')
    setForm({
      ...EMPTY,
      name: r.name,
      sku: r.sku ?? '',
      brandId: r.brandId ? String(r.brandId) : '',
      categoryId: r.categoryId ? String(r.categoryId) : '',
      supplierId: r.supplierId ? String(r.supplierId) : '',
      gender: r.gender ?? '',
      costPrice: String(r.costPrice ?? 0),
      salePrice: String(r.salePrice ?? 0),
      quantity: String(r.stock ?? 0)
    })
    setOpen(true)
  }

  async function save(): Promise<void> {
    if (!form.name.trim()) return
    setSaving(true)
    try {
      if (editId) {
        await window.api.products.update(editId, toPayload(form))
        // Sửa tồn (gọng): chênh lệch ghi vào Xuất kho dưới dạng phiếu điều chỉnh
        if (!editIsTrong) {
          const newQty = Number(form.quantity) || 0
          if (newQty !== editStock) {
            const r = await window.api.inventory.adjust({ productId: editId, newQty })
            const d = r.delta ?? 0
            if (d > 0) toast.notify(`Đã giảm tồn ${d} — hiện trong Xuất kho`, { type: 'info' })
          }
        }
        toast.success('Đã cập nhật sản phẩm', form.name)
      } else {
        await window.api.products.create(toPayload(form))
        toast.success('Đã thêm sản phẩm', form.name)
      }
      setOpen(false)
      await load()
    } finally {
      setSaving(false)
    }
  }

  async function remove(r: ProductRow): Promise<void> {
    if (!window.confirm(`Xóa sản phẩm "${r.name}"? Bạn có thể hoàn tác ngay sau đó.`)) return
    const res = await window.api.products.remove(r.id)
    await load()

    if (res.softDeleted) {
      toast.notify(`"${r.name}" đã có lịch sử bán/nhập nên chuyển sang Ngừng kinh doanh (không xóa hẳn được)`, {
        type: 'info',
        action: {
          label: 'Hoàn tác',
          onClick: async () => {
            await window.api.products.restore(r.id)
            await load()
            toast.success('Đã khôi phục sản phẩm', r.name)
          }
        }
      })
      return
    }

    toast.notify(`Đã xóa "${r.name}"`, {
      type: 'info',
      action: {
        label: 'Hoàn tác',
        onClick: async () => {
          await window.api.products.create({
            name: r.name,
            sku: r.sku,
            brandId: r.brandId,
            categoryId: r.categoryId,
            supplierId: r.supplierId,
            gender: r.gender,
            costPrice: r.costPrice,
            salePrice: r.salePrice,
            quantity: r.stock,
            minQuantity: r.minStock
          })
          await load()
          toast.success('Đã khôi phục sản phẩm', r.name)
        }
      }
    })
  }

  const columns: Column<ProductRow>[] = [
    {
      key: 'name',
      header: 'Sản phẩm',
      render: (r) => (
        <div>
          <p className="font-medium text-white">{r.name}</p>
          <p className="text-xs text-slate-400">{r.sku || '—'}</p>
        </div>
      )
    },
    { key: 'brandName', header: 'Thương hiệu', render: (r) => r.brandName || '—' },
    { key: 'categoryName', header: 'Loại', render: (r) => r.categoryName || '—' },
    { key: 'costPrice', header: 'Giá nhập', align: 'right', render: (r) => formatVND(r.costPrice) },
    { key: 'salePrice', header: 'Giá bán', align: 'right', render: (r) => formatVND(r.salePrice) },
    {
      key: 'stock',
      header: 'Tồn',
      align: 'right',
      render: (r) => (
        <span className={r.stock <= 0 ? 'text-rose-300' : 'text-white'}>{formatNumber(r.stock)}</span>
      )
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-2">
          {kindTab === 'trong' && (
            <button
              onClick={() => setMissingModal({ id: r.id, name: r.name, lensType: r.lensType })}
              className="rounded-lg border border-accent-400/30 bg-accent-500/10 px-2.5 py-1 text-xs text-accent-300 hover:bg-accent-500/20"
              title="Xem các độ đang thiếu"
             >
              Thiếu độ
            </button>
          )}
          {kindTab === 'trong' && (
            <button
              onClick={() => setLensProduct({ id: r.id, name: r.name, lensType: r.lensType })}
              className="rounded-lg border border-accent-400/30 bg-accent-500/10 px-2.5 py-1 text-xs text-accent-300 hover:bg-accent-500/20"
            >
              Số độ
            </button>
          )}
          <button onClick={() => openEdit(r)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white">
            <Pencil className="h-4 w-4" />
          </button>
          <button onClick={() => remove(r)} className="rounded-lg p-2 text-rose-300 hover:bg-rose-500/15">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )
    }
  ]

  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-xl glass p-1">
        {(
          [
            ['gong', 'Gọng / Kính mát'],
            ['trong', 'Tròng']
          ] as ['gong' | 'trong', string][]
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => {
              setKindTab(k)
              setCompanyFilter('')
              setBrandFilter('')
              setGroupFilter('')
              setMaterialFilter('')
              setDegGroup('')
              setDegSph('')
              setDegCyl('')
            }}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              kindTab === k ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              className="input w-72 pl-9"
              placeholder="Tìm theo tên, mã, thương hiệu, công ty..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <button
            onClick={() => setLowOnly((v) => !v)}
            className={`btn ${lowOnly ? 'bg-amber-500/20 text-amber-100 border border-amber-400/30' : 'btn-ghost'}`}
            title={kindTab === 'trong' ? 'Lọc các loại tròng đang thiếu số độ' : 'Lọc gọng/tròng sắp hết hàng (mốc chỉnh trong Cài đặt)'}
          >
            <AlertTriangle className="h-4 w-4" />
            {kindTab === 'trong' ? `Thiếu số độ · ${lowCount}` : `Sắp hết hàng (≤${threshold}) · ${lowCount}`}
          </button>
        </div>
        <button onClick={openCreate} className="btn-primary">
          <Plus className="h-4 w-4" /> Thêm sản phẩm
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {kindTab === 'gong' ? (
          <>
            <select
              className="input w-48"
              value={companyFilter}
              onChange={(e) => {
                setCompanyFilter(e.target.value)
                setBrandFilter('')
              }}
            >
              <option value="">Tất cả công ty</option>
              {suppliers
                .filter((s) => s.id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.is_official ? '★ ' : ''}
                    {s.name}
                  </option>
                ))}
            </select>
            <select className="input w-44" value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
              <option value="">Tất cả thương hiệu</option>
              {brandOptions.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select className="input w-40" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
              <option value="">Tất cả loại</option>
              {groups
                .filter((g) => g !== 'Tròng')
                .map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
            </select>
          </>
        ) : (
          <>
            <select className="input w-52" value={materialFilter} onChange={(e) => setMaterialFilter(e.target.value)}>
              <option value="">Tất cả chiết suất</option>
              {trongMaterials.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <select className="input w-40" value={degGroup} onChange={(e) => setDegGroup(e.target.value)}>
              <option value="">Mọi số độ</option>
              <option value="can">Cận</option>
              <option value="vien">Viễn</option>
              <option value="can_loan">Cận loạn</option>
              <option value="vien_loan">Viễn loạn</option>
            </select>
            <input
              className="input w-32"
              placeholder="SPH (-cận/+viễn)"
              value={degSph}
              onChange={(e) => setDegSph(e.target.value)}
              {...powerInputHandlers(degSph, setDegSph)}
              title="Lọc theo độ Cận (âm) hoặc Viễn (dương) cụ thể"
            />
            <input
              className="input w-28"
              placeholder="Loạn (vd -1)"
              value={degCyl}
              onChange={(e) => setDegCyl(e.target.value)}
              {...powerInputHandlers(degCyl, setDegCyl)}
              title="Lọc theo độ Loạn cụ thể (CYL)"
            />
          </>
        )}
        <select className="input w-48" value={priceRange} onChange={(e) => setPriceRange(Number(e.target.value))}>
          {PRICE_RANGES.map((r, i) => (
            <option key={r.label} value={i}>
              {r.label}
            </option>
          ))}
        </select>
        <select
          className="input w-44"
          value={sort}
          onChange={(e) => setSort(e.target.value as 'none' | 'price-asc' | 'price-desc')}
        >
          <option value="none">Sắp xếp: mặc định</option>
          <option value="price-asc">Giá bán: thấp → cao</option>
          <option value="price-desc">Giá bán: cao → thấp</option>
        </select>
        {(companyFilter || brandFilter || groupFilter || materialFilter || degGroup || degSph || degCyl || priceRange !== 0 || sort !== 'none') && (
          <button
            onClick={() => {
              setCompanyFilter('')
              setBrandFilter('')
              setGroupFilter('')
              setMaterialFilter('')
              setDegGroup('')
              setDegSph('')
              setDegCyl('')
              setPriceRange(0)
              setSort('none')
            }}
            className="text-xs text-slate-400 hover:text-white"
          >
            Xóa lọc
          </button>
        )}
        <span className="ml-auto text-sm text-slate-400">
          {filtered.length}/{rows.length} sản phẩm
        </span>
      </div>

      <DataTable columns={columns} rows={filtered} loading={loading} rowKey={(r) => r.id} empty="Chưa có sản phẩm nào" />

      <Modal
        open={open}
        title={editId ? 'Sửa sản phẩm' : 'Thêm sản phẩm'}
        onClose={() => setOpen(false)}
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setOpen(false)}>
              Hủy
            </button>
            <button className="btn-primary" onClick={save} disabled={saving || !form.name.trim()}>
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="label">Tên sản phẩm *</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </div>
          <div>
            <label className="label">Mã (SKU)</label>
            <input className="input" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
          </div>
          <div>
            <label className="label">Giới tính</label>
            <select className="input" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option value="">—</option>
              <option value="Nam">Nam</option>
              <option value="Nữ">Nữ</option>
              <option value="Unisex">Unisex</option>
            </select>
          </div>
          <div>
            <label className="label">Thương hiệu</label>
            <select className="input" value={form.brandId} onChange={(e) => setForm({ ...form, brandId: e.target.value })}>
              <option value="">—</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Loại / Chất liệu</label>
            <select className="input" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              <option value="">—</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-2">
            <label className="label">Nhà cung cấp</label>
            <select className="input" value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}>
              <option value="">—</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Giá nhập (₫)</label>
            <MoneyInput className="input" value={form.costPrice} onValue={(n) => setForm({ ...form, costPrice: String(n) })} />
          </div>
          <div>
            <label className="label">Giá bán (₫)</label>
            <MoneyInput className="input" value={form.salePrice} onValue={(n) => setForm({ ...form, salePrice: String(n) })} />
          </div>

          {!editId && (
            <>
              <div>
                <label className="label">Màu</label>
                <input className="input" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
              </div>
              <div>
                <label className="label">Size</label>
                <input className="input" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} />
              </div>
              <div>
                <label className="label">Số lượng nhập</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Tồn tối thiểu</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={form.minQuantity}
                  onChange={(e) => setForm({ ...form, minQuantity: e.target.value })}
                />
              </div>
            </>
          )}

          {editId && !editIsTrong && (
            <div>
              <label className="label">Tồn kho</label>
              <input
                className="input"
                type="number"
                min={0}
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
              />
            </div>
          )}

          <div className="col-span-2">
            <label className="label">Mô tả</label>
            <textarea
              className="input min-h-[70px]"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
        </div>
        {editId && !editIsTrong && (
          <p className="mt-3 text-xs text-slate-500">
            * Khi giảm tồn kho, phần chênh lệch sẽ tự xuất hiện trong mục <b>Xuất kho</b> (phiếu điều chỉnh).
          </p>
        )}
        {editId && editIsTrong && (
          <p className="mt-3 text-xs text-slate-500">* Tồn tròng quản lý theo số độ — bấm nút “Số độ” ở danh sách để chỉnh.</p>
        )}
      </Modal>

      {lensProduct && (
        <LensStockModal
          productId={lensProduct.id}
          productName={lensProduct.name}
          lensType={lensProduct.lensType}
          onClose={() => setLensProduct(null)}
          onChanged={() => {
            load()
            loadTrongMissing()
          }}
        />
      )}

      {missingModal && (
        <MissingDegreesModal
          productId={missingModal.id}
          productName={missingModal.name}
          lensType={missingModal.lensType}
          onClose={() => setMissingModal(null)}
        />
      )}
    </div>
  )
}
