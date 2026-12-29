import { useEffect, useRef, useState } from 'react'
import { Printer, Truck, Eye, Trash2, Wallet } from 'lucide-react'
import DataTable, { type Column } from './DataTable'
import Modal from './Modal'
import Receipt from './Receipt'
import RowActions from './RowActions'
import { useToast } from './Toast'
import { useOwner } from './OwnerPin'
import CollectMoney, { type Owing } from './CollectMoney'
import { formatVND, formatNumber, formatDate, localISO } from '../lib/format'
import { isSale, sourceLabel } from '../lib/invoiceSource'

const SOURCE_CLS: Record<string, string> = {
  pos: 'text-brand-200',
  'xuat-gong': 'text-violet-200',
  'xuat-trong': 'text-accent-300',
  'tra-ncc': 'text-amber-200',
  'dieu-chinh': 'text-amber-200'
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function SalesHistory(): JSX.Element {
  const toast = useToast()
  const unlock = useOwner()
  const loadRequest = useRef(0)
  const [rows, setRows] = useState<SaleRow[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [source, setSource] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [detail, setDetail] = useState<{ invoice: any; items: any[]; prescription: any } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<{ id: number; code: string | null; customerName: string | null; source: string | null } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [collecting, setCollecting] = useState<{ order: Owing; delivering: boolean } | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)

  async function load(): Promise<void> {
    const request = ++loadRequest.current
    setLoading(true)
    try {
      // Lấy đủ (không dừng ở 500 dòng) để số đơn hiện bên trên là số thật; bảng tự chia từng trang.
      const result = await window.api.sales.list({ source: source || undefined, from: from || undefined, to: to || undefined, limit: 100000 })
      if (request === loadRequest.current) { setRows(result); setFailed(false) }
    } catch (error) {
      if (request === loadRequest.current) { setRows([]); setFailed(true); toast.error('Chưa tải được đơn hàng', String(error)) }
    } finally {
      if (request === loadRequest.current) setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, from, to])

  async function view(id: number): Promise<void> {
    try { setDetail(await window.api.sales.get(id)) }
    catch (error) { toast.error('Chưa mở được đơn', String(error)) }
  }

  async function markDelivered(r: SaleRow): Promise<void> {
    if (busyId !== null) return
    setBusyId(r.id)
    try {
      await window.api.sales.setDelivered(r.id, true)
      toast.success('Đã giao kính', r.code ?? undefined)
      await load()
    } catch (error) {
      toast.error('Chưa ghi được là đã giao', String(error))
    } finally {
      setBusyId(null)
    }
  }

  async function deleteInvoice(): Promise<void> {
    if (!confirmDelete || deleting || !(await unlock())) return
    setDeleting(true)
    try {
      const res = await window.api.sales.remove(confirmDelete.id)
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

  const owes = (r: SaleRow): boolean => (r.source ?? 'pos') === 'pos' && r.status !== 'cancelled' && r.paid < r.finalTotal

  const columns: Column<SaleRow>[] = [
    {
      key: 'code',
      header: 'Mã',
      render: (r) => (
        <div className="whitespace-nowrap">
          <p className="font-semibold text-white">{r.code}</p>
          <p className={`text-sm ${SOURCE_CLS[r.source ?? 'pos'] ?? 'text-slate-300'}`}>{sourceLabel(r.source)}</p>
        </div>
      )
    },
    { key: 'date', header: 'Ngày', render: (r) => <span className="whitespace-nowrap">{formatDate(r.date)}</span> },
    {
      key: 'customerName',
      header: 'Khách / đối tác',
      render: (r) => r.source === 'tra-ncc' ? r.supplierName || 'Nhà cung cấp chưa xác định' : r.source === 'dieu-chinh' ? r.supplierName || '—' : r.customerName || 'Khách lẻ'
    },
    {
      key: 'finalTotal',
      header: 'Tổng',
      align: 'right',
      render: (r) => (
        <div>
          <p className="font-semibold text-white">{formatVND(r.finalTotal)}</p>
          <p className="text-sm text-slate-300">{formatNumber(r.qty)} cái</p>
          {owes(r) && <p className="whitespace-nowrap text-sm font-semibold text-amber-200">Thiếu {formatVND(r.finalTotal - r.paid)}</p>}
        </div>
      )
    },
    {
      key: 'delivered',
      header: 'Giao kính',
      render: (r) =>
        !isSale(r.source) ? '—' : r.delivered ? (
          <span className="whitespace-nowrap text-sm text-emerald-300">✓ Đã giao</span>
        ) : (
          <button type="button" disabled={busyId !== null} onClick={() => owes(r) ? setCollecting({ order: r, delivering: true }) : void markDelivered(r)} className="btn-row whitespace-nowrap border-amber-400/40 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25">
            <Truck aria-hidden="true" className="h-5 w-5" /> Đã giao
          </button>
        )
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <RowActions subject={`hóa đơn ${r.code ?? ''}`} onRemove={isSale(r.source) ? () => setConfirmDelete(r) : undefined}>
          <button type="button" aria-label={`Xem ${r.code ?? ''}`} onClick={() => view(r.id)} className="btn-row">
            <Eye aria-hidden="true" className="h-5 w-5" /> Xem
          </button>
        </RowActions>
      )
    }
  ]

  function quickRange(kind: string): void {
    if (kind === 'all') { setFrom(''); setTo(''); return }
    const now = new Date()
    let first = new Date(now)
    if (kind === 'week') first.setDate(now.getDate() - ((now.getDay() + 6) % 7))
    else if (kind === 'month') first = new Date(now.getFullYear(), now.getMonth(), 1)
    setFrom(localISO(first))
    setTo(localISO(now))
  }

  const detailSource = detail?.invoice?.source as string | null | undefined

  return (
    <div className="space-y-4">
      <div className="glass-card flex flex-wrap items-end gap-3 p-4">
        <div>
          <label className="label" htmlFor="history-source">Nguồn</label>
          <select id="history-source" className="input w-56" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Tất cả</option>
            <option value="pos">Bán tại quầy</option>
            <option value="xuat-gong">Xuất kho (gọng)</option>
            <option value="xuat-trong">Xuất kho (tròng)</option>
            <option value="dieu-chinh">Điều chỉnh tồn</option>
            <option value="tra-ncc">Trả nhà cung cấp</option>
            <option value="danh-ba">Danh bạ khách</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="history-from">Từ ngày</label>
          <input id="history-from" type="date" className="input w-44" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="history-to">Đến ngày</label>
          <input id="history-to" type="date" className="input w-44" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          {([['Hôm nay', 'today'], ['Tuần này', 'week'], ['Tháng này', 'month'], ['Tất cả', 'all']] as [string, string][]).map(([label, kind]) => (
            <button key={kind} type="button" onClick={() => quickRange(kind)} className="btn-ghost">{label}</button>
          ))}
        </div>
        <p className="ml-auto text-base text-slate-200">{failed ? '—' : formatNumber(rows.length)} đơn</p>
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Chưa có đơn nào" onRetry={failed ? load : undefined} />

      <Modal
        open={!!detail}
        title={`${detailSource === 'tra-ncc' ? 'Phiếu trả nhà cung cấp' : detailSource === 'dieu-chinh' ? 'Phiếu điều chỉnh tồn' : 'Hóa đơn'} ${detail?.invoice?.code ?? ''}`}
        onClose={() => setDetail(null)}
        width="max-w-2xl"
        footer={
          <>
            {isSale(detailSource) && (
              <button
                type="button"
                className="btn-danger mr-auto"
                onClick={() => {
                  if (!detail) return
                  setConfirmDelete({ id: detail.invoice.id, code: detail.invoice.code, customerName: detail.invoice.customerName, source: detail.invoice.source })
                  setDetail(null)
                }}
              >
                <Trash2 aria-hidden="true" className="h-5 w-5" /> Xóa hóa đơn
              </button>
            )}
            <button type="button" className="btn-ghost" onClick={() => setDetail(null)}>
              Đóng
            </button>
            {detail && (detailSource ?? 'pos') === 'pos' && detail.invoice.status !== 'cancelled' && detail.invoice.paid < detail.invoice.final_total && (
              <button type="button" className="btn-ghost" onClick={() => {
                const { id, code, paid, final_total, customerName } = detail.invoice
                setCollecting({ order: { id, code, paid, finalTotal: final_total, customerName }, delivering: false })
                setDetail(null)
              }}>
                <Wallet aria-hidden="true" className="h-5 w-5" /> Thu tiền
              </button>
            )}
            <button type="button" className="btn-primary" onClick={() => window.print()}>
              <Printer aria-hidden="true" className="h-5 w-5" /> In
            </button>
          </>
        }
      >
        {detail && <Receipt invoice={detail.invoice} items={detail.items} prescription={detail.prescription} />}
      </Modal>

      <DeleteInvoiceDialog target={confirmDelete} deleting={deleting} onClose={() => setConfirmDelete(null)} onConfirm={deleteInvoice} />
      <CollectMoney order={collecting?.order ?? null} delivering={collecting?.delivering} onClose={() => setCollecting(null)}
        onDone={() => { setCollecting(null); void load() }}
        onDeliverUnpaid={() => { const row = rows.find((r) => r.id === collecting?.order.id); setCollecting(null); if (row) void markDelivered(row) }} />
    </div>
  )
}

interface DeleteInvoiceProps {
  target: { code: string | null; customerName?: string | null; source: string | null } | null
  deleting: boolean
  onClose: () => void
  onConfirm: () => void
  /** Xóa từ một dòng hàng: nhắc rằng cả đơn sẽ mất, không chỉ dòng đó. */
  wholeInvoice?: boolean
}

export function DeleteInvoiceDialog({ target, deleting, onClose, onConfirm, wholeInvoice }: DeleteInvoiceProps): JSX.Element {
  return (
    <Modal
      open={!!target}
      title="Xóa hóa đơn ghi nhầm"
      busy={deleting}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Hủy
          </button>
          <button type="button" className="btn bg-rose-600 text-white hover:bg-rose-500" onClick={onConfirm}>
            <Trash2 aria-hidden="true" className="h-5 w-5" /> {deleting ? 'Đang xóa...' : 'Xóa hẳn'}
          </button>
        </>
      }
    >
      <p className="text-base text-slate-100">
        Xóa hẳn hóa đơn <b className="text-white">{target?.code}</b>{target?.customerName ? ` của ${target.customerName}` : ''}?
      </p>
      {wholeInvoice && <p className="mt-2 text-base text-amber-200">Cả hóa đơn sẽ bị xóa, gồm mọi món trong đó.</p>}
      {(!target?.source || target.source === 'pos') && <p className="mt-2 text-base text-amber-200">Hàng được trả lại tồn kho.</p>}
      <p className="mt-2 text-base text-rose-300">Không hoàn tác được.</p>
    </Modal>
  )
}
