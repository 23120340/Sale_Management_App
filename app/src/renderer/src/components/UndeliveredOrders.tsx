import { useEffect, useState } from 'react'
import { Truck, Glasses } from 'lucide-react'
import DataTable, { type Column } from './DataTable'
import { useToast } from './Toast'
import { formatVND, formatDate } from '../lib/format'

export default function UndeliveredOrders(): JSX.Element {
  const toast = useToast()
  const [rows, setRows] = useState<UndeliveredRow[]>([])
  const [loading, setLoading] = useState(true)

  async function load(): Promise<void> {
    setLoading(true)
    setRows(await window.api.sales.undelivered())
    setLoading(false)
  }

  useEffect(() => {
    load()
  }, [])

  async function deliver(r: UndeliveredRow): Promise<void> {
    await window.api.sales.setDelivered(r.id, true)
    await load()
    toast.success('Đã giao kính cho khách', r.customerName ?? r.code ?? undefined)
  }

  const columns: Column<UndeliveredRow>[] = [
    { key: 'code', header: 'Mã đơn', render: (r) => <span className="font-medium text-white">{r.code}</span> },
    { key: 'date', header: 'Ngày đặt', render: (r) => formatDate(r.date) },
    {
      key: 'customerName',
      header: 'Khách hàng',
      render: (r) => (
        <div>
          <p className="text-white">{r.customerName || 'Khách lẻ'}</p>
          <p className="text-xs text-slate-400">{r.customerPhone || '—'}</p>
        </div>
      )
    },
    { key: 'items', header: 'Sản phẩm', render: (r) => <span className="text-slate-300">{r.items || '—'}</span> },
    {
      key: 'rx',
      header: 'Số độ',
      render: (r) =>
        r.sphOd || r.sphOs || r.rxNote ? (
          <span className="text-xs text-accent-300">
            {r.sphOd || '—'} / {r.sphOs || '—'}
            {r.rxNote ? ` · ${r.rxNote}` : ''}
          </span>
        ) : (
          '—'
        )
    },
    { key: 'finalTotal', header: 'Tổng', align: 'right', render: (r) => formatVND(r.finalTotal) },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <button
          onClick={() => deliver(r)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
        >
          <Truck className="h-3.5 w-3.5" /> Đã giao
        </button>
      )
    }
  ]

  return (
    <div className="space-y-4">
      <div className="glass-card flex items-center gap-3 p-4">
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-amber-500/15">
          <Glasses className="h-5 w-5 text-amber-300" />
        </div>
        <div>
          <p className="text-sm text-slate-300">Đơn kính chưa giao cho khách</p>
          <p className="text-2xl font-bold text-white">{rows.length}</p>
        </div>
        <p className="ml-auto max-w-md text-right text-xs text-slate-500">
          Danh sách các đơn đã bán nhưng kính chưa giao (đang chờ lắp). Bấm “Đã giao” khi trả kính cho khách.
        </p>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        loading={loading}
        rowKey={(r) => r.id}
        empty="Không có đơn nào đang chờ giao"
      />
    </div>
  )
}
