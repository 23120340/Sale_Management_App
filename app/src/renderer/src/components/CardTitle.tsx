import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface Props {
  icon: LucideIcon
  children: ReactNode
  right?: ReactNode
}

export default function CardTitle({ icon: Icon, children, right }: Props): JSX.Element {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <span className="flex items-center gap-2">
        <Icon className="h-5 w-5 text-brand-300" strokeWidth={1.8} />
        <span className="font-heading text-2xl tracking-wide text-white">{children}</span>
      </span>
      {right}
    </div>
  )
}
