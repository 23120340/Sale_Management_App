import { CheckCircle2 } from 'lucide-react'
import { formatVND } from '../lib/format'

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Props {
  invoice: any
  items: any[]
  prescription: any
}

export default function Receipt({ invoice, items, prescription }: Props): JSX.Element {
  return (
    <div id="receipt" className="rounded-xl bg-white p-6 text-slate-900">
      <div className="mb-1 flex items-center justify-center gap-2 text-center">
        <CheckCircle2 className="h-5 w-5 text-emerald-600" />
        <h2 className="font-heading text-3xl tracking-wide">CỬA HÀNG MẮT KÍNH</h2>
      </div>
      <p className="mb-4 text-center text-xs text-slate-500">
        Hóa đơn {invoice?.code} · {invoice?.date}
      </p>
      <div className="mb-3 text-sm">
        <p>Khách hàng: {invoice?.customerName || 'Khách lẻ'}</p>
        {invoice?.customerPhone && <p>SĐT: {invoice.customerPhone}</p>}
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-300 text-left text-xs uppercase text-slate-500">
            <th className="py-1">Sản phẩm</th>
            <th className="py-1 text-center">SL</th>
            <th className="py-1 text-right">Đơn giá</th>
            <th className="py-1 text-right">Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.id} className="border-b border-slate-100">
              <td className="py-1">
                {it.productName || it.line_type || 'SP'}
                {it.line_type ? <span className="text-xs text-slate-400"> · {it.line_type}</span> : null}
              </td>
              <td className="py-1 text-center">{it.quantity}</td>
              <td className="py-1 text-right">{formatVND(it.unit_price)}</td>
              <td className="py-1 text-right">{formatVND(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {prescription && (
        <div className="mt-3 rounded-lg bg-slate-50 p-2 text-xs">
          <p className="font-semibold">Đơn kính</p>
          <p>
            Mắt P: {prescription.sph_od || '—'}/{prescription.cyl_od || '—'} · Mắt T:{' '}
            {prescription.sph_os || '—'}/{prescription.cyl_os || '—'}
            {prescription.pd ? ` · PD ${prescription.pd}` : ''}
          </p>
        </div>
      )}
      <div className="mt-3 space-y-1 text-sm">
        <div className="flex justify-between">
          <span>Giảm giá</span>
          <span>{formatVND(invoice?.discount)}</span>
        </div>
        <div className="flex justify-between text-lg font-bold">
          <span>Tổng cộng</span>
          <span>{formatVND(invoice?.final_total)}</span>
        </div>
      </div>
      <p className="mt-5 text-center text-xs text-slate-500">Cảm ơn quý khách!</p>
    </div>
  )
}
