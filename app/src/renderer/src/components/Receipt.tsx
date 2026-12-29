import { useEffect, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { powerText } from '../../../shared/lensPower'
import { formatDate, formatVND } from '../lib/format'
import ScanEvidence from './ScanEvidence'

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Props {
  invoice: any
  items: any[]
  prescription: any
}

const DEFAULT_SHOP_NAME = 'CỬA HÀNG MẮT KÍNH'

/** Độ của dòng tròng: "Mắt phải · -2.00 / ADD +1.50", "-2.00 / loạn -0.50". */
function degreeText(it: any): string {
  const sph = powerText(it.sph)
  const power = !sph ? '' : it.add_power ? `${sph} / ADD ${powerText(it.add_power)}` : it.cyl && Number(it.cyl) !== 0 ? `${sph} / loạn ${powerText(it.cyl)}` : sph
  return [it.eye === 'L' ? 'Mắt trái' : it.eye === 'R' ? 'Mắt phải' : '', power].filter(Boolean).join(' · ')
}

function PrescriptionTable({ rx }: { rx: any }): JSX.Element | null {
  const eyes = [
    { name: 'Phải', sph: powerText(rx.sph_od), cyl: powerText(rx.cyl_od), axis: rx.axis_od, add: powerText(rx.add_od) },
    { name: 'Trái', sph: powerText(rx.sph_os), cyl: powerText(rx.cyl_os), axis: rx.axis_os, add: powerText(rx.add_os) }
  ]
  const measured = eyes.some((eye) => eye.sph || eye.cyl || eye.axis || eye.add)
  if (!measured && !rx.pd) return null
  return (
    <div data-together className="mt-3 rounded-lg bg-slate-50 p-3 text-sm print:px-0">
      <p className="mb-1 font-semibold">Đơn kính{rx.pd ? ` · PD ${rx.pd}` : ''}</p>
      {measured && (
        <table className="w-full text-center text-sm">
          <thead>
            <tr className="text-slate-600"><th className="py-0.5 text-left font-normal">Mắt</th><th className="font-normal">Cầu</th><th className="font-normal">Loạn</th><th className="font-normal">Trục</th><th className="font-normal">ADD</th></tr>
          </thead>
          <tbody>
            {eyes.map((eye) => (
              <tr key={eye.name}><td className="py-0.5 text-left">{eye.name}</td><td>{eye.sph || '—'}</td><td>{eye.cyl || '—'}</td><td>{eye.axis || '—'}</td><td>{eye.add || '—'}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export default function Receipt({ invoice, items, prescription }: Props): JSX.Element {
  const supplierReturn = invoice?.source === 'tra-ncc'
  const adjustment = invoice?.source === 'dieu-chinh'
  const sale = !supplierReturn && !adjustment
  const [shop, setShop] = useState<Record<string, string>>({})
  useEffect(() => {
    let alive = true
    window.api.settings.all().then((value) => { if (alive) setShop(value) }).catch(() => {})
    return () => { alive = false }
  }, [])
  const address = shop.shopAddress?.trim(), phone = shop.shopPhone?.trim()
  const discount = Number(invoice?.discount ?? 0)
  return (
    <div id="receipt" className="rounded-xl bg-white p-6 text-slate-900">
      <div className="flex items-center justify-center gap-2 text-center">
        <CheckCircle2 aria-hidden="true" className="h-5 w-5 text-emerald-600 print:hidden" />
        <h2 className="font-heading text-3xl tracking-wide">{shop.shopName?.trim() || DEFAULT_SHOP_NAME}</h2>
      </div>
      {(address || phone) && (
        <p className="mt-1 text-center text-sm text-slate-600">
          {address}{address && phone && ' · '}{phone && <span className="whitespace-nowrap">ĐT: {phone}</span>}
        </p>
      )}
      <p className="mb-4 mt-1 text-center text-sm text-slate-600">
        {supplierReturn ? 'Phiếu trả nhà cung cấp' : adjustment ? 'Phiếu điều chỉnh tồn' : 'Hóa đơn'} {invoice?.code} · {formatDate(invoice?.date)}
      </p>
      <div className="mb-3 text-base">
        <p>{supplierReturn ? `Nhà cung cấp: ${invoice?.supplierName || 'Chưa xác định từ chứng từ gốc'}` : adjustment ? `Lý do: ${invoice?.note || '—'}` : `Khách hàng: ${invoice?.customerName || 'Khách lẻ'}`}</p>
        {invoice?.customerPhone && <p>SĐT: {invoice.customerPhone}</p>}
      </div>
      <table className="w-full text-base">
        <thead>
          <tr className="border-b border-slate-300 text-left text-sm text-slate-600">
            <th className="py-1 font-semibold">Sản phẩm</th>
            <th className="receipt-wide px-2 py-1 text-center font-semibold">SL</th>
            <th className="receipt-wide py-1 text-right font-semibold">Đơn giá</th>
            <th className="py-1 pl-2 text-right font-semibold">Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => {
            const degree = degreeText(it)
            return (
              <tr key={it.id} className="border-b border-slate-200 align-top">
                <td className="py-1.5">
                  {it.productName || it.line_type || 'SP'}
                  {(it.line_type || degree) && <span className="block text-sm text-slate-600">{[it.line_type, degree].filter(Boolean).join(' · ')}</span>}
                  <span className="receipt-narrow text-sm">{it.quantity} × {formatVND(it.unit_price)}</span>
                </td>
                <td className="receipt-wide px-2 py-1.5 text-center">{it.quantity}</td>
                <td className="receipt-wide whitespace-nowrap py-1.5 text-right">{formatVND(it.unit_price)}</td>
                <td className="whitespace-nowrap py-1.5 pl-2 text-right">{formatVND(it.amount)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {prescription && <PrescriptionTable rx={prescription} />}
      <div data-together className="mt-3 space-y-1 text-base">
        {discount > 0 && (
          <>
            <div className="flex justify-between">
              <span>Tạm tính</span>
              <span>{formatVND(invoice?.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>Giảm giá</span>
              <span>-{formatVND(discount)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between text-lg font-bold">
          <span>{supplierReturn ? 'Giá trị hàng trả' : adjustment ? 'Giá trị điều chỉnh' : 'Tổng cộng'}</span>
          <span>{formatVND(invoice?.final_total)}</span>
        </div>
        {sale && Number(invoice?.paid) < Number(invoice?.final_total) && (
          <>
            <div className="flex justify-between">
              <span>Đã trả</span>
              <span>{formatVND(invoice.paid)}</span>
            </div>
            <div className="flex justify-between text-lg font-bold">
              <span>Còn thiếu</span>
              <span>{formatVND(invoice.final_total - invoice.paid)}</span>
            </div>
          </>
        )}
        {sale && invoice?.payment_method && (
          <div className="flex justify-between text-slate-700">
            <span>Thanh toán</span>
            <span>{invoice.payment_method}</span>
          </div>
        )}
        {sale && invoice?.delivered === 0 && <p className="pt-1 font-semibold">Chưa giao kính</p>}
      </div>
      {invoice?.id&&sale&&<ScanEvidence invoiceId={invoice.id}/>}
      <p className="mt-5 text-center text-sm text-slate-600">{supplierReturn
        ? 'Phiếu hàng trả đã đối chiếu. Không tính doanh thu bán. Chưa xác nhận tiền hoàn hoặc cấn trừ công nợ.'
        : adjustment ? 'Không phải đơn bán, không tính doanh thu.' : 'Cảm ơn quý khách!'}</p>
    </div>
  )
}
