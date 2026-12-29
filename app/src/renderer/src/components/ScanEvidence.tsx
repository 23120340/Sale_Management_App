import { useEffect, useState } from 'react'
import type { LabelFields } from '../../../shared/scan'
import { labelSummary } from '../lib/labelSummary'

/** Thông tin tem đã dùng để bán trong hóa đơn. Ảnh tem đã xóa khi bán xong; chỉ còn thông tin đọc được. */
export default function ScanEvidence({ invoiceId }: { invoiceId: number }): JSX.Element | null {
  const [items, setItems] = useState<{ id: string; fields: LabelFields | null; invoiceCode: string; sides: number; quantity: number }[]>([])
  useEffect(() => {
    let cancelled = false
    setItems([])
    void window.api.scan.invoiceEvidence(invoiceId).then((rows) => { if (!cancelled) setItems(rows) }).catch(() => {})
    return () => { cancelled = true }
  }, [invoiceId])
  if (!items.length) return null
  return (
    <details className="mt-4 rounded border border-slate-300 p-3 text-slate-800 print:hidden">
      <summary className="cursor-pointer py-2 font-semibold">Thông tin tem · {items.length} tem</summary>
      {items.map((item) => {
        const s = labelSummary(item.fields)
        return (
          <dl key={item.id} className="my-3 grid grid-cols-[9rem_1fr] gap-x-2 gap-y-1 border-t border-slate-200 pt-3">
            <dt>Số lượng</dt><dd>{item.quantity}</dd>
            <dt>Công ty quét được</dt><dd>{s.company || '—'}</dd>
            <dt>Hiệu quét được</dt><dd>{s.brand || '—'}</dd>
            <dt>Chất liệu quét được</dt><dd>{s.material || '—'}</dd>
            <dt>Giá quét được</dt><dd>{s.price || '—'}</dd>
            <dt>Mã quét được</dt><dd>{s.code || '—'}</dd>
          </dl>
        )
      })}
    </details>
  )
}
