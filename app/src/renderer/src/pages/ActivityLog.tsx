import { useEffect, useRef, useState } from 'react'
import { Boxes, Download, Eye, FileSpreadsheet, Glasses, History, Package, PackagePlus, Receipt, RefreshCw, Search, Settings, Users } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import Modal from '../components/Modal'
import { useToast } from '../components/Toast'
import { formatDate, formatDateTime, localISO } from '../lib/format'

const ENTITY_LABEL: Record<string, { label: string; icon: typeof Package; cls: string }> = {
  product: { label: 'Sản phẩm', icon: Package, cls: 'bg-brand-500/20 text-brand-100' },
  inventory: { label: 'Tồn kho', icon: Boxes, cls: 'bg-amber-500/20 text-amber-200' },
  invoice: { label: 'Hóa đơn', icon: Receipt, cls: 'bg-rose-500/20 text-rose-200' },
  stock_in: { label: 'Nhập kho', icon: PackagePlus, cls: 'bg-emerald-500/20 text-emerald-200' },
  stock_check: { label: 'Kiểm hàng', icon: Boxes, cls: 'bg-amber-500/20 text-amber-200' },
  customer: { label: 'Khách hàng', icon: Users, cls: 'bg-accent-500/20 text-accent-300' },
  prescription: { label: 'Số độ mắt', icon: Glasses, cls: 'bg-accent-500/20 text-accent-300' },
  import: { label: 'Nạp Excel', icon: FileSpreadsheet, cls: 'bg-white/10 text-slate-200' },
  system: { label: 'Hệ thống', icon: Settings, cls: 'bg-white/10 text-slate-200' }
}

const ACTION_LABEL: Record<string, string> = {
  create: 'Tạo mới',
  update: 'Sửa',
  delete: 'Xóa',
  adjust: 'Điều chỉnh',
  reset: 'Xóa dữ liệu'
}

const FIELD_MAP: Record<string, string> = {
  quantity: 'Số lượng',
  sale_price: 'Giá bán',
  cost_price: 'Giá nhập',
  name: 'Tên',
  sku: 'Mã SP',
  material: 'Loại/chất liệu',
  gender: 'Giới tính',
  lens_type: 'Loại tròng',
  description: 'Mô tả',
  status: 'Trạng thái',
  brand_id: 'Thương hiệu',
  category_id: 'Nhóm hàng',
  supplier_id: 'Nhà cung cấp',
  image: 'Ảnh',
  audit_review: 'Đối chiếu',
  phone: 'Điện thoại',
  address: 'Địa chỉ',
  birthday: 'Ngày sinh',
  note: 'Ghi chú',
  points: 'Điểm',
  date: 'Ngày',
  measured_by: 'Người đo',
  customer_id: 'Mã khách',
  sph_od: 'Cầu mắt phải',
  cyl_od: 'Loạn mắt phải',
  axis_od: 'Trục mắt phải',
  add_od: 'ADD mắt phải',
  sph_os: 'Cầu mắt trái',
  cyl_os: 'Loạn mắt trái',
  axis_os: 'Trục mắt trái',
  add_os: 'ADD mắt trái',
  pd: 'Khoảng đồng tử'
}

const VALUE_LABEL: Record<string, Record<string, string>> = {
  lens_type: { single: 'Đơn tròng', multi: 'Đa tròng' },
  status: { active: 'Đang bán', inactive: 'Ngừng kinh doanh' }
}
const MONEY_FIELDS = new Set(['cost_price', 'sale_price'])

/** Giá trị lưu trong nhật ký đổi sang chữ người dùng quen đọc: tiền có dấu chấm, ngày theo kiểu Việt Nam. */
function readable(field: string | null, value: unknown): string {
  if (value == null || value === '') return '—'
  const text = String(value)
  const label = field ? VALUE_LABEL[field]?.[text] : undefined
  if (label) return label
  if (field && MONEY_FIELDS.has(field) && Number.isFinite(Number(text))) return Number(text).toLocaleString('vi-VN')
  if ((field === 'birthday' || field === 'date') && /^\d{4}-\d{2}-\d{2}$/.test(text)) return formatDate(text)
  return typeof value === 'number' ? value.toLocaleString('vi-VN') : text
}

/** Giá trị cũ/mới có thể là cả bản ghi dạng JSON. Khi đó chỉ liệt kê các trường thật sự đổi. */
function parseRecord(value: string | null): Record<string, unknown> | null {
  if (!value || value[0] !== '{') return null
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function changedFields(row: ActivityLogRow): { field: string; before: string; after: string }[] | null {
  const before = parseRecord(row.old_value)
  const after = parseRecord(row.new_value)
  if (!before && !after) return null
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  const out: { field: string; before: string; after: string }[] = []
  for (const key of keys) {
    if (key === 'id' || key === 'created_at' || key === 'updated_at') continue
    const a = before?.[key] ?? ''
    const b = after?.[key] ?? ''
    if (JSON.stringify(a) === JSON.stringify(b)) continue
    out.push({ field: FIELD_MAP[key] ?? key, before: readable(key, a), after: readable(key, b) })
  }
  return out
}

function shortText(value: string, max = 60): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}

/** "tổng tiền 1000000" → "tổng tiền 1.000.000 ₫". Chỉ đổi lúc hiện, nhật ký đã lưu giữ nguyên. */
function readableNote(note: string | null): string {
  return (note ?? '').replace(/(tổng tiền|thành tiền|giá nhập) (\d+)(?![\d.])/gi, (_m, label: string, amount: string) => `${label} ${Number(amount).toLocaleString('vi-VN')} ₫`)
}

function fieldLabel(f: string | null): string {
  return f ? (FIELD_MAP[f] ?? f) : ''
}

function deltaText(row: ActivityLogRow): string {
  // Chỉ số lượng và giá mới có chênh lệch; mã hàng hay số điện thoại toàn chữ số thì không.
  if (!row.old_value || !row.new_value || (row.entity_type !== 'inventory' && row.field !== 'quantity' && !MONEY_FIELDS.has(row.field ?? ''))) return ''
  const oldN = Number(row.old_value)
  const newN = Number(row.new_value)
  if (!Number.isFinite(oldN) || !Number.isFinite(newN)) return ''
  const delta = newN - oldN
  if (delta === 0) return '0'
  return `${delta > 0 ? '+' : ''}${delta.toLocaleString('vi-VN')}`
}

/** Một dòng cho tệp Excel: chữ như trên màn hình, số lượng và giá vẫn là số để cộng được. */
function exportRow(row: ActivityLogRow): Record<string, string | number> {
  const fields = changedFields(row)
  const cell = (value: string | null, side: 'before' | 'after'): string | number => {
    if (fields) return fields.map((f) => `${f.field}: ${f[side]}`).join('; ')
    if (value == null || value === '') return ''
    const numeric = row.field === 'quantity' || MONEY_FIELDS.has(row.field ?? '')
    return numeric && Number.isFinite(Number(value)) ? Number(value) : readable(row.field, value)
  }
  return {
    'Thời gian': formatDateTime(row.created_at),
    'Loại': ENTITY_LABEL[row.entity_type]?.label ?? row.entity_type,
    'Thao tác': ACTION_LABEL[row.action] ?? row.action,
    'Đối tượng': row.entity_name ?? '',
    'Mục': fields ? fields.map((f) => f.field).join(', ') : fieldLabel(row.field),
    'Trước': cell(row.old_value, 'before'),
    'Sau': cell(row.new_value, 'after'),
    'Chênh lệch': deltaText(row),
    'Ghi chú': readableNote(row.note)
  }
}

/** Ô "Thay đổi": nêu trường đổi đầu tiên, giá trị trước → sau. */
function changeCell(r: ActivityLogRow): JSX.Element | null {
  const label = fieldLabel(r.field)
  const fields = changedFields(r)
  if (fields) {
    if (fields.length === 0) return <span className="text-sm text-slate-300">Không đổi nội dung</span>
    const first = fields[0]
    return (
      <span className="text-sm">
        <span className="font-semibold text-slate-100">{first.field}: </span>
        <span className="text-rose-300 line-through">{shortText(first.before, 24)}</span>
        <span className="mx-1.5 text-slate-300">→</span>
        <span className="text-emerald-300">{shortText(first.after, 24)}</span>
        {fields.length > 1 && <span className="ml-2 text-slate-300">(+{fields.length - 1} mục khác)</span>}
      </span>
    )
  }
  return r.old_value != null || r.new_value != null ? (
    <span className="text-sm">
      {label && <span className="font-semibold text-slate-100">{label}: </span>}
      <span className="text-rose-300 line-through">{shortText(readable(r.field, r.old_value), 30)}</span>
      <span className="mx-1.5 text-slate-300">→</span>
      <span className="text-emerald-300">{shortText(readable(r.field, r.new_value), 30)}</span>
      {deltaText(r) && <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 text-sm text-slate-200">{deltaText(r)}</span>}
    </span>
  ) : r.note ? null : (
    <span className="text-sm text-slate-300">—</span>
  )
}

export default function ActivityLog(): JSX.Element {
  const toast = useToast()
  const loadRequest = useRef(0)
  const [rows, setRows] = useState<ActivityLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [entityType, setEntityType] = useState('')
  const [action, setAction] = useState('')
  const [field, setField] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [keyword, setKeyword] = useState('')
  const [limit, setLimit] = useState(500)
  const [selected, setSelected] = useState<ActivityLogRow | null>(null)
  const [exporting, setExporting] = useState(false)

  async function load(): Promise<void> {
    const request = ++loadRequest.current
    setLoading(true)
    try {
      const result = await window.api.activity.list({
          entityType: entityType || undefined,
          action: action || undefined,
          field: field || undefined,
          from: from || undefined,
          to: to || undefined,
          keyword: keyword || undefined,
          limit
        })
      if (request === loadRequest.current) { setRows(result); setFailed(false) }
    } catch (error) {
      if (request === loadRequest.current) {
        setRows([])
        setFailed(true)
        toast.error('Chưa tải được nhật ký', error instanceof Error ? error.message : String(error))
      }
    } finally {
      if (request === loadRequest.current) setLoading(false)
    }
  }

  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityType, action, field, from, to, keyword, limit])


  async function exportRows(): Promise<void> {
    if (exporting) return
    setExporting(true)
    try {
      const res = await window.api.system.exportExcel({
        defaultName: `lich-su-hoat-dong-${localISO()}`,
        sheets: [{ name: 'Lịch sử', rows: rows.map(exportRow) }]
      })
      if (res.ok) toast.success('Đã xuất lịch sử hoạt động', res.path)
      else if (res.error) toast.error('Chưa xuất được Excel', res.error)
    } catch (error) { toast.error('Chưa xuất được Excel', error instanceof Error ? error.message : String(error)) }
    finally { setExporting(false) }
  }

  const columns: Column<ActivityLogRow>[] = [
    { key: 'created_at', header: 'Thời gian', render: (r) => formatDateTime(r.created_at) },
    {
      key: 'entity_type',
      header: 'Việc',
      render: (r) => {
        const e = ENTITY_LABEL[r.entity_type] ?? { label: r.entity_type, icon: History, cls: 'bg-white/10 text-slate-200' }
        return (
          <div className="whitespace-nowrap">
            <span className={`rounded-full px-2.5 py-1 text-sm ${e.cls}`}>{e.label}</span>
            <p className="mt-1.5 text-sm text-slate-200">{ACTION_LABEL[r.action] ?? r.action}</p>
          </div>
        )
      }
    },
    { key: 'entity_name', header: 'Đối tượng', render: (r) => <span className="line-clamp-3 min-w-[8rem] max-w-[11rem] break-words font-medium text-white">{r.entity_name || '—'}</span> },
    {
      key: 'change',
      header: 'Thay đổi',
      render: (r) => (
        <div className="min-w-[14rem] max-w-[22rem]">
          {changeCell(r)}
          {r.note && <p className="mt-1 line-clamp-2 text-sm text-slate-300" title={readableNote(r.note)}>{readableNote(r.note)}</p>}
        </div>
      )
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <button type="button" className="btn-row" onClick={() => setSelected(r)} aria-label={`Xem chi tiết hoạt động ${r.entity_name ?? ''}`}>
          <Eye aria-hidden="true" className="h-4 w-4" /> Xem
        </button>
      )
    }
  ]

  return (
    <div className="space-y-4">
      <div className="glass-card p-4">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
          <div>
            <label className="label">Loại</label>
            <select className="input" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
              <option value="">Tất cả</option>
              <option value="stock_in">Nhập kho</option>
              <option value="stock_check">Kiểm hàng</option>
              <option value="inventory">Tồn kho</option>
              <option value="invoice">Hóa đơn</option>
              <option value="product">Sản phẩm</option>
              <option value="customer">Khách hàng</option>
              <option value="prescription">Số độ mắt</option>
              <option value="import">Nạp Excel</option>
              <option value="system">Hệ thống</option>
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
            <label className="label">Mục</label>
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
          <div className="col-span-2">
            <label className="label">Tìm kiếm</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Tên, mã phiếu..." value={keyword} onChange={(e) => setKeyword(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button className="btn-ghost" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Tải lại
          </button>
          <button className="btn-primary" onClick={exportRows} disabled={loading || exporting || rows.length === 0}>
            <Download className="h-4 w-4" /> {exporting ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
        </div>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Không có hoạt động phù hợp" onRetry={failed ? load : undefined} />

      <Modal open={!!selected} title="Chi tiết hoạt động" onClose={() => setSelected(null)}>
        {selected && (
          <div className="space-y-3 text-base">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg bg-white/[0.03] p-3">
                <p className="text-sm text-slate-300">Thời gian</p>
                <p className="mt-1 text-slate-100">{formatDateTime(selected.created_at)}</p>
              </div>
              <div className="rounded-lg bg-white/[0.03] p-3">
                <p className="text-sm text-slate-300">Đối tượng</p>
                <p className="mt-1 text-slate-100">{selected.entity_name || '—'}</p>
              </div>
              <div className="rounded-lg bg-white/[0.03] p-3">
                <p className="text-sm text-slate-300">Loại / hành động</p>
                <p className="mt-1 text-slate-100">
                  {ENTITY_LABEL[selected.entity_type]?.label ?? selected.entity_type} · {ACTION_LABEL[selected.action] ?? selected.action}
                </p>
              </div>
              {selected.field && (
                <div className="rounded-lg bg-white/[0.03] p-3">
                  <p className="text-sm text-slate-300">Mục thay đổi</p>
                  <p className="mt-1 text-slate-100">{fieldLabel(selected.field)}</p>
                </div>
              )}
            </div>

            {changedFields(selected) ? (
              <div className="overflow-hidden rounded-lg border border-white/10">
                <table className="w-full text-base">
                  <thead>
                    <tr className="bg-white/[0.05] text-left text-sm text-slate-200">
                      <th className="px-3 py-2 font-semibold">Mục</th>
                      <th className="px-3 py-2 font-semibold">Trước</th>
                      <th className="px-3 py-2 font-semibold">Sau</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changedFields(selected)!.map((f) => (
                      <tr key={f.field} className="border-t border-white/10">
                        <td className="px-3 py-2 text-slate-100">{f.field}</td>
                        <td className="px-3 py-2 text-rose-200">{f.before}</td>
                        <td className="px-3 py-2 text-emerald-200">{f.after}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (selected.old_value != null || selected.new_value != null) && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-rose-400/20 bg-rose-500/10 p-3">
                <p className="text-sm text-rose-200/80">Trước</p>
                <p className="mt-1 break-words text-base font-semibold text-rose-100">{readable(selected.field, selected.old_value)}</p>
              </div>
              <div className="rounded-lg border border-emerald-400/20 bg-emerald-500/10 p-3">
                <p className="text-sm text-emerald-200/80">Sau</p>
                <p className="mt-1 break-words text-base font-semibold text-emerald-100">{readable(selected.field, selected.new_value)}</p>
              </div>
              {deltaText(selected) && (
                <div className="rounded-lg border border-brand-400/20 bg-brand-500/10 p-3">
                  <p className="text-sm text-brand-200/80">Chênh lệch</p>
                  <p className="mt-1 text-base font-semibold text-brand-100">{deltaText(selected)}</p>
                </div>
              )}
            </div>
            )}

            {selected.note && (
              <div className="rounded-lg bg-white/[0.03] p-3">
                <p className="text-sm text-slate-300">Ghi chú</p>
                <p className="mt-2 whitespace-pre-wrap break-words text-slate-200">{readableNote(selected.note)}</p>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
