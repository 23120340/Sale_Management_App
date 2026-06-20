import type { LucideIcon } from 'lucide-react'

interface Props {
  icon: LucideIcon
  title: string
  description: string
  bullets?: string[]
}

export default function Placeholder({ icon: Icon, title, description, bullets }: Props): JSX.Element {
  return (
    <div className="glass-card animate-fade-up grid place-items-center px-6 py-16 text-center">
      <div className="mb-5 grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-brand-500/30 to-accent-500/10">
        <Icon className="h-8 w-8 text-brand-200" strokeWidth={1.6} />
      </div>
      <h2 className="text-4xl text-white">{title}</h2>
      <p className="mt-2 max-w-xl text-sm text-slate-400">{description}</p>
      {bullets && (
        <ul className="mt-6 grid max-w-md gap-2 text-left">
          {bullets.map((b) => (
            <li key={b} className="flex items-start gap-2 text-sm text-slate-300">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent-400" />
              {b}
            </li>
          ))}
        </ul>
      )}
      <span className="mt-7 chip">Sẽ phát triển ở giai đoạn tiếp theo</span>
    </div>
  )
}
