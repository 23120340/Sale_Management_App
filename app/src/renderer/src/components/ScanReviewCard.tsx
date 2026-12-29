import { useEffect, useState } from 'react'
import type { ScanCandidate, ScanJob } from '../../../shared/scan'
import { formatVND } from '../lib/format'
import { labelSummary } from '../lib/labelSummary'

/** Ảnh 2 mặt đã chụp + thông tin đọc được (công ty, hiệu, chất liệu, giá, mã), để người bán so với tem thật. */
function LabelEvidence({ job }: { job: ScanJob }): JSX.Element {
  const [pictures, setPictures] = useState<string[]>([])
  const [big, setBig] = useState<number | null>(null)
  const [bigUrl,setBigUrl]=useState('')
  const hasPhotos = job.status !== 'committed' && job.status !== 'cancelled'
  useEffect(() => {
    let cancelled = false
    setBig(null)
    if (!hasPhotos) { setPictures([]); return }
    void window.api.scan.images(job.id,true).then((urls) => { if (!cancelled) setPictures(urls) }).catch(() => {})
    return () => { cancelled = true }
  }, [job.id, job.sideCount, hasPhotos])
  useEffect(()=>{
    let cancelled=false;setBigUrl('')
    if(big!==null&&hasPhotos)void window.api.scan.images(job.id).then(urls=>{if(!cancelled)setBigUrl(urls[big]??'')}).catch(()=>{})
    return()=>{cancelled=true}
  },[big,hasPhotos,job.id])
  const reading = job.status === 'queued' || job.status === 'processing' || job.status === 'awaiting_back'
  const s = labelSummary(job.fields)
  const row = (label: string, value: string, optional = false): JSX.Element => (
    <div className="flex gap-2"><dt className="w-48 shrink-0 text-slate-300">{label}</dt>
      <dd className={value ? 'font-semibold text-white' : optional ? 'text-slate-400' : 'text-amber-200'}>{value || (reading ? 'Đang đọc…' : optional ? 'Chưa có thông tin' : 'Chưa đọc rõ')}</dd></div>
  )
  return <div className="space-y-2" data-scan-evidence>
    {pictures.length > 0 && <div className="flex flex-wrap gap-2">
      {pictures.map((url, i) => <button key={i} type="button" className="rounded-lg border border-white/20 p-0.5 hover:border-brand-300" onClick={() => setBig(big === i ? null : i)} aria-label={`Xem lớn ${i === 0 ? 'mặt trước' : 'mặt sau'}`}>
        <img src={url} loading="lazy" decoding="async" alt={i === 0 ? 'Mặt trước' : 'Mặt sau'} className="h-28 w-auto max-w-[45%] rounded-md object-contain sm:max-w-none" />
        <span className="block text-center text-sm text-slate-300">{pictures.length > 1 ? (i === 0 ? 'Mặt trước' : 'Mặt sau') : 'Ảnh tem'}</span>
      </button>)}
    </div>}
    {big !== null && bigUrl && <img src={bigUrl} alt="Ảnh tem phóng lớn" className="max-h-[60vh] w-full cursor-zoom-out rounded-lg object-contain" onClick={() => setBig(null)} />}
    <dl className="space-y-1 text-base" data-scan-fields>
      {row('Công ty quét được', s.company)}
      {row('Hiệu quét được', s.brand, true)}
      {row('Chất liệu quét được', s.material, true)}
      {row('Giá quét được', s.price)}
      {row('Mã quét được', s.code, true)}
    </dl>
  </div>
}

export interface ScanCartItem {
  quantity: number; otherQuantity: number; stock: number
  variantId: number; name: string; sku: string | null; unitPrice: number
}
interface Props {
  job: ScanJob; cartItem?: ScanCartItem; disabled: boolean
  action: (run: () => Promise<void>) => Promise<boolean>
  onChoose: (candidate: ScanCandidate, remember: boolean, code: string) => Promise<boolean>
  onQuantity: (quantity: number, stock: number) => void
}
function reasonFor(job: ScanJob, candidates: ScanCandidate[]): string {
  if (job.status === 'accepted') return job.confirmationValid ? 'Đã bỏ khỏi giỏ. Chọn lại để thêm.' : job.confirmationReason
  if (job.status === 'awaiting_back') return 'Thiếu mặt còn lại của tem.'
  if (job.status === 'queued' || job.status === 'processing') return 'Đang tìm sản phẩm, vui lòng đợi.'
  if (job.status === 'failed') return 'Ảnh chưa rõ. Bỏ tem này rồi chụp lại.'
  if (job.status === 'cancelled') return 'Đã bỏ tem này.'
  if (!candidates.length) return 'Chưa tìm thấy hàng. Bỏ tem, tìm ở ô phía trên.'
  if (candidates.every(c => c.stock < 1)) return 'Hàng gợi ý đã hết tồn.'
  if(candidates[0]?.bestMatch)return 'Gợi ý khớp nhất. Chọn để xác nhận.'
  return candidates.length > 1 ? 'Có nhiều lựa chọn. Chọn đúng sản phẩm.' : 'Chưa xác nhận. Chọn sản phẩm bên dưới.'
}

export default function ScanReviewCard({ job, cartItem, disabled, action, onChoose, onQuantity }: Props): JSX.Element {
  const [editing, setEditing] = useState(false), [expanded, setExpanded] = useState(false)
  const [quantityText, setQuantityText] = useState<string>()
  useEffect(() => { setQuantityText(undefined) }, [cartItem?.quantity])
  const selected = job.selectedCandidate
  // A manually selected product can be outside the OCR shortlist, including after a price change.
  const candidates = selected && !job.candidates.some(c => c.variantId === selected.variantId) ? [...job.candidates, selected] : job.candidates
  const collapsedCount=candidates[0]?.bestMatch?1:3
  const confirmed = !!cartItem && job.confirmationValid && selected?.variantId === cartItem.variantId &&
    selected.salePrice === cartItem.unitPrice && selected.name === cartItem.name && selected.sku === cartItem.sku
  const quantity = cartItem?.quantity ?? 1, stock = selected?.stock ?? cartItem?.stock ?? 0
  const maximum = Math.max(0, stock - (cartItem?.otherQuantity ?? 0))
  const raw = quantityText ?? String(quantity), parsed = Number(raw)
  const quantityError = confirmed && (!/^\d+$/.test(raw) || !Number.isSafeInteger(parsed) || parsed < 1)
    ? 'Nhập số lượng nguyên từ 1.'
    : confirmed && parsed > maximum ? `Chỉ còn đủ ${maximum} sản phẩm cho tem này trong đơn.` : ''
  const good = confirmed && !editing && !quantityError
  const reason = quantityError || (editing ? 'Chọn sản phẩm thay thế.' : job.confirmationValid && cartItem && !confirmed ? 'Lựa chọn chưa khớp giỏ. Chọn lại sản phẩm.' : reasonFor(job, candidates))
  const changeQuantity = (text: string): void => {
    setQuantityText(text)
    const value = Number(text)
    if (/^\d+$/.test(text) && Number.isSafeInteger(value) && value >= 1 && value <= maximum) onQuantity(value, stock)
  }
  const choose = async (candidate: ScanCandidate): Promise<void> => {
    if (await onChoose(candidate, false, '')) { setEditing(false); setQuantityText(undefined); setExpanded(false) }
  }
  return <article className="space-y-3 rounded-xl border border-white/10 bg-white/5 p-3" data-scan-job={job.id} data-confirmation={good ? 'confirmed' : 'needs-review'}>
    <p id={`scan-status-${job.id}`} role="status" className={`font-medium ${good ? 'text-emerald-200' : 'text-red-200'}`}>{good ? '✓ Đã xác nhận' : `! ${reason}`}</p>
    <LabelEvidence job={job} />
    {confirmed && !editing && cartItem ? <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0"><b>{cartItem.name}</b><p className="text-sm text-slate-300">{[cartItem.sku, selected?.supplierName].filter(Boolean).join(' · ')}</p></div>
        <span className="text-sm">{formatVND(cartItem.unitPrice)}</span>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="text-sm"><label htmlFor={`scan-quantity-${job.id}`}>Số lượng</label>
          <div className="mt-1 flex items-center gap-1">
            <button type="button" className="btn-ghost min-h-11 min-w-11" aria-label={`Giảm số lượng ${cartItem.name}`} disabled={disabled || quantity <= 1} onClick={() => changeQuantity(String(quantity - 1))}>−</button>
            <input id={`scan-quantity-${job.id}`} data-scan-quantity aria-label={`Số lượng tem ${cartItem.name}`} aria-invalid={!!quantityError} aria-describedby={quantityError ? `scan-status-${job.id}` : undefined} className="input min-h-11 w-20 text-center" type="text" inputMode="numeric" value={raw} disabled={disabled} onChange={e => changeQuantity(e.target.value)} onBlur={() => { if (raw === '' && maximum >= 1) changeQuantity('1') }} />
            <button type="button" className="btn-ghost min-h-11 min-w-11" aria-label={`Tăng số lượng ${cartItem.name}`} disabled={disabled || quantity >= maximum} onClick={() => changeQuantity(String(quantity + 1))}>+</button>
          </div>
        </div>
        <button type="button" className="btn-ghost min-h-11 text-sm" disabled={disabled} onClick={() => setEditing(true)}>Đổi sản phẩm</button>
      </div>
    </> : <>
      {['ready', 'accepted'].includes(job.status) && <>
        <div className="space-y-2" data-scan-choices>
          {(expanded ? candidates : candidates.slice(0, collapsedCount)).map(c => <button key={c.variantId} type="button" data-scan-candidate={c.variantId} data-scan-best={c.bestMatch ? 'true' : undefined} className={`flex min-h-16 w-full items-center justify-between gap-3 rounded-lg border p-3 text-left disabled:opacity-50 ${c.bestMatch ? 'border-brand-400 bg-brand-500/10 ring-1 ring-brand-400/30 hover:bg-brand-500/20' : 'border-white/10 bg-white/5 hover:bg-white/10'}`} disabled={disabled || c.stock < 1} onClick={() => { void choose(c) }}>
            <span className="min-w-0">{c.bestMatch && <span className="mb-1 inline-block rounded-md bg-brand-500/20 px-2 py-0.5 text-xs font-semibold text-brand-200">Khớp nhất</span>}<b className="block">{c.name}</b><span className="block text-sm text-slate-300">{[c.supplierName, c.sku, c.color, c.size].filter(Boolean).join(' · ')}</span></span>
            <span className="shrink-0 text-right text-sm"><span className="block">{formatVND(c.salePrice)}</span><span className={c.stock < 1 ? 'text-red-200' : 'text-slate-200'}>{c.stock < 1 ? 'Hết hàng' : 'Chọn'}</span></span>
          </button>)}
        </div>
        {candidates.length > collapsedCount && <button type="button" className="btn-ghost min-h-11 text-sm" onClick={() => setExpanded(!expanded)}>{expanded ? 'Thu gọn lựa chọn' : `Xem thêm ${candidates.length - collapsedCount} lựa chọn`}</button>}
      </>}
      <div className="flex flex-wrap gap-2">
        {editing && <button type="button" className="btn-ghost min-h-11" disabled={disabled} onClick={() => setEditing(false)}>Giữ lựa chọn cũ</button>}
        {!cartItem && ['ready', 'failed', 'queued', 'awaiting_back'].includes(job.status) && <button type="button" className="btn-ghost min-h-11" disabled={disabled} onClick={() => { void action(async () => { await window.api.scan.cancel({ id: job.id, draftId: job.draftId }) }) }}>Bỏ tem này</button>}
      </div>
    </>}
  </article>
}
