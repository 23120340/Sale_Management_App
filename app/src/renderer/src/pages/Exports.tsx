import { useEffect, useMemo, useRef, useState } from 'react'
import { Boxes, Receipt as ReceiptIcon, Download } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import RowActions from '../components/RowActions'
import SalesHistory, { DeleteInvoiceDialog } from '../components/SalesHistory'
import { useToast } from '../components/Toast'
import { useOwner } from '../components/OwnerPin'
import { formatVND, formatNumber, formatDate, localISO } from '../lib/format'
import { isSale, sourceLabel } from '../lib/invoiceSource'

function degText(r: SoldItemRow): string {
  if (r.addPower || r.eye) return `${r.sph ?? '—'} / ${r.addPower ?? '—'}${r.eye ? ` (${r.eye})` : ''}`
  if (r.sph || r.cyl) return `${r.sph ?? '—'} / ${r.cyl ?? '—'}`
  return ''
}

function iso(d: Date): string {
  return localISO(d)
}

function SoldItems(): JSX.Element {
  const toast = useToast()
  const unlock = useOwner()
  const [kind, setKind] = useState<'all' | 'gong' | 'trong'>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [rows, setRows] = useState<SoldItemRow[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<SoldItemRow | null>(null)
  const [deleting, setDeleting] = useState(false)
  const loadRequest = useRef(0)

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
        Nguồn: sourceLabel(r.source)
      }))
      const res = await window.api.system.exportExcel({
        defaultName: `xuat-kho${kind === 'all' ? '' : `-${kind}`}-${from && to ? `${from}-den-${to}` : from ? `tu-${from}` : to ? `den-${to}` : localISO()}`,
        sheets: [{ name: 'Chi tiết xuất kho', rows: data }]
      })
      if (res.ok) toast.success('Đã xuất Excel', res.path)
      else if (res.error) toast.error('Chưa xuất được Excel', res.error)
    } catch (error) {
      toast.error('Chưa xuất được Excel', String(error))
    } finally {
      setExporting(false)
    }
  }

  async function load(): Promise<void> {
    const request = ++loadRequest.current
    setLoading(true)
    try {
      const result = await window.api.sales.items({
        kind: kind === 'all' ? undefined : kind,
        from: from || undefined,
        to: to || undefined
      })
      if (request === loadRequest.current) { setRows(result); setFailed(false) }
    } catch (error) {
      if (request === loadRequest.current) { setRows([]); setFailed(true); toast.error('Chưa tải được hàng đã xuất', String(error)) }
    } finally {
      if (request === loadRequest.current) setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, from, to])

  async function deleteInvoice(): Promise<void> {
    if (!confirmDelete || deleting || !(await unlock())) return
    setDeleting(true)
    try {
      const res = await window.api.sales.remove(confirmDelete.invoiceId)
      if (!res.ok) throw new Error(res.error || 'Không xóa được hóa đơn')
      toast.success('Đã xóa hóa đơn', res.restockedInventory ? `${confirmDelete.code} · Đã hoàn lại tồn kho` : confirmDelete.code ?? undefined)
      setConfirmDelete(null)
      await load()
    } catch (error) {
      toast.error('Chưa xóa được hóa đơn', String(error))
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
    {
      key: 'code',
      header: 'Mã đơn',
      render: (r) => (
        <div className="whitespace-nowrap">
          <p className="text-slate-100">{r.code}</p>
          <p className="text-sm text-slate-300">{sourceLabel(r.source)}</p>
        </div>
      )
    },
    {
      key: 'productName',
      header: 'Sản phẩm',
      render: (r) => {
        const kind = r.categoryGroup === 'Tròng' ? 'Tròng' : r.categoryGroup || 'Gọng'
        const maker = [kind, r.supplierName, r.brandName].filter((x) => x && x.trim()).join(' · ')
        return (
          <div className="min-w-[14rem] max-w-md">
            <p className="font-semibold text-white">{r.productName || r.lineType || '—'}</p>
            {maker && <p className="text-sm text-slate-300">{maker}</p>}
          </div>
        )
      }
    },
    {
      key: 'do',
      header: 'Số độ',
      render: (r) =>
        r.addPower || r.eye ? (
          <span className="whitespace-nowrap text-sm text-accent-300">
            {r.sph ?? '—'} / {r.addPower ?? '—'}
            {r.eye ? ` (${r.eye})` : ''}
          </span>
        ) : r.sph || r.cyl ? (
          <span className="whitespace-nowrap text-sm text-accent-300">
            {r.sph ?? '—'} / {r.cyl ?? '—'}
          </span>
        ) : (
          '—'
        )
    },
    {
      key: 'amount',
      header: 'Thành tiền',
      align: 'right',
      render: (r) => (
        <div className="whitespace-nowrap">
          <p className="font-semibold text-white">{formatVND(r.amount)}</p>
          <p className="text-sm text-slate-300">{formatNumber(r.qty)} × {formatVND(r.unitPrice)}</p>
        </div>
      )
    },

    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => isSale(r.source) ? <RowActions subject={`hóa đơn ${r.code ?? ''}`} onRemove={() => setConfirmDelete(r)} /> : null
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
              type="button"
              onClick={() => setKind(k)}
              className={`min-h-[44px] rounded-md px-4 text-base font-semibold transition ${
                kind === k ? 'bg-brand-500/30 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div>
          <label className="label" htmlFor="items-from">Từ ngày</label>
          <input id="items-from" type="date" className="input w-44" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="items-to">Đến ngày</label>
          <input id="items-to" type="date" className="input w-44" value={to} onChange={(e) => setTo(e.target.value)} />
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
              className="btn-ghost"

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
            {failed ? '—' : `${formatNumber(rows.length)} dòng · ${formatNumber(totals.qty)} cái`}
          </p>
          <p className="text-lg font-bold text-white">Giá trị xuất kho: {failed ? '—' : formatVND(totals.amount)}</p>
        </div>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Chưa có sản phẩm nào được bán" onRetry={failed ? load : undefined} />

      <DeleteInvoiceDialog target={confirmDelete} deleting={deleting} wholeInvoice onClose={() => setConfirmDelete(null)} onConfirm={deleteInvoice} />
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
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-base font-semibold transition ${
            tab === 'items' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Boxes className="h-5 w-5" /> Theo sản phẩm
        </button>
        <button
          onClick={() => setTab('invoices')}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-base font-semibold transition ${
            tab === 'invoices' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <ReceiptIcon className="h-5 w-5" /> Theo đơn hàng
        </button>
      </div>
      {tab === 'items' ? <SoldItems /> : <SalesHistory />}
    </div>
  )
}
