import type { LucideIcon } from 'lucide-react'

interface Props {
  label: string
  value: string
  icon: LucideIcon
  hint?: string
  accent?: string
  delay?: number
}

export default function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  accent = 'from-brand-500/30 to-brand-600/10',
  delay = 0
}: Props): JSX.Element {
  return (
    <div
      className="glass-card animate-fade-up p-5 transition hover:-translate-y-0.5 hover:border-white/20"
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
          <p className="mt-2 text-2xl font-bold text-white">{value}</p>
          {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
        </div>
        <div className={`grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br ${accent}`}>
          <Icon className="h-6 w-6 text-white" strokeWidth={1.7} />
        </div>
      </div>
    </div>
  )
}
