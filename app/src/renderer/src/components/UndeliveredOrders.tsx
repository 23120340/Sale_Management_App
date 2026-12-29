import { useEffect, useState } from 'react'
import { Truck, Glasses, Wallet } from 'lucide-react'
import DataTable, { type Column } from './DataTable'
import { useToast } from './Toast'
import CollectMoney from './CollectMoney'
import { formatVND, formatDate, formatNumber } from '../lib/format'
import { powerText } from '../../../shared/lensPower'

export default function UndeliveredOrders(): JSX.Element {
  const toast = useToast()
  const [rows, setRows] = useState<UndeliveredRow[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [debts, setDebts] = useState<OwingRow[]>([])
  const [collecting, setCollecting] = useState<{ order: OwingRow; delivering: boolean } | null>(null)

  async function load(): Promise<void> {
    setLoading(true)
    try {
      const [waiting, owing] = await Promise.all([window.api.sales.undelivered(), window.api.sales.debts()])
      setRows(waiting); setDebts(owing); setFailed(false)
    }
    catch (error) { setFailed(true); toast.error('Chưa tải được đơn chờ giao', String(error)) }
    finally { setLoading(false) }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function undo(r: UndeliveredRow): Promise<void> {
    try { await window.api.sales.setDelivered(r.id, false); await load() }
    catch (error) { toast.error('Chưa hoàn tác được', String(error)) }
  }

  async function deliver(r: UndeliveredRow): Promise<void> {
    if (busyId !== null) return
    setBusyId(r.id)
    try {
      await window.api.sales.setDelivered(r.id, true)
      // Bấm nhầm dòng là chuyện dễ xảy ra, mà dòng đã giao thì biến khỏi danh sách này.
      toast.notify('Đã giao kính cho khách', { type: 'success', detail: r.customerName ?? r.code ?? undefined, action: { label: 'Hoàn tác', onClick: () => void undo(r) } })
      await load()
    } catch (error) {
      toast.error('Chưa ghi được là đã giao', String(error))
    } finally {
      setBusyId(null)
    }
  }

  const owes = (r: OwingRow): number => Math.max(0, r.finalTotal - r.paid)
  const totalOwed = [...rows, ...debts].reduce((sum, r) => sum + owes(r), 0)
  const totalCell = (r: OwingRow): JSX.Element => (
    <div className="whitespace-nowrap">
      <p>{formatVND(r.finalTotal)}</p>
      {owes(r) > 0 && <p className="text-sm font-semibold text-amber-200">Thiếu {formatVND(owes(r))}</p>}
    </div>
  )
  const debtColumns: Column<OwingRow>[] = [
    { key: 'code', header: 'Đơn', render: (r) => <div className="whitespace-nowrap"><p className="font-semibold text-white">{r.code}</p><p className="text-sm text-slate-300">{formatDate(r.date)}</p></div> },
    { key: 'customerName', header: 'Khách hàng', render: (r) => <div><p className="font-semibold text-white">{r.customerName || 'Khách lẻ'}</p><p className="text-sm text-slate-300">{r.customerPhone || '—'}</p></div> },
    { key: 'finalTotal', header: 'Tổng', align: 'right', render: totalCell },
    { key: 'actions', header: '', align: 'right', render: (r) => (
      <button type="button" onClick={() => setCollecting({ order: r, delivering: false })} className="btn-row whitespace-nowrap"><Wallet aria-hidden="true" className="h-5 w-5" /> Thu tiền</button>
    ) }
  ]

  const columns: Column<UndeliveredRow>[] = [
    {
      key: 'code',
      header: 'Đơn',
      render: (r) => (
        <div className="whitespace-nowrap">
          <p className="font-semibold text-white">{r.code}</p>
          <p className="text-sm text-slate-300">{formatDate(r.date)}</p>
        </div>
      )
    },
    {
      key: 'customerName',
      header: 'Khách hàng',
      render: (r) => (
        <div>
          <p className="font-semibold text-white">{r.customerName || 'Khách lẻ'}</p>
          <p className="text-sm text-slate-300">{r.customerPhone || '—'}</p>
        </div>
      )
    },
    { key: 'items', header: 'Sản phẩm', render: (r) => <span className="text-slate-200">{r.items || '—'}</span> },
    {
      key: 'rx',
      header: 'Số độ',
      render: (r) =>
        r.sphOd || r.sphOs || r.rxNote ? (
          <div className="text-sm text-accent-300">
            <p className="whitespace-nowrap">P {powerText(r.sphOd) || '—'} · T {powerText(r.sphOs) || '—'}</p>
            {r.rxNote && <p className="line-clamp-2 max-w-[14rem]" title={r.rxNote}>{r.rxNote}</p>}
          </div>
        ) : (
          '—'
        )
    },
    { key: 'finalTotal', header: 'Tổng', align: 'right', render: totalCell },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <button type="button" disabled={busyId !== null} onClick={() => owes(r) > 0 ? setCollecting({ order: r, delivering: true }) : void deliver(r)} className="btn-row whitespace-nowrap border-emerald-400/40 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25">
          <Truck aria-hidden="true" className="h-5 w-5" /> Đã giao
        </button>
      )
    }
  ]

  return (
    <div className="space-y-4">
      <div className="glass-card flex items-center gap-3 p-4">
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-amber-500/15">
          <Glasses aria-hidden="true" className="h-6 w-6 text-amber-300" />
        </div>
        <p className="text-2xl font-bold text-white">{failed && !rows.length ? '—' : formatNumber(rows.length)}</p>
        <p className="text-base text-slate-200">đơn chờ giao kính cho khách</p>
        {totalOwed > 0 && <p className="ml-auto text-base text-slate-200">Khách còn thiếu <b className="text-xl text-amber-200">{formatVND(totalOwed)}</b></p>}
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        rowKey={(r) => r.id}
        empty="Không có đơn nào đang chờ giao"
        onRetry={failed ? load : undefined}
      />

      {debts.length > 0 && (
        <div data-debts className="space-y-3">
          <h2 className="text-2xl text-white">Đã giao, còn thiếu tiền</h2>
          <DataTable columns={debtColumns} rows={debts} rowKey={(r) => r.id} empty="" />
        </div>
      )}

      <CollectMoney order={collecting?.order ?? null} delivering={collecting?.delivering} onClose={() => setCollecting(null)}
        onDone={() => { setCollecting(null); void load() }}
        onDeliverUnpaid={() => { const row = rows.find((r) => r.id === collecting?.order.id); setCollecting(null); if (row) void deliver(row) }} />
    </div>
  )
}
