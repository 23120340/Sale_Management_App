import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface Props {
  icon: LucideIcon
  children: ReactNode
  right?: ReactNode
  /** Giữ để tương thích chỗ gọi cũ; tiêu đề card không còn là nút bấm. */
  onEdit?: () => void
  editLabel?: string
  disabled?: boolean
}

export default function CardTitle({ icon: Icon, children, right }: Props): JSX.Element {
  return (
    <div data-card-heading className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-white/15 pb-3">
      <span className="flex items-center gap-2.5">
        <Icon aria-hidden="true" className="h-6 w-6 text-brand-300" strokeWidth={1.8} />
        <span className="font-heading text-2xl tracking-wide text-white">{children}</span>
      </span>
      {right}
    </div>
  )
}
