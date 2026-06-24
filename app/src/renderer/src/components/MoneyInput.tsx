import type { InputHTMLAttributes } from 'react'

/** Nhóm chữ số: cứ 3 số 1 dấu cách. "1200000" -> "1 200 000" */
export function groupDigits(v: number | string): string {
  const digits = String(v ?? '').replace(/\D/g, '')
  if (!digits) return ''
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number | string
  /** Trả về số nguyên (đồng), luôn ≥ 0 */
  onValue: (n: number) => void
}

/**
 * Ô nhập tiền: hiển thị cách nhóm 3 chữ số cho dễ đọc, chỉ nhận số (không âm).
 * Lưu giá trị thật là số nguyên qua onValue.
 */
export default function MoneyInput({ value, onValue, ...rest }: Props): JSX.Element {
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      value={groupDigits(value)}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '')
        onValue(digits ? parseInt(digits, 10) : 0)
      }}
    />
  )
}
