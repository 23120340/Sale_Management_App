import { useEffect, useMemo, useState } from 'react'
import { Boxes, Download, Eye, History, Package, PackagePlus, Receipt, RefreshCw, Search } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import Modal from '../components/Modal'
import { useToast } from '../components/Toast'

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

const FIELD_MAP: Record<string, string> = {
  quantity: 'Số lượng',
  sale_price: 'Giá bán',
  cost_price: 'Giá nhập',
  name: 'Tên',
  sku: 'Mã SP',
  material: 'Loại/chất liệu',
  gender: 'Giới tính'
}

function fieldLabel(f: string | null): string {
  return f ? (FIELD_MAP[f] ?? f) : ''
}

function dateTime(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return value
  return d.toLocaleString('vi-VN')
}

function deltaText(row: ActivityLogRow): string {
  const oldN = Number(row.old_value)
  const newN = Number(row.new_value)
  if (!Number.isFinite(oldN) || !Number.isFinite(newN)) return ''
  const delta = newN - oldN
  if (delta === 0) return '0'
  return `${delta > 0 ? '+' : ''}${delta.toLocaleString('vi-VN')}`
}

export default function ActivityLog(): JSX.Element {
  const toast = useToast()
  const [rows, setRows] = useState<ActivityLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [entityType, setEntityType] = useState('')
  const [action, setAction] = useState('')
  const [field, setField] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [keyword, setKeyword] = useState('')
  const [limit, setLimit] = useState(500)
  const [selected, setSelected] = useState<ActivityLogRow | null>(null)

  async function load(): Promise<void> {
    setLoading(true)
    try {
      setRows(
        await window.api.activity.list({
          entityType: entityType || undefined,
          action: action || undefined,
          field: field || undefined,
          from: from || undefined,
          to: to || undefined,
          keyword: keyword || undefined,
          limit
        })
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType, action, field, from, to, keyword, limit])

  const stats = useMemo(() => {
    return rows.reduce(
      (acc, row) => {
        acc.total += 1
        if (row.entity_type === 'stock_in') acc.stockIn += 1
        if (row.field === 'quantity') acc.quantity += 1
        return acc
      },
      { total: 0, stockIn: 0, quantity: 0 }
    )
  }, [rows])

  async function exportRows(): Promise<void> {
    const res = await window.api.system.exportExcel({
      defaultName: `lich-su-hoat-dong-${new Date().toISOString().slice(0, 10)}`,
      sheets: [
        {
          name: 'Lich su',
          rows: rows.map((row) => ({
            thoi_gian: row.created_at,
            loai: ENTITY_LABEL[row.entity_type]?.label ?? row.entity_type,
            hanh_dong: ACTION_LABEL[row.action] ?? row.action,
            doi_tuong: row.entity_name,
            truong: fieldLabel(row.field),
            truoc: row.old_value,
            sau: row.new_value,
            chenh_lech: deltaText(row),
            ghi_chu: row.note
          }))
        }
      ]
    })
    if (res.ok) toast.success('Đã xuất lịch sử hoạt động', res.path)
  }

  const columns: Column<ActivityLogRow>[] = [
    { key: 'created_at', header: 'Thời gian', render: (r) => dateTime(r.created_at) },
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
    { key: 'field', header: 'Trường', render: (r) => fieldLabel(r.field) || '—' },
    {
      key: 'change',
      header: 'Thay đổi',
      render: (r) =>
        r.old_value != null || r.new_value != null ? (
          <span className="text-sm">
            <span className="text-rose-300 line-through">{r.old_value ?? '—'}</span>
            <span className="mx-1.5 text-slate-500">→</span>
            <span className="text-emerald-300">{r.new_value ?? '—'}</span>
            {deltaText(r) && <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-xs text-slate-200">{deltaText(r)}</span>}
          </span>
        ) : (
          <span className="text-xs text-slate-500">{r.note || '—'}</span>
        )
    },
    {
      key: 'note',
      header: 'Chi tiết',
      render: (r) => <span className="line-clamp-2 text-xs text-slate-400">{r.note || '—'}</span>
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <button className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white" onClick={() => setSelected(r)} title="Xem chi tiết">
          <Eye className="h-4 w-4" />
        </button>
      )
    }
  ]

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="glass-card p-4">
          <p className="text-xs text-slate-500">Kết quả đang xem</p>
          <p className="mt-1 text-2xl font-semibold text-white">{stats.total.toLocaleString('vi-VN')}</p>
        </div>
        <div className="glass-card p-4">
          <p className="text-xs text-slate-500">Liên quan nhập kho</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-200">{stats.stockIn.toLocaleString('vi-VN')}</p>
        </div>
        <div className="glass-card p-4">
          <p className="text-xs text-slate-500">Thay đổi số lượng</p>
          <p className="mt-1 text-2xl font-semibold text-brand-200">{stats.quantity.toLocaleString('vi-VN')}</p>
        </div>
      </div>

      <div className="glass-card p-4">
        <div className="grid gap-3 xl:grid-cols-7">
          <div>
            <label className="label">Loại</label>
            <select className="input" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
              <option value="">Tất cả</option>
              <option value="stock_in">Nhập kho</option>
              <option value="inventory">Tồn kho</option>
              <option value="invoice">Hóa đơn</option>
              <option value="product">Sản phẩm</option>
            </select>
          </div>
          <div>
            <label className="label">Hành động</label>
            <select className="input" value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">Tất cả</option>
              <option value="create">Tạo mới</option>
              <option value="update">Sửa</option>
              <option value="adjust">Điều chỉnh</option>
              <option value="delete">Xóa</option>
            </select>
          </div>
          <div>
            <label className="label">Trường</label>
            <select className="input" value={field} onChange={(e) => setField(e.target.value)}>
              <option value="">Tất cả</option>
              <option value="quantity">Số lượng</option>
              <option value="cost_price">Giá nhập</option>
              <option value="sale_price">Giá bán</option>
              <option value="name">Tên</option>
              <option value="sku">Mã SP</option>
            </select>
          </div>
          <div>
            <label className="label">Từ ngày</label>
            <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label className="label">Đến ngày</label>
            <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div>
            <label className="label">Số dòng</label>
            <select className="input" value={limit} onChange={(e) => setLimit(Number(e.target.value) || 500)}>
              <option value={200}>200</option>
              <option value={500}>500</option>
              <option value={1000}>1000</option>
              <option value={2000}>2000</option>
            </select>
          </div>
          <div>
            <label className="label">Tìm kiếm</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input className="input pl-9" placeholder="Tên, mã phiếu, ghi chú..." value={keyword} onChange={(e) => setKeyword(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button className="btn-ghost" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Tải lại
          </button>
          <button className="btn-primary" onClick={exportRows} disabled={loading || rows.length === 0}>
            <Download className="h-4 w-4" /> Xuất Excel
          </button>
        </div>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Chưa có lịch sử thay đổi nào" />

      <Modal open={!!selected} title="Chi tiết hoạt động" onClose={() => setSelected(null)}>
        {selected && (
          <div className="space-y-3 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg bg-white/[0.03] p-3">
                <p className="text-xs text-slate-500">Thời gian</p>
                <p className="mt-1 text-slate-100">{dateTime(selected.created_at)}</p>
              </div>
              <div className="rounded-lg bg-white/[0.03] p-3">
                <p className="text-xs text-slate-500">Đối tượng</p>
                <p className="mt-1 text-slate-100">{selected.entity_name || '—'}</p>
              </div>
              <div className="rounded-lg bg-white/[0.03] p-3">
                <p className="text-xs text-slate-500">Loại / hành động</p>
                <p className="mt-1 text-slate-100">
                  {ENTITY_LABEL[selected.entity_type]?.label ?? selected.entity_type} · {ACTION_LABEL[selected.action] ?? selected.action}
                </p>
              </div>
              <div className="rounded-lg bg-white/[0.03] p-3">
                <p className="text-xs text-slate-500">Trường thay đổi</p>
                <p className="mt-1 text-slate-100">{fieldLabel(selected.field) || '—'}</p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-rose-400/20 bg-rose-500/10 p-3">
                <p className="text-xs text-rose-200/80">Trước</p>
                <p className="mt-1 text-base font-semibold text-rose-100">{selected.old_value ?? '—'}</p>
              </div>
              <div className="rounded-lg border border-emerald-400/20 bg-emerald-500/10 p-3">
                <p className="text-xs text-emerald-200/80">Sau</p>
                <p className="mt-1 text-base font-semibold text-emerald-100">{selected.new_value ?? '—'}</p>
              </div>
              <div className="rounded-lg border border-brand-400/20 bg-brand-500/10 p-3">
                <p className="text-xs text-brand-200/80">Chênh lệch</p>
                <p className="mt-1 text-base font-semibold text-brand-100">{deltaText(selected) || '—'}</p>
              </div>
            </div>

            <div className="rounded-lg bg-white/[0.03] p-3">
              <p className="text-xs text-slate-500">Ghi chú chi tiết</p>
              <p className="mt-2 whitespace-pre-wrap text-slate-200">{selected.note || '—'}</p>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
