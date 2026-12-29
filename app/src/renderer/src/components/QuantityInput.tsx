import { useState, type InputHTMLAttributes } from 'react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> & {
  value: number
  onValue: (n: number) => void
  min?: number
}

/**
 * Ô số lượng: xóa trống để gõ số khác mà không bị tự điền lại số 1.
 * Chỉ trả về số nguyên hợp lệ; rời ô khi đang trống thì hiện lại số cũ.
 */
export default function QuantityInput({ value, onValue, min = 1, ...rest }: Props): JSX.Element {
  const [text, setText] = useState<string | null>(null)
  const valid = (raw: string): boolean => /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) >= min
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      aria-invalid={(text !== null && !valid(text)) || rest['aria-invalid'] || undefined}
      value={text ?? String(value)}
      onFocus={(event) => { event.target.select(); rest.onFocus?.(event) }}
      onChange={(event) => {
        const raw = event.target.value
        if (!/^\d*$/.test(raw)) return
        setText(raw)
        if (valid(raw)) onValue(Number(raw))
      }}
      onBlur={(event) => { setText(null); rest.onBlur?.(event) }}
    />
  )
}
