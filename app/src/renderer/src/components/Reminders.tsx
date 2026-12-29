import { useEffect, useRef, useState } from 'react'
import { PhoneCall } from 'lucide-react'
import DataTable, { type Column } from './DataTable'
import { useToast } from './Toast'
import { formatDate, formatNumber } from '../lib/format'

const RANGES: [number, string][] = [[6, '6 tháng'], [12, '1 năm'], [24, '2 năm']]

/** Khách lâu chưa đo lại mắt; bấm "Đã gọi" thì 3 tháng sau mới hiện lại. */
export default function Reminders(): JSX.Element {
  const toast = useToast()
  const request = useRef(0)
  const [months, setMonths] = useState(12)
  // Nút Hoàn tác còn trên màn hình sau khi đổi mốc, nên phải đọc mốc đang chọn chứ không phải mốc lúc bấm.
  const range = useRef(months)
  range.current = months
  const [rows, setRows] = useState<ReminderRow[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)

  async function load(): Promise<void> {
    const mine = ++request.current
    setLoading(true)
    try { const result = await window.api.reminders.list(range.current); if (mine === request.current) { setRows(result); setFailed(false) } }
    catch (error) { if (mine === request.current) { setRows([]); setFailed(true); toast.error('Chưa tải được danh sách', String(error)) } }
    finally { if (mine === request.current) setLoading(false) }
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [months])

  async function called(r: ReminderRow): Promise<void> {
    if (busyId !== null) return
    setBusyId(r.id)
    try {
      const { id } = await window.api.reminders.done(r.id)
      toast.notify('Đã ghi là đã gọi', { type: 'success', detail: r.name, action: { label: 'Hoàn tác', onClick: () => void window.api.reminders.undo(id).then(load).catch((error) => toast.error('Chưa hoàn tác được', String(error))) } })
      await load()
    } catch (error) { toast.error('Chưa ghi được', String(error)) }
    finally { setBusyId(null) }
  }

  const columns: Column<ReminderRow>[] = [
    { key: 'name', header: 'Khách', render: (r) => <span className="font-semibold text-white">{r.name}</span> },
    { key: 'phone', header: 'Điện thoại', render: (r) => <span className="whitespace-nowrap text-lg font-semibold text-brand-100">{r.phone}</span> },
    { key: 'lastRxDate', header: 'Đo mắt', render: (r) => <span className="whitespace-nowrap">{formatDate(r.lastRxDate)}</span> },
    { key: 'lastSeenDate', header: 'Ghé gần nhất', render: (r) => <span className="whitespace-nowrap">{formatDate(r.lastSeenDate)}</span> },
    { key: 'actions', header: '', align: 'right', render: (r) => (
      <button type="button" aria-label={`Đã gọi ${r.name}`} disabled={busyId !== null} onClick={() => void called(r)} className="btn-row whitespace-nowrap border-emerald-400/40 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25">
        <PhoneCall aria-hidden="true" className="h-5 w-5" /> Đã gọi
      </button>
    ) }
  ]
  return (
    <div data-reminders className="space-y-4">
      <div className="glass-card flex flex-wrap items-center gap-3 p-4">
        <p className="text-base text-slate-200"><b className="text-2xl text-white">{failed ? '—' : formatNumber(rows.length)}</b> khách chưa quay lại hơn</p>
        <div className="flex flex-wrap gap-2">
          {RANGES.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={months === value} onClick={() => setMonths(value)} className={months === value ? 'btn-primary' : 'btn-ghost'}>{label}</button>
          ))}
        </div>
      </div>
      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty="Không có khách nào cần gọi" onRetry={failed ? load : undefined} />
    </div>
  )
}
