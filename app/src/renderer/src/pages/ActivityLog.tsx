import { useEffect, useState } from 'react'
import { History, Package, Boxes, Receipt, PackagePlus } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import { formatDate } from '../lib/format'

const ENTITY_LABEL: Record<string, { label: string; icon: typeof Package; cls: string }> = {
  product: { label: 'Sản phẩm', icon: Package, cls: 'bg-brand-500/20 text-brand-100' },
  inventory: { label: 'Tồn kho', icon: Boxes, cls: 'bg-amber-500/20 text-amber-200' },
  invoice: { label: 'Hóa đơn', icon: Receipt, cls: 'bg-rose-500/20 text-rose-200' },
  stock_in: { label: 'Nhập kho', icon: PackagePlus, cls: 'bg-emerald-500/20 text-emerald-200' }
}

const ACTION_LABEL: Record<string, string> = {
  create: 'Tạo mới',
  update: 'Sửa',
  delete: 'Xóa',
  adjust: 'Điều chỉnh'
}

function fieldLabel(f: string | null): string {
  const map: Record<string, string> = {
    quantity: 'Số lượng',
    sale_price: 'Giá bán',
    cost_price: 'Giá nhập',
    name: 'Tên',
    sku: 'Mã SP'
  }
  return f ? (map[f] ?? f) : ''
}

export default function ActivityLog(): JSX.Element {
  const [rows, setRows] = useState<ActivityLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [entityType, setEntityType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [keyword, setKeyword] = useState('')

  async function load(): Promise<void> {
    setLoading(true)
    setRows(
      await window.api.activity.list({
        entityType: entityType || undefined,
        from: from || undefined,
        to: to || undefined,
        keyword: keyword || undefined
      })
    )
    setLoading(false)
  }

  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType, from, to, keyword])

  const columns: Column<ActivityLogRow>[] = [
    { key: 'created_at', header: 'Thời gian', render: (r) => formatDate(r.created_at) },
    {
      key: 'entity_type',
      header: 'Loại',
      render: (r) => {
        const e = ENTITY_LABEL[r.entity_type] ?? { label: r.entity_type, icon: History, cls: 'bg-white/10 text-slate-200' }
        return <span className={`rounded-full px-2 py-0.5 text-xs ${e.cls}`}>{e.label}</span>
      }
    },
    { key: 'action', header: 'Hành động', render: (r) => ACTION_LABEL[r.action] ?? r.action },
    { key: 'entity_name', header: 'Đối tượng', render: (r) => <span className="font-medium text-white">{r.entity_name || '—'}</span> },
    { key: 'field', header: 'Trường', render: (r) => fieldLabel(r.field) },
    {
      key: 'change',
      header: 'Thay đổi',
      render: (r) =>
        r.old_value != null || r.new_value != null ? (
          <span className="text-sm">
            <span className="text-rose-300 line-through">{r.old_value ?? '—'}</span>
            <span className="mx-1.5 text-slate-500">→</span>
            <span className="text-emerald-300">{r.new_value ?? '—'}</span>
          </span>
        ) : (
          <span className="text-xs text-slate-500">{r.note || '—'}</span>
        )
    },
    {
      key: 'note',
      header: 'Chi tiết',
      render: (r) => <span className="text-xs text-slate-400">{r.note || '—'}</span>
    }
  ]

  return (
    <div className="space-y-4">
      <div className="glass-card flex flex-wrap items-end gap-3 p-4">
        <div>
          <label className="label">Loại</label>
          <select className="input w-40" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
            <option value="">Tất cả</option>
            <option value="product">Sản phẩm</option>
            <option value="inventory">Tồn kho</option>
            <option value="invoice">Hóa đơn</option>
            <option value="stock_in">Nhập kho</option>
          </select>
        </div>
        <div>
          <label className="label">Từ ngày</label>
          <input type="date" className="input w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label">Đến ngày</label>
          <input type="date" className="input w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex-1 min-w-[180px]">
          <label className="label">Tìm kiếm</label>
          <input className="input" placeholder="Tên sản phẩm, mã đơn..." value={keyword} onChange={(e) => setKeyword(e.target.value)} />
        </div>
        <p className="text-sm text-slate-400">{rows.length} thay đổi</p>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Chưa có lịch sử thay đổi nào" />
    </div>
  )
}
