import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Search } from 'lucide-react'
import Modal from './Modal'

interface Props {
  productId: number
  productName: string
  lensType: string | null
  onClose: () => void
}

type SingleItem = { sph: number; label: string }
type AstigItem = { sph: number; cyl: number; label: string }
type SingleGroups = { can: SingleItem[]; vien: SingleItem[]; canLoan: AstigItem[]; vienLoan: AstigItem[] }
type MultiItem = { sph: string; addPower: string; eye: 'L' | 'R'; label: string }

const EMPTY_GROUPS: SingleGroups = { can: [], vien: [], canLoan: [], vienLoan: [] }

export default function MissingDegreesModal({ productId, productName, lensType, onClose }: Props): JSX.Element {
  const [loading, setLoading] = useState(true)
  const [kind, setKind] = useState<'single' | 'multi'>('single')
  const [groups, setGroups] = useState<SingleGroups>(EMPTY_GROUPS)
  const [multiItems, setMultiItems] = useState<MultiItem[]>([])
  const [q, setQ] = useState('')

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.lens.missingDegrees({ productId, lensType }).then((res) => {
      if (!alive) return
      setKind(res.kind)
      if (res.kind === 'multi') setMultiItems(res.items as MultiItem[])
      else setGroups(res.groups as SingleGroups)
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [productId, lensType])

  const kw = q.trim().toLowerCase()

  const filteredGroups = useMemo(() => {
    if (!kw) return groups
    const f = <T extends { label: string }>(arr: T[]): T[] => arr.filter((it) => it.label.toLowerCase().includes(kw))
    return { can: f(groups.can), vien: f(groups.vien), canLoan: f(groups.canLoan), vienLoan: f(groups.vienLoan) }
  }, [groups, kw])

  const filteredMulti = useMemo(
    () => (kw ? multiItems.filter((it) => it.label.toLowerCase().includes(kw)) : multiItems),
    [multiItems, kw]
  )

  const leftItems = useMemo(() => filteredMulti.filter((it) => it.eye === 'L'), [filteredMulti])
  const rightItems = useMemo(() => filteredMulti.filter((it) => it.eye === 'R'), [filteredMulti])

  const totalCount =
    kind === 'single'
      ? filteredGroups.can.length + filteredGroups.vien.length + filteredGroups.canLoan.length + filteredGroups.vienLoan.length
      : filteredMulti.length

  function Section({ title, items }: { title: string; items: { label: string }[] }): JSX.Element | null {
    if (items.length === 0) return null
    return (
      <div className="mb-3">
        <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
          {title} · {items.length}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {items.map((it, i) => (
            <span key={i} className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-200">
              {it.label}
            </span>
          ))}
        </div>
      </div>
    )
  }

  return (
    <Modal open title={`Số độ đang thiếu — ${productName}`} onClose={onClose} width="max-w-2xl">
      <div className="mb-3 flex items-center gap-2 text-amber-200">
        <AlertTriangle className="h-5 w-5" />
        <span className="text-sm">
          {kind === 'single'
            ? 'Các độ trong dải chuẩn hiện đang hết hàng, chia theo nhóm:'
            : 'Các độ (độ trên/độ dưới, theo từng mắt) hiện đang hết hàng:'}
        </span>
      </div>

      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input className="input w-full pl-9" placeholder="Tìm theo độ..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">Đang tải...</p>
      ) : totalCount === 0 ? (
        <p className="py-6 text-center text-sm text-emerald-300">Không có độ nào bị thiếu</p>
      ) : kind === 'single' ? (
        <div className="max-h-[60vh] overflow-y-auto pr-1">
          <Section title="Cận" items={filteredGroups.can} />
          <Section title="Viễn" items={filteredGroups.vien} />
          <Section title="Cận loạn" items={filteredGroups.canLoan} />
          <Section title="Viễn loạn" items={filteredGroups.vienLoan} />
        </div>
      ) : (
        <div className="grid max-h-[60vh] grid-cols-2 gap-4 overflow-y-auto pr-1">
          <div>
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">Trái · {leftItems.length}</p>
            <div className="flex flex-col gap-1.5">
              {leftItems.map((it, i) => (
                <span key={i} className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-200">
                  {it.label}
                </span>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">Phải · {rightItems.length}</p>
            <div className="flex flex-col gap-1.5">
              {rightItems.map((it, i) => (
                <span key={i} className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-200">
                  {it.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}