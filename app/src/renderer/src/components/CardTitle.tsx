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
        <Icon className="h-4 w-4 text-brand-300" strokeWidth={1.9} />
        <span className="font-sans text-base font-semibold text-white">{children}</span>
      </span>
      {right}
    </div>
  )
}
