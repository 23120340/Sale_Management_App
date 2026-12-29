import { useId, useRef, useState, type InputHTMLAttributes } from 'react'
import { importMoney } from '../../../shared/money'
import { formatVND } from '../lib/format'

/** Nhóm chữ số: cứ 3 số 1 dấu cách. "1200000" -> "1 200 000" */
export function groupDigits(v: number | string): string {
  const digits = String(v ?? '').trim()
  if (!digits) return ''
  if(!/^\d+$/.test(digits))return digits
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number | string
  /** Trả về số nguyên (đồng), luôn ≥ 0 */
  onValue: (n: number) => void
  warnSmall?:boolean
  referencePrice?:number
  draftText?:string
  onDraftText?:(text:string|undefined)=>void
  /** Lý do số tiền chưa dùng được dù gõ đúng, ví dụ giảm giá lớn hơn tiền hàng. */
  problem?:string
}

/**
 * Giữ nguyên văn đang gõ, đọc đủ đơn vị K/nghìn/triệu, chỉ chuyển số nguyên đồng.
 * Không bỏ K hoặc dấu phân cách để biến giá trị sai thành một số khác.
 */
export default function MoneyInput({ value, onValue,warnSmall=false,referencePrice,draftText,onDraftText,problem,...rest }: Props): JSX.Element {
  const [raw,setRaw]=useState<string|null>(draftText??null),[edited,setEdited]=useState(draftText!==undefined),[smallConfirmed,setSmallConfirmed]=useState(false),input=useRef<HTMLInputElement>(null),messageId=useId()
  let error='',parsed=0
  try{parsed=importMoney(raw??value)}catch(reason){error=reason instanceof Error?reason.message:String(reason)}
  const small=warnSmall && !error && parsed>0 && parsed<10000
  const needsSmallConfirmation=small && edited && !smallConfirmed
  const suggestion=referencePrice && referencePrice>=10000 && [10,100,1000].includes(referencePrice/parsed) ? referencePrice : parsed*1000
  const commit=():void=>{if(!error && !needsSmallConfirmation){onValue(parsed);setRaw(null);onDraftText?.(undefined)}}
  return (
    <div data-money-input className="min-w-0 max-w-full">
    <input
      {...rest}
      ref={input}
      type="text"
      inputMode="decimal"
      aria-label={rest['aria-label']??rest.title??'Số tiền'}
      aria-invalid={!!error || needsSmallConfirmation || !!problem}
      aria-describedby={messageId}
      value={raw??groupDigits(value)}
      onChange={(e) => {
        const text=e.target.value;setRaw(text);setEdited(true);setSmallConfirmed(false)
        onDraftText?.(text)
        try{const amount=importMoney(text);if(!warnSmall || amount===0 || amount>=10000)onValue(amount)}catch{/* Keep the actual text and show its error; never strip units or punctuation. */}
      }}
      onBlur={event=>{commit();rest.onBlur?.(event)}}
      onKeyDown={event=>{if(event.key==='Enter')commit();rest.onKeyDown?.(event)}}
    />
    <div id={messageId} className="max-w-xs text-sm">
      {(error||problem)&&<p role="alert" className="mt-1 text-rose-300">{error||problem}</p>}
      {!error&&raw!==null&&/[a-z₫đ]/i.test(raw)&&<p className="mt-1 text-brand-200">Số tiền sẽ lưu: {formatVND(parsed)}</p>}
      {small&&<div className="mt-1 space-y-1 text-amber-200"><p>Đang là {formatVND(parsed)}. Kiểm tra có thiếu số 0 không; có thể gõ 340k hoặc 1,5tr.</p><button type="button" className="min-h-[44px] rounded-lg border border-amber-300/25 px-2 text-left" onClick={()=>{onValue(suggestion);onDraftText?.(undefined);setRaw(null);setEdited(false);input.current?.focus()}}>Dùng {formatVND(suggestion)}</button>{needsSmallConfirmation&&<button type="button" className="min-h-[44px] px-2 text-left text-slate-300" onClick={()=>{setSmallConfirmed(true);setRaw(null);onValue(parsed);onDraftText?.(undefined)}}>Giữ đúng {formatVND(parsed)}</button>}</div>}
    </div>
    </div>
  )
}
