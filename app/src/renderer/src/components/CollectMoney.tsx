import { useEffect, useRef, useState } from 'react'
import { Truck, Wallet } from 'lucide-react'
import Modal from './Modal'
import MoneyInput from './MoneyInput'
import { useToast } from './Toast'
import { formatVND } from '../lib/format'
import { PAYMENTS } from '../lib/payments'
import { focusInvalidField } from '../lib/fieldValidation'

export type Owing = Pick<OwingRow, 'id' | 'code' | 'finalTotal' | 'paid' | 'customerName'>
interface Props {
  order: Owing | null
  /** Đang bấm "Đã giao": thu xong thì ghi luôn là đã giao, hoặc giao trước thu sau. */
  delivering?: boolean
  onClose: () => void
  onDone: () => void
  onDeliverUnpaid?: () => void
}

export default function CollectMoney({ order, delivering = false, onClose, onDone, onDeliverUnpaid }: Props): JSX.Element {
  const toast = useToast()
  const form = useRef<HTMLDivElement>(null)
  const left = order ? order.finalTotal - order.paid : 0
  const [amount, setAmount] = useState(0)
  const [method, setMethod] = useState(PAYMENTS[0])
  const [saving, setSaving] = useState(false)
  useEffect(() => { setAmount(left); setMethod(PAYMENTS[0]) }, [order?.id, left])
  const valid = amount > 0 && amount <= left

  async function collect(): Promise<void> {
    if (!order || !valid || saving || focusInvalidField(form.current)) return
    setSaving(true)
    try {
      const res = await window.api.sales.collect({ id: order.id, amount, method, expectedPaid: order.paid, deliver: delivering })
      if (!res.ok) throw new Error(res.error)
      toast.success(`Đã thu ${formatVND(amount)}`, res.left ? `Còn thiếu ${formatVND(res.left)}` : 'Khách đã trả đủ')
      onDone()
    } catch (error) {
      toast.error('Chưa thu được', error instanceof Error ? error.message : String(error))
      // Có thể máy khác đã thu: tải lại để hiện đúng số còn thiếu.
      onDone()
    } finally { setSaving(false) }
  }
  return (
    <Modal open={!!order} busy={saving} title={`Thu tiền ${order?.code ?? ''}`} onClose={onClose} footer={
      <>
        {delivering && onDeliverUnpaid
          ? <button type="button" className="btn-ghost" disabled={saving} onClick={onDeliverUnpaid}><Truck aria-hidden="true" className="h-5 w-5" /> Giao, thu sau</button>
          : <button type="button" className="btn-ghost" disabled={saving} onClick={onClose}>Hủy</button>}
        <button type="button" className="btn-primary" disabled={saving || !valid} onClick={() => void collect()}>
          <Wallet aria-hidden="true" className="h-5 w-5" /> {saving ? 'Đang ghi...' : delivering ? 'Thu & giao' : 'Đã thu'}
        </button>
      </>
    }>
      <div ref={form} className="space-y-4 text-lg">
        <p className="text-slate-100">{order?.customerName || 'Khách lẻ'} còn thiếu <b className="text-amber-200">{formatVND(left)}</b></p>
        <label className="block"><span className="label">Khách đưa</span>
          <MoneyInput aria-label="Số tiền thu" className="input text-right text-xl" value={amount} onValue={setAmount} problem={amount > left ? 'Lớn hơn số còn thiếu' : undefined} />
        </label>
        <select aria-label="Cách trả tiền" className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
          {PAYMENTS.map((p) => <option key={p}>{p}</option>)}
        </select>
      </div>
    </Modal>
  )
}
