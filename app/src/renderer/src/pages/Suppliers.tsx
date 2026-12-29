import { useEffect, useRef, useState } from 'react'
import { Plus, Truck, Tag } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import Modal from '../components/Modal'
import RowActions from '../components/RowActions'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/ConfirmDialog'

function assertSaved(value: unknown): void {
  if (!value || (typeof value === 'object' && ('error' in value || ('ok' in value && value.ok === false)))) {
    throw new Error(value && typeof value === 'object' && 'error' in value ? String(value.error) : 'Không lưu được dữ liệu')
  }
}

/* ------------------------------- Suppliers ------------------------------- */

type SupForm = { name: string; phone: string; address: string; note: string; isOfficial: boolean }
const SUP_EMPTY: SupForm = { name: '', phone: '', address: '', note: '', isOfficial: false }

function SuppliersTab(): JSX.Element {
  const toast = useToast()
  const ask = useConfirm()
  const pending = useRef(false)
  const [rows, setRows] = useState<SupplierRow[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState<SupForm>(SUP_EMPTY)
  const [saving, setSaving] = useState(false)

  async function load(): Promise<void> {
    setLoading(true)
    try { setRows(await window.api.suppliers.list()); setFailed(false) }
    catch (error) { setFailed(true); toast.error('Chưa tải được nhà cung cấp', error instanceof Error ? error.message : '') }
    finally { setLoading(false) }
  }
  useEffect(() => {
    load()
  }, [])

  async function save(): Promise<void> {
    if (pending.current || !form.name.trim()) return
    pending.current = true
    setSaving(true)
    try {
      assertSaved(editId ? await window.api.suppliers.update(editId, form) : await window.api.suppliers.create(form))
      setOpen(false)
      toast.success('Đã lưu nhà cung cấp')
      await load()
    } catch (error) {
      toast.error('Không lưu được nhà cung cấp', error instanceof Error ? error.message : '')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  async function remove(r: SupplierRow): Promise<void> {
    if (pending.current) return
    if (!(await ask({ title: 'Xóa nhà cung cấp', text: `Xóa “${r.name}”?`, action: 'Xóa', danger: true }))) return
    pending.current = true
    setSaving(true)
    try {
      assertSaved(await window.api.suppliers.remove(r.id))
      toast.success('Đã xóa nhà cung cấp')
      await load()
    } catch (error) { toast.error('Không xóa được nhà cung cấp', error instanceof Error ? error.message : '') }
    finally { pending.current = false; setSaving(false) }
  }

  function openEdit(r: SupplierRow): void {
    if (pending.current) return
    setEditId(r.id)
    setForm({ name: r.name, phone: r.phone ?? '', address: r.address ?? '', note: r.note ?? '', isOfficial: !!r.is_official })
    setOpen(true)
  }

  const columns: Column<SupplierRow>[] = [
    { key: 'name', header: 'Tên công ty', render: (r) => <span className="font-semibold text-white">{r.name}</span> },
    {
      key: 'phone',
      header: 'Liên hệ',
      render: (r) => [r.phone, r.address].filter((x) => x && x.trim()).join(' · ') || <span className="text-slate-400">Chưa có</span>
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => <RowActions subject={`nhà cung cấp ${r.name}`} disabled={saving} onEdit={() => openEdit(r)} onRemove={() => remove(r)} />
    }
  ]

  const official = rows.filter((r) => r.is_official)
  const others = rows.filter((r) => !r.is_official)

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-base text-slate-300">
          {failed && !rows.length ? '' : <>{rows.length} công ty · <span className="text-brand-200">{official.length} chính</span> · {others.length} khác</>}
        </p>
        <button
          onClick={() => {
            if (pending.current) return
            setEditId(null)
            setForm(SUP_EMPTY)
            setOpen(true)
          }}
          className="btn-primary"
        >
          <Plus className="h-4 w-4" /> Thêm công ty
        </button>
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2">
          <span className="rounded-full bg-brand-500/20 px-3 py-1 text-sm font-semibold text-brand-100">★ Công ty chính</span>
        </div>
        <DataTable columns={columns} rows={official} loading={loading} rowKey={(r) => r.id} empty="Chưa có công ty chính" onRetry={failed && !rows.length ? load : undefined} />
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2">
          <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold text-slate-200">Công ty khác</span>
        </div>
        <DataTable columns={columns} rows={others} loading={loading} rowKey={(r) => r.id} empty={failed && !rows.length ? '—' : 'Chưa có công ty khác'} />
      </div>

      <Modal
        open={open}
        title={editId ? 'Sửa nhà cung cấp' : 'Thêm nhà cung cấp'}
        busy={saving}
        onClose={() => { if (!pending.current) setOpen(false) }}
        footer={
          <>
            <button disabled={saving} className="btn-ghost" onClick={() => setOpen(false)}>
              Hủy
            </button>
            <button className="btn-primary" onClick={save} disabled={saving || !form.name.trim()}>
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </>
        }
      >
        <fieldset disabled={saving} className="min-w-0 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Tên công ty *</label>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </div>
            <div>
              <label className="label">Loại công ty</label>
              <select
                className="input"
                value={form.isOfficial ? '1' : '0'}
                onChange={(e) => setForm({ ...form, isOfficial: e.target.value === '1' })}
              >
                <option value="0">Công ty khác</option>
                <option value="1">★ Công ty chính (đối tác)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Điện thoại</label>
              <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <label className="label">Địa chỉ</label>
              <input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Ghi chú</label>
            <textarea className="input min-h-[80px]" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </div>
        </fieldset>
      </Modal>
    </div>
  )
}

/* -------------------------------- Brands -------------------------------- */

type BrandForm = { name: string; supplierId: string }
const BRAND_EMPTY: BrandForm = { name: '', supplierId: '' }

function BrandsTab(): JSX.Element {
  const toast = useToast()
  const ask = useConfirm()
  const pending = useRef(false)
  const [rows, setRows] = useState<BrandRow[]>([])
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState<BrandForm>(BRAND_EMPTY)
  const [saving, setSaving] = useState(false)

  async function load(): Promise<void> {
    setLoading(true)
    try {
      const [b, s] = await Promise.all([window.api.brands.list(), window.api.suppliers.list()])
      setRows(b)
      setSuppliers(s)
      setFailed(false)
    } catch (error) { setFailed(true); toast.error('Chưa tải được thương hiệu', error instanceof Error ? error.message : '') }
    finally { setLoading(false) }
  }
  useEffect(() => {
    load()
  }, [])

  async function save(): Promise<void> {
    if (pending.current || !form.name.trim()) return
    pending.current = true
    setSaving(true)
    try {
      const payload = { name: form.name, supplierId: form.supplierId ? Number(form.supplierId) : null }
      assertSaved(editId ? await window.api.brands.update(editId, payload) : await window.api.brands.create(payload))
      setOpen(false)
      toast.success('Đã lưu thương hiệu')
      await load()
    } catch (error) {
      toast.error('Không lưu được thương hiệu', error instanceof Error ? error.message : '')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  async function remove(r: BrandRow): Promise<void> {
    if (pending.current) return
    if (!(await ask({ title: 'Xóa thương hiệu', text: `Xóa “${r.name}”?`, action: 'Xóa', danger: true }))) return
    pending.current = true
    setSaving(true)
    try {
      assertSaved(await window.api.brands.remove(r.id))
      toast.success('Đã xóa thương hiệu')
      await load()
    } catch (error) { toast.error('Không xóa được thương hiệu', error instanceof Error ? error.message : '') }
    finally { pending.current = false; setSaving(false) }
  }

  function openEdit(r: BrandRow): void {
    if (pending.current) return
    setEditId(r.id)
    setForm({ name: r.name, supplierId: r.supplierId ? String(r.supplierId) : '' })
    setOpen(true)
  }

  const columns: Column<BrandRow>[] = [
    { key: 'name', header: 'Thương hiệu', render: (r) => <span className="font-semibold text-white">{r.name}</span> },
    { key: 'supplierName', header: 'Nhà cung cấp', render: (r) => r.supplierName || '—' },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => <RowActions subject={`thương hiệu ${r.name}`} disabled={saving} onEdit={() => openEdit(r)} onRemove={() => remove(r)} />
    }
  ]


  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-base text-slate-300">{rows.length} thương hiệu</p>
        <button
          onClick={() => {
            if (pending.current) return
            setEditId(null)
            setForm(BRAND_EMPTY)
            setOpen(true)
          }}
          className="btn-primary"
        >
          <Plus className="h-4 w-4" /> Thêm thương hiệu
        </button>
      </div>
      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Chưa có thương hiệu nào" onRetry={failed ? load : undefined} />

      <Modal
        open={open}
        title={editId ? 'Sửa thương hiệu' : 'Thêm thương hiệu'}
        busy={saving}
        onClose={() => { if (!pending.current) setOpen(false) }}
        footer={
          <>
            <button disabled={saving} className="btn-ghost" onClick={() => setOpen(false)}>
              Hủy
            </button>
            <button className="btn-primary" onClick={save} disabled={saving || !form.name.trim()}>
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </>
        }
      >
        <fieldset disabled={saving} className="min-w-0 space-y-4">
          <div>
            <label className="label">Tên thương hiệu *</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </div>
          <div>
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
        </fieldset>
      </Modal>
    </div>
  )
}

/* --------------------------------- Page --------------------------------- */

export default function Suppliers(): JSX.Element {
  const [tab, setTab] = useState<'suppliers' | 'brands'>('suppliers')

  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-xl glass p-1">
        <button
          onClick={() => setTab('suppliers')}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-base font-semibold transition ${
            tab === 'suppliers' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Truck className="h-4 w-4" /> Nhà cung cấp
        </button>
        <button
          onClick={() => setTab('brands')}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-base font-semibold transition ${
            tab === 'brands' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Tag className="h-4 w-4" /> Thương hiệu
        </button>
      </div>

      {tab === 'suppliers' ? <SuppliersTab /> : <BrandsTab />}
    </div>
  )
}
