import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Database, Download, RefreshCw, ShieldCheck, XCircle } from 'lucide-react'
import CardTitle from '../components/CardTitle'
import { useToast } from '../components/Toast'
import { formatNumber } from '../lib/format'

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
  note: 'Ghi chú'
}

function valueText(value: unknown): string {
  if (value == null || value === '') return '—'
  if (typeof value === 'number') return Number.isInteger(value) ? formatNumber(value) : value.toLocaleString('vi-VN')
  return String(value)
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
  return ordered.slice(0, 9)
}

function formatDateTime(value: string): string {
  const d = new Date(value)
  if (isNaN(d.getTime())) return value
  return d.toLocaleString('vi-VN')
}

export default function DataAudit(): JSX.Element {
  const toast = useToast()
  const [result, setResult] = useState<DataAuditResult | null>(null)
  const [loading, setLoading] = useState(true)

  async function load(): Promise<void> {
    setLoading(true)
    try {
      setResult(await window.api.dataAudit.run())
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
    if (!result) return
    const rows = result.issues.flatMap((issue) =>
      issue.rows.map((row) => ({
        muc_do: SEVERITY[issue.severity].label,
        nhom_loi: issue.title,
        mo_ta: issue.detail,
        ...row
      }))
    )
    const res = await window.api.system.exportExcel({
      defaultName: `kiem-tra-du-lieu-${new Date().toISOString().slice(0, 10)}`,
      sheets: [
        {
          name: 'Tong quan',
          rows: [
            {
              thoi_gian: result.generatedAt,
              tong_van_de: result.issueCount,
              loi: counts.error,
              canh_bao: counts.warning,
              san_pham: result.totals.products,
              bien_the: result.totals.variants,
              ton_kho: result.totals.inventoryQty,
              ton_trong_theo_do: result.totals.lensQty,
              hoa_don: result.totals.invoices,
              phieu_nhap: result.totals.stockIn
            }
          ]
        },
        { name: 'Chi tiet', rows: rows.length ? rows : [{ ket_qua: 'Không có vấn đề' }] }
      ]
    })
    if (res.ok) toast.success('Đã xuất kết quả kiểm tra', res.path)
  }

  return (
    <div className="space-y-4">
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <CardTitle icon={ShieldCheck}>Kiểm tra dữ liệu</CardTitle>
          <p className="mt-1 text-sm text-slate-400">
            Đối soát tồn kho, tồn tròng theo độ, phiếu nhập, hóa đơn và các dòng dữ liệu bất thường.
          </p>
          {result && <p className="mt-1 text-xs text-slate-500">Lần kiểm tra: {formatDateTime(result.generatedAt)}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Kiểm tra lại
          </button>
          <button className="btn-primary" onClick={exportAudit} disabled={!result || loading}>
            <Download className="h-4 w-4" /> Xuất Excel
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <div className="glass-card p-4">
          <p className="text-xs text-slate-500">Sản phẩm</p>
          <p className="mt-1 text-2xl font-semibold text-white">{formatNumber(result?.totals.products)}</p>
        </div>
        <div className="glass-card p-4">
          <p className="text-xs text-slate-500">Tồn kho</p>
          <p className="mt-1 text-2xl font-semibold text-white">{formatNumber(result?.totals.inventoryQty)}</p>
        </div>
        <div className="glass-card p-4">
          <p className="text-xs text-slate-500">Tồn tròng theo độ</p>
          <p className="mt-1 text-2xl font-semibold text-white">{formatNumber(result?.totals.lensQty)}</p>
        </div>
        <div className="glass-card p-4">
          <p className="text-xs text-slate-500">Lỗi</p>
          <p className="mt-1 text-2xl font-semibold text-rose-200">{formatNumber(counts.error)}</p>
        </div>
        <div className="glass-card p-4">
          <p className="text-xs text-slate-500">Cảnh báo</p>
          <p className="mt-1 text-2xl font-semibold text-amber-200">{formatNumber(counts.warning)}</p>
        </div>
        <div className="glass-card p-4">
          <p className="text-xs text-slate-500">Tổng vấn đề</p>
          <p className="mt-1 text-2xl font-semibold text-white">{formatNumber(result?.issueCount)}</p>
        </div>
      </div>

      {loading ? (
        <div className="glass-card grid min-h-48 place-items-center text-slate-400">Đang kiểm tra...</div>
      ) : result && result.issues.length === 0 ? (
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
            return (
              <div key={issue.id} className={`rounded-xl border p-4 ${meta.cls}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Icon className="h-5 w-5" />
                      <h3 className="text-base font-semibold text-white">{issue.title}</h3>
                      <span className="rounded-full bg-black/20 px-2 py-0.5 text-xs">{meta.label}</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-300">{issue.detail}</p>
                  </div>
                  <span className="rounded-lg bg-black/20 px-3 py-1 text-sm font-semibold">{formatNumber(issue.count)} dòng</span>
                </div>

                <div className="mt-3 overflow-x-auto rounded-lg border border-white/10 bg-ink-900/50">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-left uppercase text-slate-400">
                        {columns.map((column) => (
                          <th key={column} className="px-3 py-2 font-medium">
                            {FIELD_LABEL[column] ?? column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {issue.rows.map((row, idx) => (
                        <tr key={idx} className="border-b border-white/5 last:border-0">
                          {columns.map((column) => (
                            <td key={column} className="max-w-[340px] px-3 py-2 text-slate-200">
                              <span className="line-clamp-2">{valueText(row[column])}</span>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="glass-card flex items-start gap-3 p-4 text-sm text-slate-400">
        <Database className="mt-0.5 h-4 w-4 text-brand-300" />
        Màn này chỉ đọc dữ liệu để kiểm tra. Việc sửa/gộp dữ liệu vẫn cần backup và xác nhận riêng trước khi thực hiện.
      </div>
    </div>
  )
}
