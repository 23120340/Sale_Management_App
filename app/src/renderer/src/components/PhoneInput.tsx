import { useId, useState } from 'react'
import { normalizePhone } from '../../../shared/phone'

interface Props {
  value: string
  onValue: (value: string) => void
  label?: string
  placeholder?: string
  className?: string
}

export default function PhoneInput({ value, onValue, label = 'Điện thoại', placeholder = label, className = 'input' }: Props): JSX.Element {
  const id = useId()
  const [typing, setTyping] = useState(false)
  let error = ''
  let normalized = ''
  try { normalized = normalizePhone(value) ?? '' } catch (reason) { error = reason instanceof Error ? reason.message : String(reason) }
  // Mới gõ vài số thì chưa phải là sai: chỉ báo lỗi khi đã rời ô, hoặc khi bấm lưu đưa con trỏ về đây.
  const message = error ? (typing ? '' : error) : normalized !== value ? `Sẽ lưu là ${normalized}` : ''
  return (
    <div>
      <input
        type="tel" className={className} aria-label={label} placeholder={placeholder} aria-invalid={!!error} aria-describedby={id} value={value}
        onChange={(e) => { setTyping(document.activeElement === e.target); onValue(e.target.value) }}
        onBlur={() => { setTyping(false); if (!error && normalized !== value) onValue(normalized) }}
      />
      <p id={id} className={`text-sm ${message ? 'mt-1' : ''} ${error ? 'text-rose-300' : 'text-slate-300'}`}>{message}</p>
    </div>
  )
}
