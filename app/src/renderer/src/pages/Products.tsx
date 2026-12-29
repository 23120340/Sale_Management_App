import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Search, AlertTriangle } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import Modal from '../components/Modal'
import RowActions from '../components/RowActions'
import CategoryPicker from '../components/CategoryPicker'
import LensStockModal from '../components/LensStockModal'
import MoneyInput from '../components/MoneyInput'
import { focusInvalidField } from '../lib/fieldValidation'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/ConfirmDialog'
import { formatNumber, formatVND } from '../lib/format'
import MissingDegreesModal from '../components/MissingDegreesModal'
import { commitLensPowerInput, type LensPowerSignMode } from '../lib/lensPowerInput'
import { foldText, hasWords, searchWords } from '../../../shared/searchText'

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
  lensType: 'single' | 'multi'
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
  description: '',
  lensType: 'single'
}

function toPayload(f: FormState): Record<string, unknown> {
  return {
    name: f.name.trim(),
    sku: f.sku.trim() || null,
    brandId: f.brandId ? Number(f.brandId) : null,
    categoryId: f.categoryId ? Number(f.categoryId) : null,
    supplierId: f.supplierId ? Number(f.supplierId) : null,
    gender: f.gender || null,
    costPrice: f.costPrice.trim() || 0,
    salePrice: f.salePrice.trim() || 0,
    quantity: f.quantity.trim() || 0,
    minQuantity: f.minQuantity.trim() || 0,
    color: f.color.trim() || null,
    size: f.size.trim() || null,
    description: f.description.trim() || null
  }
}

const PRICE_RANGES = [
  { label: 'Mọi mức giá', min: 0, max: Infinity },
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
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [review,setReview]=useState<({product:Record<string,unknown>;token:string;issueId:string})|null>(null)
  const [reviewReason,setReviewReason]=useState(''),[reviewEvidence,setReviewEvidence]=useState(''),[reviewConfirm,setReviewConfirm]=useState(false)
  const openedReview=useRef('')
  const entryForm=useRef<HTMLDivElement>(null)
  const reviewRequest=useRef(0),[reviewLoading,setReviewLoading]=useState(false)
  const [saving, setSaving] = useState(false)
  const [searchParams] = useSearchParams()
  const [q, setQ] = useState(searchParams.get('q') ?? '')
  const [lowOnly, setLowOnly] = useState(searchParams.get('low') === '1')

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
  const [degIds, setDegIds] = useState<number[] | null>(null)
  // Tròng: danh sách sản phẩm đang thiếu số độ (dùng cho nút "Sắp hết hàng")
  const [trongMissingIds, setTrongMissingIds] = useState<number[]>([])
  const [missingModal, setMissingModal] = useState<{ id: number; name: string; lensType: string | null } | null>(null)
  const toast = useToast()
  const ask = useConfirm()

  async function load(): Promise<void> {
    setLoading(true)
    try {
    const [p, b, c, s, shop] = await Promise.all([
      window.api.products.list(),
      window.api.brands.list(),
      window.api.categories.list(),
      window.api.suppliers.list(),
      window.api.settings.all()
    ])
    if (shop.lowStockThreshold != null && Number.isFinite(Number(shop.lowStockThreshold))) setThreshold(Number(shop.lowStockThreshold))
    setRows(p)
    setBrands(b)
    setCategories(c)
    setSuppliers(s)
    setFailed(false)
    } catch (error) { setFailed(true); toast.error('Chưa tải được sản phẩm', error instanceof Error ? error.message : String(error)) }
    finally { setLoading(false) }
  }

  async function loadTrongMissing(): Promise<void> {
    try { setTrongMissingIds(await window.api.lens.productsWithMissingDegrees()) }
    catch (error) { toast.error('Chưa tải được số độ thiếu', error instanceof Error ? error.message : String(error)) }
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

  // Bỏ dấu một lần mỗi khi nạp danh sách; gõ "gong nhua" vẫn ra "Gọng nhựa".
  const searchable = useMemo(
    () => new Map(rows.map((r) => [r.id, foldText([r.name, r.sku, r.aliases, r.brandName, r.supplierName].filter(Boolean).join('\n'))])),
    [rows]
  )
  const filtered = useMemo(() => {
    const words = searchWords(q)
    const missing = new Set(trongMissingIds)
    const degrees = degIds && new Set(degIds)
    let list = rows.filter((r) => {
      const isTrong = (r.categoryGroup ?? '') === 'Tròng'
      if (kindTab === 'trong' && !isTrong) return false
      if (kindTab === 'gong' && isTrong) return false
      if (lowOnly) {
        if (kindTab === 'trong') {
          if (!missing.has(r.id)) return false
        } else if (r.stock > threshold) return false
      }
      if (companyFilter && String(r.supplierId) !== companyFilter) return false
      if (brandFilter && String(r.brandId) !== brandFilter) return false
      if (groupFilter && (r.categoryGroup ?? '') !== groupFilter) return false
      if (materialFilter && (r.material ?? '') !== materialFilter) return false
      if (kindTab === 'trong' && degrees && !degrees.has(r.id)) return false
      const pr = PRICE_RANGES[priceRange]
      if (r.salePrice < pr.min || r.salePrice >= pr.max) return false
      return !words.length || hasWords(searchable.get(r.id) ?? '', words)
    })
    if (sort === 'price-asc') list = [...list].sort((a, b) => a.salePrice - b.salePrice)
    else if (sort === 'price-desc') list = [...list].sort((a, b) => b.salePrice - a.salePrice)
    return list
  }, [rows, searchable, q, lowOnly, threshold, trongMissingIds, companyFilter, brandFilter, groupFilter, materialFilter, priceRange, sort, kindTab, degIds])
  const tabTotal = useMemo(() => rows.filter((r) => (r.categoryGroup === 'Tròng') === (kindTab === 'trong')).length, [rows, kindTab])

  const trongMaterials = useMemo(
    () => Array.from(new Set(rows.filter((r) => r.categoryGroup === 'Tròng').map((r) => r.material).filter(Boolean))) as string[],
    [rows]
  )

  const lowCount = useMemo(
    () => (kindTab === 'trong' ? trongMissingIds.length : rows.filter((r) => r.categoryGroup !== 'Tròng' && r.stock <= threshold).length),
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
    // Bỏ phần đối chiếu còn lại của lần sửa trước, nếu không sẽ không lưu được sản phẩm mới.
    reviewRequest.current++
    setReviewLoading(false)
    setReview(null)
    setReviewReason('')
    setReviewEvidence('')
    setEditId(null)
    setEditIsTrong(false)
    const trongCategory = categories.find((c) => c.group_name === 'Tròng')
    setForm({ ...EMPTY, categoryId: kindTab === 'trong' && trongCategory ? String(trongCategory.id) : '' })
    setOpen(true)
  }

  // Tròng quản lý tồn theo số độ, nên lúc tạo chỉ hỏi kiểu tròng rồi mở bảng số độ.
  const newIsTrong = !editId && categories.find((c) => String(c.id) === form.categoryId)?.group_name === 'Tròng'

  function openEdit(r: ProductRow): void {
    reviewRequest.current++;setReviewLoading(false)
    setReview(null);setReviewReason('');setReviewEvidence('')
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
      description: r.description ?? '',
      costPrice: String(r.costPrice ?? 0),
      salePrice: String(r.salePrice ?? 0),
      quantity: String(r.stock ?? 0)
    })
    setOpen(true)
  }

  useEffect(()=>{
    const target=Number(searchParams.get('edit')),issueId=searchParams.get('review')??''
    if(!Number.isSafeInteger(target) || target<1 || !issueId || loading)return
    const key=target+':'+issueId
    if(openedReview.current===key)return
    const product=rows.find(row=>row.id===target)
    if(!product)return
    openedReview.current=key
    openEdit(product)
    const request=reviewRequest.current;setReviewLoading(true)
    window.api.products.review(target).then(value=>{if(request===reviewRequest.current)setReview({...value,issueId})}).catch(error=>{if(request===reviewRequest.current){setOpen(false);toast.error('Chưa mở được đối chiếu',String(error))}}).finally(()=>{if(request===reviewRequest.current)setReviewLoading(false)})
  },[rows,loading,searchParams])

  async function save(confirmed=false): Promise<void> {
    if (!form.name.trim() || saving || reviewLoading) return
    if(focusInvalidField(entryForm.current)){toast.error('Kiểm tra ô đang báo lỗi trước khi lưu');return}
    if(review){if(reviewReason.trim().length<3){toast.error('Ghi lý do đối chiếu trước khi lưu');return}if(!confirmed){setReviewConfirm(true);return}}
    setSaving(true)
    try {
      if (editId) {
        await window.api.products.update(editId, { ...toPayload(form),
          review:review?{token:review.token,issueId:review.issueId,reason:reviewReason,evidence:reviewEvidence}:undefined,
          stockAdjustment: !editIsTrong ? { newQty: form.quantity.trim(), expectedQty: editStock } : undefined })
        toast.success('Đã cập nhật sản phẩm', form.name)
      } else {
        const created = await window.api.products.create({
          ...toPayload(form),
          ...(newIsTrong ? { lensType: form.lensType, quantity: 0, minQuantity: 0 } : {})
        })
        if (!created || 'error' in created) throw new Error(created && 'error' in created ? String(created.error) : 'Máy chủ chưa xác nhận sản phẩm mới')
        if (newIsTrong) {
          toast.success('Đã thêm tròng', 'Nhập số lượng theo từng độ')
          setLensProduct({ id: created.id, name: form.name.trim(), lensType: form.lensType })
        } else toast.success('Đã thêm sản phẩm', form.name)
      }
      setOpen(false)
      setReviewConfirm(false)
      await load()
    } catch (error) { toast.error('Chưa lưu được sản phẩm', error instanceof Error ? error.message : String(error)) }
    finally {
      setSaving(false)
    }
  }

  async function remove(r: ProductRow): Promise<void> {
    if (!(await ask({ title: 'Xóa sản phẩm', text: `Xóa “${r.name}”? Có thể hoàn tác ngay sau đó.`, action: 'Xóa', danger: true }))) return
    try {
      const res = await window.api.products.remove(r.id)
      if (!res?.ok) throw new Error('Máy chủ chưa xác nhận xóa sản phẩm')
      await load()
      toast.notify(`Đã xóa "${r.name}"`, {
        type: 'info',
        action: {
          label: 'Hoàn tác',
          onClick: async () => {
            try {
              await window.api.products.restore(r.id)
              await load()
              toast.success('Đã khôi phục sản phẩm', r.name)
            } catch (error) { toast.error('Chưa khôi phục được sản phẩm', error instanceof Error ? error.message : String(error)) }
          }
        }
      })
    } catch (error) { toast.error('Chưa xóa được sản phẩm', error instanceof Error ? error.message : String(error)) }
  }

  const columns: Column<ProductRow>[] = [
    {
      key: 'name',
      header: 'Sản phẩm',
      render: (r) => (
        <div className="min-w-[12rem]">
          <p className="font-semibold text-white">{r.name}</p>
          {r.brandName && r.brandName.trim().toLowerCase() !== r.name.trim().toLowerCase() && <p className="text-sm text-slate-300">{r.brandName}</p>}
        </div>
      )
    },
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
        <RowActions subject={`sản phẩm ${r.name}`} disabled={saving} onEdit={() => openEdit(r)} onRemove={() => remove(r)}>
          {kindTab === 'trong' && (
            <button
              onClick={() => setMissingModal({ id: r.id, name: r.name, lensType: r.lensType })}
              className="btn-row border-accent-400/30 bg-accent-500/10 text-accent-300 hover:bg-accent-500/20"
              title="Xem các độ đang thiếu"
             >
              Thiếu độ
            </button>
          )}
          {kindTab === 'trong' && (
            <button
              onClick={() => setLensProduct({ id: r.id, name: r.name, lensType: r.lensType })}
              className="btn-row border-accent-400/30 bg-accent-500/10 text-accent-300 hover:bg-accent-500/20"
            >
              Số độ
            </button>
          )}
        </RowActions>
      )
    }
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
            className={`min-h-[44px] rounded-lg px-4 text-base font-semibold transition ${
              kindTab === k ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-base text-slate-300">
        {failed && !tabTotal ? '' : `${filtered.length === tabTotal ? formatNumber(tabTotal) : `${formatNumber(filtered.length)} / ${formatNumber(tabTotal)}`} sản phẩm`}
      </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input w-80 pl-9"
              placeholder="Tìm tên, mã, hãng, công ty..."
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
            {kindTab === 'trong' ? 'Thiếu số độ' : `Sắp hết hàng (≤${threshold})`} · {failed && !tabTotal ? '—' : lowCount}
          </button>
        </div>
        <button onClick={openCreate} className="btn-primary">
          <Plus className="h-4 w-4" /> Thêm sản phẩm
        </button>
      </div>

      {kindTab === 'trong' && <p className="text-sm text-slate-300">Muốn đổi số lượng từng độ/mắt của tròng, bấm nút “Số độ” ở cuối dòng.</p>}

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
              <option value="">Mọi công ty</option>
              {suppliers
                .filter((s) => s.id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.is_official ? '★ ' : ''}
                    {s.name}
                  </option>
                ))}
            </select>
            <select className="input w-48" value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
              <option value="">Mọi thương hiệu</option>
              {brandOptions.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select className="input w-40" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
              <option value="">Mọi loại</option>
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
              <option value="">Mọi chiết suất</option>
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
              aria-label="Lọc độ cận hoặc viễn"
                            placeholder="Cận/Viễn"
              value={degSph}
              onChange={(e) => setDegSph(e.target.value)}
              {...powerInputHandlers(degSph, setDegSph)}
              title="Lọc theo độ Cận (âm) hoặc Viễn (dương) cụ thể"
            />
            <input
              className="input w-28"
              aria-label="Lọc độ loạn"
                            placeholder="Loạn"
              value={degCyl}
              onChange={(e) => setDegCyl(e.target.value)}
              {...powerInputHandlers(degCyl, setDegCyl, 'negative')}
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
          className="input w-48"
          value={sort}
          onChange={(e) => setSort(e.target.value as 'none' | 'price-asc' | 'price-desc')}
        >
          <option value="none">Mới nhất trước</option>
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
            className="btn-ghost"
          >
            Bỏ lọc
          </button>
        )}
      </div>

      <DataTable columns={columns} rows={filtered} loading={loading} rowKey={(r) => r.id} empty={tabTotal ? 'Không có sản phẩm phù hợp' : 'Chưa có sản phẩm nào'} onRetry={failed && !tabTotal ? load : undefined} />

      <Modal
        open={open}
        busy={saving}
        title={editId ? 'Sửa sản phẩm' : 'Thêm sản phẩm'}
        onClose={() => setOpen(false)}
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-ghost" onClick={() => setOpen(false)}>
              Hủy
            </button>
            <button className="btn-primary" onClick={()=>void save()} disabled={saving || reviewLoading || !form.name.trim()}>
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </>
        }
      >
        <div ref={entryForm} className="grid grid-cols-2 gap-4">
          {review && <div className="col-span-full space-y-2 rounded-xl border border-amber-300/30 bg-amber-500/10 p-3"><p className="text-sm text-amber-100">Đang đối chiếu: {review.issueId}. Giá trị hiện tại được kiểm tra lại khi lưu.</p><label className="block"><span className="label">Lý do sửa *</span><input className="input" aria-label="Lý do đối chiếu sản phẩm" maxLength={2000} value={reviewReason} onChange={e=>setReviewReason(e.target.value)}/></label><label className="block"><span className="label">Nguồn / chứng cứ</span><input className="input" aria-label="Nguồn đối chiếu sản phẩm" maxLength={2000} value={reviewEvidence} onChange={e=>setReviewEvidence(e.target.value)} placeholder="Phiếu gốc, mã mẫu, xác nhận của chủ cửa hàng..."/></label></div>}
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
            <CategoryPicker categories={categories} value={form.categoryId} onChange={categoryId => setForm(current => ({ ...current,categoryId }))} />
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
            <MoneyInput className="input" aria-label="Giá vốn sản phẩm" warnSmall referencePrice={rows.find(row=>row.id===editId)?.costPrice??Number(review?.product.cost_price)} value={form.costPrice} onValue={(n) => setForm({ ...form, costPrice: String(n) })} />
          </div>
          <div>
            <label className="label">Giá bán (₫)</label>
            <MoneyInput className="input" aria-label="Giá bán sản phẩm" warnSmall referencePrice={rows.find(row=>row.id===editId)?.salePrice??Number(review?.product.sale_price)} value={form.salePrice} onValue={(n) => setForm({ ...form, salePrice: String(n) })} />
          </div>

          {newIsTrong && (
            <div className="col-span-2">
              <p className="label">Kiểu tròng</p>
              <div className="inline-flex gap-1 rounded-lg bg-white/5 p-1">
                {([['single', 'Đơn tròng'], ['multi', 'Đa tròng']] as const).map(([type, label]) => (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={form.lensType === type}
                    onClick={() => setForm({ ...form, lensType: type })}
                    className={`min-h-[44px] rounded-md px-4 text-base font-semibold transition ${
                      form.lensType === type ? 'bg-brand-500/30 text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-sm text-slate-300">Lưu xong sẽ mở bảng số độ để nhập số lượng.</p>
            </div>
          )}

          {!editId && !newIsTrong && (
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
          <p className="mt-3 text-sm text-slate-300">
            Giảm tồn kho sẽ tạo một phiếu điều chỉnh trong mục <b>Xuất kho</b>.
          </p>
        )}
        {editId && editIsTrong && (
          <p className="mt-3 text-sm text-slate-300">Sửa số lượng tròng bằng nút “Số độ” ở danh sách.</p>
        )}
      </Modal>

      <Modal open={reviewConfirm} title="Xem trước thay đổi sản phẩm" busy={saving} onClose={()=>setReviewConfirm(false)} footer={<><button className="btn-ghost" onClick={()=>setReviewConfirm(false)} disabled={saving}>Quay lại sửa</button><button className="btn-primary" onClick={()=>void save(true)} disabled={saving}>Xác nhận lưu thay đổi</button></>}>
        <table className="w-full text-left text-sm"><thead><tr><th>Thông tin</th><th>Đang có</th><th>Sau sửa</th></tr></thead><tbody>{[
          ['Tên',String(review?.product.name??''),form.name],['Mã',String(review?.product.sku??''),form.sku],
          ['Loại kính',categories.find(x=>x.id===review?.product.category_id)?.name??'Chưa có',categories.find(x=>String(x.id)===form.categoryId)?.name??'Chưa chọn'],
          ['Nhà cung cấp',suppliers.find(x=>x.id===review?.product.supplier_id)?.name??'Chưa có',suppliers.find(x=>String(x.id)===form.supplierId)?.name??'Chưa chọn'],
          ['Giá vốn',formatVND(Number(review?.product.cost_price??0)),formatVND(Number(form.costPrice))],['Giá bán',formatVND(Number(review?.product.sale_price??0)),formatVND(Number(form.salePrice))],
          ...(!editIsTrong ? [['Tồn',String(editStock),form.quantity]]:[])
        ].map(([label,before,after])=><tr key={label} className={`border-t border-white/10 ${before!==after?'text-amber-100':'text-slate-400'}`}><td className="py-2">{label}</td><td>{before||'—'}</td><td>{after||'—'}</td></tr>)}</tbody></table>
        <p className="mt-3 text-sm text-slate-300">Lý do: {reviewReason}<br/>Nguồn: {reviewEvidence||'Chủ cửa hàng xác nhận trực tiếp'}. Thay đổi và giá trị trước/sau được ghi nhật ký. Sau khi lưu, mở lại Kiểm tra dữ liệu để đối chiếu.</p>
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
