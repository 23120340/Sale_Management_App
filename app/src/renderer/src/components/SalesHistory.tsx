import { useEffect, useState } from 'react'
import { Printer, Truck, Eye, Trash2 } from 'lucide-react'
import DataTable, { type Column } from './DataTable'
import Modal from './Modal'
import Receipt from './Receipt'
import { useToast } from './Toast'
import { formatVND, formatNumber, formatDate, localISO } from '../lib/format'

const SOURCE_BADGE: Record<string, { label: string; cls: string }> = {
  pos: { label: 'Tại quầy', cls: 'bg-brand-500/20 text-brand-100' },
  'xuat-gong': { label: 'Xuất gọng', cls: 'bg-violet-500/20 text-violet-100' },
  'xuat-trong': { label: 'Xuất tròng', cls: 'bg-accent-500/20 text-accent-300' },
  'danh-ba': { label: 'Danh bạ', cls: 'bg-slate-500/20 text-slate-200' }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function SalesHistory(): JSX.Element {
  const toast = useToast()
  const [rows, setRows] = useState<SaleRow[]>([])
  const [loading, setLoading] = useState(true)
  const [source, setSource] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [detail, setDetail] = useState<{ invoice: any; items: any[]; prescription: any } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<SaleRow | null>(null)
  const [deleting, setDeleting] = useState(false)

  async function load(): Promise<void> {
    setLoading(true)
    setRows(
      await window.api.sales.list({
        source: source || undefined,
        from: from || undefined,
        to: to || undefined
      })
    )
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, from, to])

  async function view(id: number): Promise<void> {
    setDetail(await window.api.sales.get(id))
  }

  async function markDelivered(r: SaleRow): Promise<void> {
    await window.api.sales.setDelivered(r.id, true)
    toast.success('Đã đánh dấu đã giao', r.code ?? undefined)
    await load()
  }

  async function deleteInvoice(): Promise<void> {
    if (!confirmDelete) return
    setDeleting(true)
    try {
      const res = await window.api.sales.remove(confirmDelete.id)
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

  const columns: Column<SaleRow>[] = [
    { key: 'code', header: 'Mã', render: (r) => <span className="font-medium text-white">{r.code}</span> },
    { key: 'date', header: 'Ngày', render: (r) => formatDate(r.date) },
    { key: 'customerName', header: 'Khách', render: (r) => r.customerName || 'Khách lẻ' },
    { key: 'qty', header: 'SL', align: 'right', render: (r) => formatNumber(r.qty) },
    { key: 'finalTotal', header: 'Tổng', align: 'right', render: (r) => formatVND(r.finalTotal) },
    {
      key: 'source',
      header: 'Nguồn',
      render: (r) => {
        const b = SOURCE_BADGE[r.source ?? 'pos'] ?? { label: r.source ?? '—', cls: 'bg-white/10 text-slate-200' }
        return <span className={`rounded-full px-2 py-0.5 text-xs ${b.cls}`}>{b.label}</span>
      }
    },
    {
      key: 'delivered',
      header: 'Giao kính',
      render: (r) =>
        r.delivered ? (
          <span className="text-xs text-emerald-300">✓ Đã giao</span>
        ) : (
          <button
            onClick={() => markDelivered(r)}
            className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-1 text-xs text-amber-200 hover:bg-amber-500/25"
          >
            <Truck className="h-3.5 w-3.5" /> Chưa — đánh dấu giao
          </button>
        )
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1">
          <button onClick={() => view(r.id)} className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white">
            <Eye className="h-4 w-4" />
          </button>
          <button
            onClick={() => setConfirmDelete(r)}
            className="rounded-lg p-2 text-rose-300 hover:bg-rose-500/15"
            title="Xóa hóa đơn (ghi nhầm)"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )
    }
  ]

  return (
    <div className="space-y-4">
      <div className="glass-card flex flex-wrap items-end gap-3 p-4">
        <div>
          <label className="label">Nguồn</label>
          <select className="input w-44" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Tất cả</option>
            <option value="pos">Bán tại quầy</option>
            <option value="xuat-gong">Xuất kho (gọng)</option>
            <option value="xuat-trong">Xuất kho (tròng)</option>
            <option value="danh-ba">Danh bạ khách</option>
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
        <div className="flex gap-1.5">
          {(
            [
              ['Hôm nay', 'today'],
              ['Tuần này', 'week'],
              ['Tháng này', 'month'],
              ['Tất cả', 'all']
            ] as [string, string][]
          ).map(([label, k]) => (
            <button
              key={k}
              onClick={() => {
                const t = new Date()
                const iso = (d: Date): string => localISO(d)
                if (k === 'all') {
                  setFrom('')
                  setTo('')
                  return
                }
                let f = new Date(t)
                if (k === 'week') f.setDate(t.getDate() - ((t.getDay() + 6) % 7))
                else if (k === 'month') f = new Date(t.getFullYear(), t.getMonth(), 1)
                setFrom(iso(f))
                setTo(iso(t))
              }}
              className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/10"
            >
              {label}
            </button>
          ))}
        </div>
        <p className="ml-auto text-sm text-slate-400">{rows.length} đơn</p>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Chưa có đơn nào" />

      <Modal
        open={!!detail}
        title={`Hóa đơn ${detail?.invoice?.code ?? ''}`}
        onClose={() => setDetail(null)}
        footer={
          <>
            <button
              className="mr-auto inline-flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm font-medium text-rose-200 hover:bg-rose-500/20"
              onClick={() => {
                if (!detail) return
                setConfirmDelete({
                  id: detail.invoice.id,
                  code: detail.invoice.code,
                  customerName: detail.invoice.customerName,
                  source: detail.invoice.source
                } as SaleRow)
                setDetail(null)
              }}
            >
              <Trash2 className="h-4 w-4" /> Xóa hóa đơn
            </button>
            <button className="btn-ghost" onClick={() => setDetail(null)}>
              Đóng
            </button>
            <button className="btn-primary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> In
            </button>
          </>
        }
      >
        {detail && <Receipt invoice={detail.invoice} items={detail.items} prescription={detail.prescription} />}
      </Modal>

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
          Xóa hẳn hóa đơn <span className="font-medium text-white">{confirmDelete?.code}</span>
          {confirmDelete?.customerName ? ` của ${confirmDelete.customerName}` : ''}?
        </p>
        {(!confirmDelete?.source || confirmDelete.source === 'pos') && (
          <p className="mt-2 text-sm text-amber-300">Tồn kho đã trừ khi tạo hóa đơn này sẽ được hoàn lại tự động.</p>
        )}
        <p className="mt-2 text-xs text-rose-300">Thao tác này không thể hoàn tác.</p>
      </Modal>
    </div>
  )
}