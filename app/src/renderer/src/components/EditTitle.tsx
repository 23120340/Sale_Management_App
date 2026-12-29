import type { ReactNode } from 'react'
import { Pencil } from 'lucide-react'

interface Props {
  children: ReactNode
  onEdit: () => void
  label: string
  disabled?: boolean
  actionText?: string
}

/** A visible, keyboard-operable edit target; the surrounding card remains ordinary content. */
export default function EditTitle({ children, onEdit, label, disabled = false, actionText = 'Sửa' }: Props): JSX.Element {
  return <button type="button" disabled={disabled} aria-label={label} title={label} data-edit-title
    onClick={event => { event.stopPropagation(); onEdit() }}
    className="inline-flex min-h-[44px] max-w-full items-center gap-3 rounded-lg px-1 py-1 text-left text-white transition hover:bg-brand-500/10 hover:text-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900 disabled:cursor-wait disabled:opacity-60">
    <span className="font-medium underline decoration-brand-300/50 decoration-dotted underline-offset-4">{children}</span>
    <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-brand-300/25 px-2 py-1 text-sm font-medium text-brand-200">
      <Pencil aria-hidden="true" className="h-3.5 w-3.5" /> {actionText}
    </span>
  </button>
}
