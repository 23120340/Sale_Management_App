import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Download, RefreshCw, ShieldCheck, XCircle } from 'lucide-react'
import LoadFailed from '../components/LoadFailed'
import { useToast } from '../components/Toast'
import { formatDateTime, formatNumber, localISO } from '../lib/format'
import { Link } from 'react-router-dom'
import Modal from '../components/Modal'

const SEVERITY: Record<AuditSeverity, { label: string; cls: string; icon: typeof AlertTriangle }> = {
  error: { label: 'Lỗi', cls: 'border-rose-400/30 bg-rose-500/10 text-rose-100', icon: XCircle },
  warning: { label: 'Cảnh báo', cls: 'border-amber-400/30 bg-amber-500/10 text-amber-100', icon: AlertTriangle },
  info: { label: 'Thông tin', cls: 'border-brand-400/30 bg-brand-500/10 text-brand-100', icon: ShieldCheck }
}

const FIELD_LABEL: Record<string, string> = {
  productId: 'ID SP',
  productName: 'Sản phẩm',
  variantId: 'ID biến thể',
  sku: 'Mã SP',
  inventoryQty: 'Tồn tổng',
  lensQty: 'Tồn theo độ',
  diff: 'Lệch',
  normalizedSph: 'SPH chuẩn',
  normalizedCyl: 'CYL chuẩn',
  normalizedAddPower: 'ADD chuẩn',
  normalizedEye: 'Mắt',
  duplicateRows: 'Số dòng',
  totalQty: 'Tổng SL',
  rawValues: 'Dữ liệu gốc',
  quantity: 'SL',
  source: 'Nguồn',
  code: 'Mã phiếu',
  stockInCode: 'Mã PN',
  invoiceCode: 'Mã HĐ',
  itemTotal: 'Tổng dòng',
  total: 'Tổng phiếu',
  finalTotal: 'Sau giảm',
  totalDiff: 'Lệch tổng',
  finalDiff: 'Lệch sau giảm',
  note: 'Ghi chú',
  costPrice: 'Giá nhập',
  salePrice: 'Giá bán',
  customerId: 'Mã khách',
  name: 'Họ tên',
  phone: 'Điện thoại',
  sharedPhone: 'SĐT dùng chung',
  relatedIds: 'Hồ sơ liên quan',
  itemId: 'Mã dòng',
  invoiceId: 'Mã hóa đơn',
  stockInId: 'Mã phiếu nhập',
  lensStockId: 'Mã tồn độ',
  id: 'Mã số',
  date: 'Ngày',
  sph: 'SPH',
  cyl: 'CYL',
  addPower: 'ADD',
  eye: 'Mắt',
  address: 'Địa chỉ',
  fields: 'Mục sai',
  price: 'Đơn giá',
  amount: 'Thành tiền',
  calculated: 'Tính lại',
  discount: 'Giảm giá',
  paid: 'Đã trả',
  payable: 'Phải trả',
  remaining: 'Còn lại',
  prescriptionId: 'Mã đơn kính',
  invoiceCustomerId: 'Khách trên hóa đơn',
  prescriptionCustomerId: 'Khách trên đơn kính',
  prescriptionInvoiceId: 'Hóa đơn của đơn kính',
  table: 'Bảng',
  rowid: 'Dòng',
  parent: 'Bảng gốc',
  fkid: 'Liên kết số'
}

/** Tên bảng/nguồn kỹ thuật → chữ người dùng hiểu. */
const SOURCE_LABEL: Record<string, string> = {
  invoices: 'Hóa đơn',
  stock_in: 'Phiếu nhập',
  prescriptions: 'Đơn kính',
  'customers.birthday': 'Ngày sinh khách',
  inventory: 'Tồn kho',
  lens_stock: 'Tồn tròng theo độ',
  inventory_without_variant: 'Tồn kho không có biến thể',
  variant_without_product: 'Biến thể không có sản phẩm',
  lens_stock_without_product: 'Tồn độ không có sản phẩm',
  stock_in_item_orphan: 'Dòng phiếu nhập lạc',
  invoice_item_orphan: 'Dòng hóa đơn lạc',
  products: 'Sản phẩm',
  variants: 'Biến thể',
  customers: 'Khách hàng',
  suppliers: 'Nhà cung cấp',
  brands: 'Thương hiệu',
  categories: 'Loại kính',
  invoice_items: 'Dòng hóa đơn',
  stock_in_items: 'Dòng phiếu nhập',
  supplier_debts: 'Công nợ nhà cung cấp'
}

/** Tên cột trong ô "Mục sai". */
const RAW_FIELD_LABEL: Record<string, string> = {
  cost_price: 'giá nhập',
  sale_price: 'giá bán',
  extra_price: 'giá cộng thêm',
  total: 'tổng tiền',
  discount: 'giảm giá',
  final_total: 'sau giảm',
  paid: 'đã trả',
  unit_price: 'đơn giá',
  amount: 'thành tiền',
  payable: 'phải trả',
  remaining: 'còn lại'
}

function valueText(value: unknown, field?: string): string {
  if (value == null || value === '') return '—'
  if ((field === 'source' || field === 'table' || field === 'parent') && typeof value === 'string') return SOURCE_LABEL[value] ?? value
  if (field === 'fields') return String(value).split(', ').map((name) => RAW_FIELD_LABEL[name] ?? name).join(', ')
  if (typeof value === 'number') return Number.isInteger(value) ? formatNumber(value) : value.toLocaleString('vi-VN')
  return String(value)
}

/** Một dòng cho tệp Excel: tên cột như trên màn hình, số vẫn là số để cộng được. */
function exportRow(row: Record<string, unknown>): Record<string, string | number> {
  const out: Record<string, string | number> = {}
  for (const [key, value] of Object.entries(row)) {
    const label = FIELD_LABEL[key] ?? key
    out[label in out ? `${label} (${key})` : label] = typeof value === 'number' && Number.isFinite(value) ? value : value == null ? '' : valueText(value, key)
  }
  return out
}

function rowColumns(rows: Record<string, unknown>[]): string[] {
  const preferred = [
    'source',
    'code',
    'stockInCode',
    'invoiceCode',
    'productId',
    'productName',
    'sku',
    'inventoryQty',
    'lensQty',
    'diff',
    'quantity',
    'normalizedSph',
    'normalizedCyl',
    'normalizedAddPower',
    'normalizedEye',
    'duplicateRows',
    'totalQty',
    'total',
    'itemTotal',
    'totalDiff',
    'finalDiff',
    'rawValues',
    'note'
  ]
  const keys = new Set<string>()
  for (const row of rows) for (const key of Object.keys(row)) keys.add(key)
  const ordered = preferred.filter((key) => keys.has(key))
  for (const key of keys) if (!ordered.includes(key)) ordered.push(key)
  return ordered.slice(0, 7)
}

/** Số dòng hiện sẵn trong mỗi nhóm; bấm "Xem thêm" để mở tiếp. */
const GROUP_STEP = 10

export default function DataAudit(): JSX.Element {
  const toast = useToast()
  const [result, setResult] = useState<DataAuditResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [cursor,setCursor]=useState<{issueId:string;offset:number}|null>(null)
  const [selected,setSelected]=useState<{issue:DataAuditResult['issues'][number];row:Record<string,unknown>}|null>(null)
  const [shownRows,setShownRows]=useState<Record<string,number>>({})
  const [exporting,setExporting]=useState(false)

  async function load(options?:{issueId:string;offset:number}): Promise<void> {
    setLoading(true)
    try {
      setResult(await window.api.dataAudit.run(options));setCursor(options??null)
    } catch (err) {
      toast.error('Không kiểm tra được dữ liệu', String(err instanceof Error ? err.message : err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const counts = useMemo(() => {
    const out = { error: 0, warning: 0, info: 0 }
    for (const issue of result?.issues ?? []) out[issue.severity] += issue.count
    return out
  }, [result])

  async function exportAudit(): Promise<void> {
    if (!result || exporting) return
    setExporting(true)
    try {
      // Màn hình chỉ tải 80 dòng mỗi nhóm, còn tệp Excel phải có đủ.
      const full = await window.api.dataAudit.run({ all: true })
      const res = await window.api.system.exportExcel({
        defaultName: `kiem-tra-du-lieu-${localISO()}`,
        sheets: [
          {
            name: 'Tổng quan',
            rows: full.issues.length
              ? full.issues.map((issue, index) => ({
                  'Trang tính': index + 2,
                  'Mức độ': SEVERITY[issue.severity].label,
                  'Vấn đề': issue.title,
                  'Số dòng': issue.count,
                  'Có trong tệp': issue.rows.length,
                  'Giải thích': issue.detail
                }))
              : [{ 'Kết quả': 'Không có vấn đề' }]
          },
          ...full.issues.map((issue) => ({ name: issue.title, rows: issue.rows.map(exportRow) })),
          {
            name: 'Số liệu chung',
            rows: [
              { 'Mục': 'Kiểm tra lúc', 'Giá trị': formatDateTime(full.generatedAt) },
              { 'Mục': 'Sản phẩm', 'Giá trị': full.totals.products },
              { 'Mục': 'Biến thể', 'Giá trị': full.totals.variants },
              { 'Mục': 'Tồn kho', 'Giá trị': full.totals.inventoryQty },
              { 'Mục': 'Tồn tròng theo độ', 'Giá trị': full.totals.lensQty },
              { 'Mục': 'Hóa đơn', 'Giá trị': full.totals.invoices },
              { 'Mục': 'Phiếu nhập', 'Giá trị': full.totals.stockIn }
            ]
          }
        ]
      })
      if (res.ok) toast.success('Đã xuất kết quả kiểm tra', res.path)
      else if (res.error) toast.error('Chưa xuất được Excel', res.error)
    } catch (error) {
      toast.error('Chưa xuất được Excel', error instanceof Error ? error.message : String(error))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="glass-card flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2">
            <p className="text-sm font-semibold text-rose-100">Lỗi cần sửa</p>
            <p className="text-3xl font-bold text-rose-100">{loading ? '…' : result ? formatNumber(counts.error) : '—'}</p>
          </div>
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2">
            <p className="text-sm font-semibold text-amber-100">Cảnh báo nên xem</p>
            <p className="text-3xl font-bold text-amber-100">{loading ? '…' : result ? formatNumber(counts.warning) : '—'}</p>
          </div>
          {result && <p className="text-sm text-slate-300">Kiểm tra lúc {formatDateTime(result.generatedAt)}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={()=>void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Kiểm tra lại
          </button>
          <button className="btn-primary" onClick={exportAudit} disabled={!result || loading || exporting}>
            <Download className="h-4 w-4" /> {exporting ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
        </div>
      </div>

      <p className="px-1 text-base text-slate-300">
        Bấm vào từng nhóm để mở danh sách. Bấm “Xem / xử lý” để mở đúng hồ sơ cần sửa. Mục nào còn hiện sau khi kiểm tra lại là chưa được giải quyết.
      </p>

      {loading ? (
        <div className="glass-card grid min-h-48 place-items-center text-slate-400">Đang kiểm tra...</div>
      ) : !result ? (
        <div className="glass-card"><LoadFailed onRetry={() => void load()} /></div>
      ) : result.issues.length === 0 ? (
        <div className="glass-card flex items-center gap-3 border border-emerald-400/20 p-5 text-emerald-100">
          <CheckCircle2 className="h-6 w-6" />
          Không phát hiện vấn đề trong các nhóm kiểm tra hiện tại.
        </div>
      ) : (
        <div className="space-y-3">
          {(result?.issues ?? []).map((issue) => {
            const meta = SEVERITY[issue.severity]
            const Icon = meta.icon
            const columns = rowColumns(issue.rows)
            const limit = shownRows[issue.id] ?? GROUP_STEP
            const visibleRows = issue.rows.slice(0, limit)
            return (
              <details key={issue.id} data-audit-issue={issue.id} open={issue.severity === 'error'} className={`group rounded-xl border ${meta.cls}`}>
                <summary className="flex min-h-[56px] cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 [&::-webkit-details-marker]:hidden">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
                      <h3 className="text-lg text-white">{issue.title}</h3>
                      <span className="rounded-full bg-black/25 px-2.5 py-0.5 text-sm">{meta.label}</span>
                    </div>
                    <p className="mt-1 text-base text-slate-200">{issue.detail}</p>
                  </div>
                  <span className="flex items-center gap-2 rounded-lg bg-black/25 px-3 py-1.5 text-base font-semibold">
                    {formatNumber(issue.count)} dòng
                    <ChevronDown aria-hidden="true" className="h-5 w-5 transition group-open:rotate-180" />
                  </span>
                </summary>

                <div className="px-4 pb-4">
                <div className="overflow-x-auto rounded-lg border border-white/10 bg-ink-900/50">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-white/15 text-left text-slate-200">
                        <th className="px-3 py-2 font-semibold"><span className="sr-only">Xử lý</span></th>
                        {columns.map((column) => (
                          <th key={column} className="px-3 py-2 font-semibold">
                            {FIELD_LABEL[column] ?? column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((row, idx) => (
                        <tr key={idx} className="border-b border-white/10 last:border-0 even:bg-white/[0.03]">
                          <td className="px-3 py-1.5"><button type="button" className="btn-row whitespace-nowrap" onClick={()=>setSelected({issue,row})}>Xem / xử lý</button></td>
                          {columns.map((column) => (
                            <td key={column} className="max-w-[340px] px-3 py-1.5 text-slate-100">
                              <span className="line-clamp-2">{valueText(row[column], column)}</span>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {issue.rows.length > limit && (
                  <div className="mt-3 flex justify-center">
                    <button type="button" className="btn-ghost" onClick={() => setShownRows((s) => ({ ...s, [issue.id]: limit + GROUP_STEP * 2 }))}>
                      Xem thêm {Math.min(GROUP_STEP * 2, issue.rows.length - limit)} dòng (đang hiện {limit}/{issue.rows.length})
                    </button>
                  </div>
                )}
                {issue.count>80 && limit >= issue.rows.length && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-200"><button className="btn-ghost" disabled={loading || cursor?.issueId!==issue.id || cursor.offset===0} onClick={()=>void load({issueId:issue.id,offset:Math.max(0,(cursor?.offset??0)-80)})}>Trang trước</button><span>Đang xem {(cursor?.issueId===issue.id?cursor.offset:0)+1}–{(cursor?.issueId===issue.id?cursor.offset:0)+issue.rows.length} / {issue.count}. Có thể xem toàn bộ các dòng.</span><button className="btn-ghost" disabled={loading || (cursor?.issueId===issue.id?cursor.offset:0)+80>=issue.count} onClick={()=>void load({issueId:issue.id,offset:(cursor?.issueId===issue.id?cursor.offset:0)+80})}>Trang sau</button></div>}
                </div>
              </details>
            )
          })}
        </div>
      )}

      <Modal open={!!selected} title={selected?.issue.title??'Đối chiếu dữ liệu'} onClose={()=>setSelected(null)} width="max-w-3xl" footer={<button className="btn-ghost" onClick={()=>{setSelected(null);void load()}}>Đối chiếu lại danh sách</button>}>
        {selected&&<div className="space-y-4"><p className="text-sm text-slate-300">{selected.issue.detail}</p><dl className="grid gap-2 sm:grid-cols-2">{Object.entries(selected.row).map(([field,value])=><div key={field} className="min-w-0 rounded-lg bg-white/5 p-2"><dt className="text-sm text-slate-300">{FIELD_LABEL[field]??field}</dt><dd className="whitespace-pre-wrap break-words text-base text-white">{valueText(value, field)}</dd>
</div>)}</dl>
          {Number(selected.row.productId)>0 && !selected.row.invoiceId && !selected.row.itemId && <div className="flex flex-wrap gap-2"><Link className="btn-primary" to={`/products?edit=${selected.row.productId}&review=${encodeURIComponent(selected.issue.id)}`}>Mở đúng sản phẩm để sửa</Link><Link className="btn-ghost" to={`/stock-checks?q=${encodeURIComponent(String(selected.row.productName??''))}`}>Kiểm đếm mặt hàng này</Link></div>}
          {Number(selected.row.customerId)>0&&<Link className="btn-ghost" to={`/customers?q=${encodeURIComponent(String(selected.row.name??selected.row.customerId))}`}>Tìm hồ sơ khách để chủ cửa hàng đối chiếu</Link>}
          <p className="text-sm text-slate-400">Hóa đơn, số đo và khách hàng lịch sử giữ nguyên cho chủ cửa hàng. Sửa sản phẩm qua form có lý do, xem trước và nhật ký; sửa tồn qua phiếu Kiểm hàng.</p>
        </div>}
      </Modal>
    </div>
  )
}
