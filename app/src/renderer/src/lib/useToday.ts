import { useEffect, useRef, useState } from 'react'
import { localISO } from './format'

/** Ngày hôm nay (YYYY-MM-DD), tự đổi khi qua nửa đêm: máy ở quầy thường để mở cả tuần. */
export function useToday(): string {
  const [today, setToday] = useState(() => localISO())
  useEffect(() => {
    const check = (): void => setToday(localISO())
    const timer = setInterval(check, 30_000)
    window.addEventListener('focus', check)
    return () => { clearInterval(timer); window.removeEventListener('focus', check) }
  }, [])
  return today
}

/** Khi sang ngày mới mà phiếu còn trống, đưa ngày trên phiếu về hôm nay. Phiếu đang nhập dở thì giữ nguyên. */
export function useDefaultToday(untouched: boolean, setDate: (update: (current: string) => string) => void): string {
  const today = useToday()
  const previous = useRef(today)
  useEffect(() => {
    const before = previous.current
    if (before === today || !untouched) return
    previous.current = today
    setDate((current) => (current === before ? today : current))
  }, [today, untouched, setDate])
  return today
}
