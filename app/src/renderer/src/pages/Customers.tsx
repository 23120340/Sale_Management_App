import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Pencil, Trash2, Search, Users, Glasses } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import Modal from '../components/Modal'
import UndeliveredOrders from '../components/UndeliveredOrders'
import { useToast } from '../components/Toast'
import { formatNumber } from '../lib/format'

type FormState = {
  name: string
  phone: string
  address: string
  birthday: string
  note: string
}

const EMPTY: FormState = { name: '', phone: '', address: '', birthday: '', note: '' }

export default function Customers(): JSX.Element {
  const toast = useToast()
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState<'list' | 'undelivered'>('list')
  const [rows, setRows] = useState<CustomerRow[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState(searchParams.get('q') ?? '')
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)

  async function load(keyword = ''): Promise<void> {
    setLoading(true)
    setRows(await window.api.customers.list(keyword))
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    const t = setTimeout(() => load(q), 250)
    return () => clearTimeout(t)
  }, [q])

  function openCreate(): void {
    setEditId(null)
    setForm(EMPTY)
    setOpen(true)
  }

  function openEdit(r: CustomerRow): void {
    setEditId(r.id)
    setForm({
      name: r.name,
      phone: r.phone ?? '',
      address: r.address ?? '',
      birthday: r.birthday ?? '',
      note: r.note ?? ''
    })
    setOpen(true)
  }

  async function save(): Promise<void> {
    if (!form.name.trim()) return
    setSaving(true)
    try {
      if (editId) {
        await window.api.customers.update(editId, form)
        toast.success('Đã cập nhật khách hàng', form.name)
      } else {
        await window.api.customers.create(form)
        toast.success('Đã thêm khách hàng', form.name)
      }
      setOpen(false)
      await load(q)
    } finally {
      setSaving(false)
    }
  }

  async function remove(r: CustomerRow): Promise<void> {
    if (!window.confirm(`Xóa khách hàng "${r.name}"? Bạn có thể hoàn tác ngay sau đó.`)) return
    await window.api.customers.remove(r.id)
    await load(q)
    toast.notify(`Đã xóa "${r.name}"`, {
      type: 'info',
      action: {
        label: 'Hoàn tác',
        onClick: async () => {
          await window.api.customers.create({
            name: r.name,
            phone: r.phone,
            address: r.address,
            birthday: r.birthday,
            note: r.note
          })
          await load(q)
          toast.success('Đã khôi phục khách hàng', r.name)
        }
      }
    })
  }

  const columns: Column<CustomerRow>[] = [
    { key: 'name', header: 'Khách hàng', render: (r) => <span className="font-medium text-white">{r.name}</span> },
    { key: 'phone', header: 'Điện thoại', render: (r) => r.phone || '—' },
    { key: 'address', header: 'Địa chỉ', render: (r) => r.address || '—' },
    { key: 'points', header: 'Điểm', align: 'right', render: (r) => formatNumber(r.points) },
    { key: 'note', header: 'Ghi chú', render: (r) => r.note || '—' },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-2">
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
        <button
          onClick={() => setTab('list')}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === 'list' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Users className="h-4 w-4" /> Khách hàng
        </button>
        <button
          onClick={() => setTab('undelivered')}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === 'undelivered' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Glasses className="h-4 w-4" /> Đơn kính chưa giao
        </button>
      </div>

      {tab === 'undelivered' ? (
        <UndeliveredOrders />
      ) : (
        <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            className="input w-72 pl-9"
            placeholder="Tìm theo tên hoặc SĐT..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <button onClick={openCreate} className="btn-primary">
          <Plus className="h-4 w-4" /> Thêm khách hàng
        </button>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Chưa có khách hàng nào" />

      <Modal
        open={open}
        title={editId ? 'Sửa khách hàng' : 'Thêm khách hàng'}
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
            <label className="label">Tên khách hàng *</label>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">Điện thoại</label>
              <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <label className="label">Ngày sinh</label>
              <input
                className="input"
                type="date"
                value={form.birthday}
                onChange={(e) => setForm({ ...form, birthday: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="label">Địa chỉ</label>
            <input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div>
            <label className="label">Ghi chú</label>
            <textarea className="input min-h-[70px]" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </div>
        </div>
      </Modal>
        </>
      )}
    </div>
  )
}
