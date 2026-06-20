import { useEffect, useState } from 'react'
import { Plus, Pencil, Trash2, Truck, Tag } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import Modal from '../components/Modal'

/* ------------------------------- Suppliers ------------------------------- */

type SupForm = { name: string; phone: string; address: string; note: string; isOfficial: boolean }
const SUP_EMPTY: SupForm = { name: '', phone: '', address: '', note: '', isOfficial: false }

function SuppliersTab(): JSX.Element {
  const [rows, setRows] = useState<SupplierRow[]>([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState<SupForm>(SUP_EMPTY)
  const [saving, setSaving] = useState(false)

  async function load(): Promise<void> {
    setLoading(true)
    setRows(await window.api.suppliers.list())
    setLoading(false)
  }
  useEffect(() => {
    load()
  }, [])

  async function save(): Promise<void> {
    if (!form.name.trim()) return
    setSaving(true)
    try {
      if (editId) await window.api.suppliers.update(editId, form)
      else await window.api.suppliers.create(form)
      setOpen(false)
      await load()
    } finally {
      setSaving(false)
    }
  }

  async function remove(r: SupplierRow): Promise<void> {
    if (!confirm(`Xóa nhà cung cấp "${r.name}"?`)) return
    await window.api.suppliers.remove(r.id)
    await load()
  }

  const columns: Column<SupplierRow>[] = [
    { key: 'name', header: 'Tên công ty', render: (r) => <span className="font-medium text-white">{r.name}</span> },
    { key: 'phone', header: 'Điện thoại', render: (r) => r.phone || '—' },
    { key: 'address', header: 'Địa chỉ', render: (r) => r.address || '—' },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-2">
          <button
            onClick={() => {
              setEditId(r.id)
              setForm({
                name: r.name,
                phone: r.phone ?? '',
                address: r.address ?? '',
                note: r.note ?? '',
                isOfficial: !!r.is_official
              })
              setOpen(true)
            }}
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button onClick={() => remove(r)} className="rounded-lg p-2 text-rose-300 hover:bg-rose-500/15">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )
    }
  ]

  const official = rows.filter((r) => r.is_official)
  const others = rows.filter((r) => !r.is_official)

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-400">
          {rows.length} công ty · <span className="text-brand-200">{official.length} chính</span> · {others.length} khác
        </p>
        <button
          onClick={() => {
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
          <span className="rounded-full bg-brand-500/20 px-2.5 py-1 text-xs font-semibold text-brand-100">★ Công ty chính</span>
          <span className="text-xs text-slate-500">Đối tác hợp tác chính thức</span>
        </div>
        <DataTable columns={columns} rows={official} loading={loading} rowKey={(r) => r.id} empty="Chưa có công ty chính" />
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2">
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-slate-200">Công ty khác</span>
          <span className="text-xs text-slate-500">Hàng tồn / nhà cung cấp vãng lai</span>
        </div>
        <DataTable columns={columns} rows={others} loading={loading} rowKey={(r) => r.id} empty="Chưa có công ty khác" />
      </div>

      <Modal
        open={open}
        title={editId ? 'Sửa nhà cung cấp' : 'Thêm nhà cung cấp'}
        onClose={() => setOpen(false)}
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
        <div className="space-y-4">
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
        </div>
      </Modal>
    </div>
  )
}

/* -------------------------------- Brands -------------------------------- */

type BrandForm = { name: string; supplierId: string }
const BRAND_EMPTY: BrandForm = { name: '', supplierId: '' }

function BrandsTab(): JSX.Element {
  const [rows, setRows] = useState<BrandRow[]>([])
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState<BrandForm>(BRAND_EMPTY)
  const [saving, setSaving] = useState(false)

  async function load(): Promise<void> {
    setLoading(true)
    const [b, s] = await Promise.all([window.api.brands.list(), window.api.suppliers.list()])
    setRows(b)
    setSuppliers(s)
    setLoading(false)
  }
  useEffect(() => {
    load()
  }, [])

  async function save(): Promise<void> {
    if (!form.name.trim()) return
    setSaving(true)
    try {
      const payload = { name: form.name, supplierId: form.supplierId ? Number(form.supplierId) : null }
      if (editId) await window.api.brands.update(editId, payload)
      else await window.api.brands.create(payload)
      setOpen(false)
      await load()
    } finally {
      setSaving(false)
    }
  }

  async function remove(r: BrandRow): Promise<void> {
    if (!confirm(`Xóa thương hiệu "${r.name}"?`)) return
    await window.api.brands.remove(r.id)
    await load()
  }

  const columns: Column<BrandRow>[] = [
    { key: 'name', header: 'Thương hiệu', render: (r) => <span className="font-medium text-white">{r.name}</span> },
    { key: 'supplierName', header: 'Nhà cung cấp', render: (r) => r.supplierName || '—' },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-2">
          <button
            onClick={() => {
              setEditId(r.id)
              setForm({ name: r.name, supplierId: r.supplierId ? String(r.supplierId) : '' })
              setOpen(true)
            }}
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
          >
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
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-400">{rows.length} thương hiệu</p>
        <button
          onClick={() => {
            setEditId(null)
            setForm(BRAND_EMPTY)
            setOpen(true)
          }}
          className="btn-primary"
        >
          <Plus className="h-4 w-4" /> Thêm thương hiệu
        </button>
      </div>
      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Chưa có thương hiệu nào" />

      <Modal
        open={open}
        title={editId ? 'Sửa thương hiệu' : 'Thêm thương hiệu'}
        onClose={() => setOpen(false)}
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
        <div className="space-y-4">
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
        </div>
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
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === 'suppliers' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Truck className="h-4 w-4" /> Nhà cung cấp
        </button>
        <button
          onClick={() => setTab('brands')}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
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
