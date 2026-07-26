import { useEffect, useMemo, useState } from 'react'
import { Boxes, Receipt as ReceiptIcon, Download, Trash2 } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import Modal from '../components/Modal'
import SalesHistory from '../components/SalesHistory'
import { useToast } from '../components/Toast'
import { formatVND, formatNumber, formatDate, localISO } from '../lib/format'

const SOURCE_LABEL: Record<string, string> = {
  pos: 'Tại quầy',
  'xuat-gong': 'Xuất gọng',
  'xuat-trong': 'Xuất tròng',
  'danh-ba': 'Danh bạ',
  'dieu-chinh': 'Điều chỉnh tồn'
}

function degText(r: SoldItemRow): string {
  if (r.addPower || r.eye) return `Cận ${r.sph ?? '—'} · ADD ${r.addPower ?? '—'}${r.eye ? ` (${r.eye})` : ''}`
  if (r.sph || r.cyl) return `${r.sph ?? '—'} / ${r.cyl ?? '—'}`
  return ''
}

function iso(d: Date): string {
  return localISO(d)
}

function SoldItems(): JSX.Element {
  const toast = useToast()
  const [kind, setKind] = useState<'all' | 'gong' | 'trong'>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [rows, setRows] = useState<SoldItemRow[]>([])
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<SoldItemRow | null>(null)
  const [deleting, setDeleting] = useState(false)

  async function exportExcel(): Promise<void> {
    if (!rows.length) {
      toast.error('Chưa có dữ liệu để xuất')
      return
    }
    setExporting(true)
    try {
      const data = rows.map((r) => ({
        Ngày: formatDate(r.date),
        'Mã đơn': r.code ?? '',
        'Mã SP': r.sku ?? '',
        'Tên sản phẩm': r.productName ?? r.lineType ?? '',
        'Công ty': r.supplierName ?? '',
        'Thương hiệu': r.brandName ?? '',
        Loại: r.categoryGroup || 'Gọng',
        'Số độ': degText(r),
        'Số lượng': r.qty,
        'Đơn giá': r.unitPrice,
        'Thành tiền': r.amount,
        Nguồn: SOURCE_LABEL[r.source ?? ''] ?? r.source ?? ''
      }))
      const res = await window.api.system.exportExcel({
        defaultName: `xuat-kho-${kind}-${from || 'tatca'}`,
        sheets: [{ name: 'Chi tiết bán', rows: data }]
      })
      if (res.ok) toast.success('Đã xuất Excel', res.path)
    } finally {
      setExporting(false)
    }
  }

  async function load(): Promise<void> {
    setLoading(true)
    setRows(
      await window.api.sales.items({
        kind: kind === 'all' ? undefined : kind,
        from: from || undefined,
        to: to || undefined
      })
    )
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, from, to])

  async function deleteInvoice(): Promise<void> {
    if (!confirmDelete) return
    setDeleting(true)
    try {
      const res = await window.api.sales.remove(confirmDelete.invoiceId)
      if (res.ok) {
        toast.success(
          'Đã xóa hóa đơn',
          res.restockedInventory ? `${confirmDelete.code} · Đã hoàn lại tồn kho` : confirmDelete.code ?? undefined
        )
        setConfirmDelete(null)
        await load()
      } else {
        toast.error('Xóa thất bại', res.error)
      }
    } finally {
      setDeleting(false)
    }
  }

  const totals = useMemo(() => {
    let qty = 0
    let amount = 0
    for (const r of rows) {
      qty += r.qty
      amount += r.amount
    }
    return { qty, amount }
  }, [rows])

  const columns: Column<SoldItemRow>[] = [
    { key: 'date', header: 'Ngày', render: (r) => formatDate(r.date) },
    { key: 'code', header: 'Mã đơn', render: (r) => <span className="text-slate-300">{r.code}</span> },
    { key: 'sku', header: 'Mã SP', render: (r) => <span className="text-xs text-slate-400">{r.sku || '—'}</span> },
    {
      key: 'productName',
      header: 'Tên sản phẩm',
      render: (r) => <span className="font-medium text-white">{r.productName || r.lineType || '—'}</span>
    },
    { key: 'supplierName', header: 'Công ty', render: (r) => <span className="text-slate-300">{r.supplierName || '—'}</span> },
    { key: 'brandName', header: 'Thương hiệu', render: (r) => <span className="text-slate-300">{r.brandName || '—'}</span> },
    {
      key: 'kind',
      header: 'Loại',
      render: (r) =>
        r.categoryGroup === 'Tròng' ? (
          <span className="rounded-full bg-accent-500/20 px-2 py-0.5 text-xs text-accent-300">Tròng</span>
        ) : (
          <span className="rounded-full bg-brand-500/20 px-2 py-0.5 text-xs text-brand-100">{r.categoryGroup || 'Gọng'}</span>
        )
    },
    {
      key: 'do',
      header: 'Số độ',
      render: (r) =>
        r.addPower || r.eye ? (
          <span className="text-xs text-accent-300">
            Cận {r.sph ?? '—'} · ADD {r.addPower ?? '—'}
            {r.eye ? ` (${r.eye})` : ''}
          </span>
        ) : r.sph || r.cyl ? (
          <span className="text-xs text-accent-300">
            {r.sph ?? '—'} / {r.cyl ?? '—'}
          </span>
        ) : (
          '—'
        )
    },
    { key: 'qty', header: 'SL', align: 'right', render: (r) => formatNumber(r.qty) },
    { key: 'unitPrice', header: 'Đơn giá', align: 'right', render: (r) => formatVND(r.unitPrice) },
    { key: 'amount', header: 'Thành tiền', align: 'right', render: (r) => formatVND(r.amount) },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <button
          onClick={() => setConfirmDelete(r)}
          className="rounded-lg p-2 text-rose-300 hover:bg-rose-500/15"
          title="Xóa hóa đơn chứa dòng này (ghi nhầm)"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )
    }
  ]

  return (
    <div className="space-y-4">
      <div className="glass-card flex flex-wrap items-end gap-3 p-4">
        <div className="inline-flex gap-1 rounded-lg bg-white/5 p-1">
          {(
            [
              ['all', 'Tất cả'],
              ['gong', 'Gọng / Kính mát'],
              ['trong', 'Tròng']
            ] as ['all' | 'gong' | 'trong', string][]
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
                kind === k ? 'bg-brand-500/30 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div>
          <label className="label">Từ ngày</label>
          <input type="date" className="input w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label">Đến ngày</label>
          <input type="date" className="input w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex gap-1.5">
          {(
            [
              ['Hôm nay', 'today'],
              ['Tháng này', 'month'],
              ['Tất cả', 'all']
            ] as [string, string][]
          ).map(([label, k]) => (
            <button
              key={k}
              onClick={() => {
                const t = new Date()
                if (k === 'all') {
                  setFrom('')
                  setTo('')
                } else if (k === 'month') {
                  setFrom(iso(new Date(t.getFullYear(), t.getMonth(), 1)))
                  setTo(iso(t))
                } else {
                  setFrom(iso(t))
                  setTo(iso(t))
                }
              }}
              className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10"
            >
              {label}
            </button>
          ))}
        </div>
        <button className="btn-ghost ml-auto" onClick={exportExcel} disabled={exporting || !rows.length}>
          <Download className="h-4 w-4" /> {exporting ? 'Đang xuất...' : 'Xuất Excel'}
        </button>
        <div className="text-right text-sm">
          <p className="text-slate-400">
            {formatNumber(rows.length)} dòng · {formatNumber(totals.qty)} cái
          </p>
          <p className="text-lg font-bold text-white">{formatVND(totals.amount)}</p>
        </div>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Chưa có sản phẩm nào được bán" />

      <Modal
        open={!!confirmDelete}
        title="Xóa hóa đơn ghi nhầm"
        onClose={() => !deleting && setConfirmDelete(null)}
        footer={
          <>
            <button className="btn-ghost" onClick={() => setConfirmDelete(null)} disabled={deleting}>
              Hủy
            </button>
            <button
              className="inline-flex items-center gap-2 rounded-lg bg-rose-500/80 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
              onClick={deleteInvoice}
              disabled={deleting}
            >
              <Trash2 className="h-4 w-4" /> {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-300">
          Xóa hẳn hóa đơn <span className="font-medium text-white">{confirmDelete?.code}</span> chứa dòng sản phẩm{' '}
          <span className="font-medium text-white">{confirmDelete?.productName || confirmDelete?.lineType}</span>?
        </p>
        <p className="mt-2 text-xs text-amber-300">
          Lưu ý: xóa sẽ xóa toàn bộ hóa đơn (có thể gồm nhiều sản phẩm khác), không chỉ riêng dòng này.
        </p>
        {(!confirmDelete?.source || confirmDelete.source === 'pos') && (
          <p className="mt-2 text-sm text-amber-300">Tồn kho đã trừ khi tạo hóa đơn này sẽ được hoàn lại tự động.</p>
        )}
        <p className="mt-2 text-xs text-rose-300">Thao tác này không thể hoàn tác.</p>
      </Modal>
    </div>
  )
}

export default function Exports(): JSX.Element {
  const [tab, setTab] = useState<'items' | 'invoices'>('items')
  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-xl glass p-1">
        <button
          onClick={() => setTab('items')}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === 'items' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Boxes className="h-4 w-4" /> Chi tiết sản phẩm bán
        </button>
        <button
          onClick={() => setTab('invoices')}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
            tab === 'invoices' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <ReceiptIcon className="h-4 w-4" /> Theo đơn hàng
        </button>
      </div>
      {tab === 'items' ? <SoldItems /> : <SalesHistory />}
    </div>
  )
}