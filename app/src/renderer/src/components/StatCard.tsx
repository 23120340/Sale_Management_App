import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import FitNumber from './FitNumber'

interface Props {
  label: string
  value: string
  icon: LucideIcon
  hint?: string
  accent?: string
  delay?: number
  to?: string
}

/** Thẻ số liệu. Có `to` thì cả thẻ là một nút bấm lớn dẫn tới trang chi tiết. */
export default function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  accent = 'from-brand-500/30 to-brand-600/5',
  delay = 0,
  to
}: Props): JSX.Element {
  const body = (
    <>
      <div className="flex items-center gap-3">
        <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br ${accent}`}>
          <Icon aria-hidden="true" className="h-6 w-6 text-white" strokeWidth={1.7} />
        </div>
        <p className="text-base font-semibold text-slate-200">{label}</p>
      </div>
      <FitNumber className="mt-3">{value}</FitNumber>
      {hint != null && <p className="mt-1 text-sm text-slate-300">{hint || '\u00a0'}</p>}
      {to && <p className="mt-3 text-sm font-semibold text-brand-200">Xem chi tiết →</p>}
    </>
  )
  const cls = 'glass-card animate-fade-up block min-w-0 p-5 transition'
  if (!to) return <div className={cls} style={{ animationDelay: `${delay}ms` }}>{body}</div>
  return (
    <Link
      to={to}
      aria-label={`Xem chi tiết ${label}`}
      style={{ animationDelay: `${delay}ms` }}
      className={`${cls} hover:-translate-y-0.5 hover:border-brand-300/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300`}
    >
      {body}
    </Link>
  )
}
