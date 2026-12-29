import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Search } from 'lucide-react'
import Modal from './Modal'
import { foldText, hasWords, searchWords } from '../../../shared/searchText'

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
  const [failed, setFailed] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setFailed('')
    window.api.lens
      .missingDegrees({ productId, lensType })
      .then((res) => {
        if (!alive) return
        setKind(res.kind)
        if (res.kind === 'multi') setMultiItems(res.items as MultiItem[])
        else setGroups(res.groups as SingleGroups)
      })
      .catch((error) => { if (alive) setFailed(error instanceof Error ? error.message : String(error)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => {
      alive = false
    }
  }, [productId, lensType, attempt])

  const filteredGroups = useMemo(() => {
    const words = searchWords(q.replace(/,/g, '.'))
    if (!words.length) return groups
    const f = <T extends { label: string }>(arr: T[]): T[] => arr.filter((it) => hasWords(foldText(it.label), words))
    return { can: f(groups.can), vien: f(groups.vien), canLoan: f(groups.canLoan), vienLoan: f(groups.vienLoan) }
  }, [groups, q])

  const filteredMulti = useMemo(() => {
    const words = searchWords(q.replace(/,/g, '.'))
    return words.length ? multiItems.filter((it) => hasWords(foldText(it.label), words)) : multiItems
  }, [multiItems, q])

  const leftItems = useMemo(() => filteredMulti.filter((it) => it.eye === 'L'), [filteredMulti])
  const rightItems = useMemo(() => filteredMulti.filter((it) => it.eye === 'R'), [filteredMulti])

  const totalCount =
    kind === 'single'
      ? filteredGroups.can.length + filteredGroups.vien.length + filteredGroups.canLoan.length + filteredGroups.vienLoan.length
      : filteredMulti.length

  const DEGREE = 'rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-base text-rose-100'

  function section(title: string, items: { label: string }[]): JSX.Element | null {
    if (items.length === 0) return null
    return (
      <div className="mb-4">
        <p className="mb-2 text-base font-semibold text-white">
          {title} · {items.length}
        </p>
        <div className="flex flex-wrap gap-2">
          {items.map((it, i) => (
            <span key={i} className={DEGREE}>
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
        <span className="text-base">{kind === 'single' ? 'Các độ đang hết hàng' : 'Các độ đang hết hàng (độ trên / độ dưới)'}</span>
      </div>

      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input className="input w-full pl-9" placeholder="Tìm theo độ..." value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {loading ? (
        <p className="py-6 text-center text-slate-300">Đang tải...</p>
      ) : failed ? (
        <div role="alert" className="space-y-3 py-6 text-center text-amber-200">
          <p>Chưa tải được số độ thiếu. {failed}</p>
          <button type="button" className="btn-ghost" onClick={() => setAttempt((n) => n + 1)}>Tải lại</button>
        </div>
      ) : totalCount === 0 ? (
        <p className="py-6 text-center text-emerald-300">{q.trim() ? 'Độ này không thiếu' : 'Không có độ nào bị thiếu'}</p>
      ) : kind === 'single' ? (
        <div className="max-h-[60vh] overflow-y-auto pr-1">
          {section('Cận', filteredGroups.can)}
          {section('Viễn', filteredGroups.vien)}
          {section('Cận loạn', filteredGroups.canLoan)}
          {section('Viễn loạn', filteredGroups.vienLoan)}
        </div>
      ) : (
        <div className="grid max-h-[60vh] grid-cols-2 gap-4 overflow-y-auto pr-1">
          <div>
            <p className="mb-2 text-base font-semibold text-white">Mắt trái · {leftItems.length}</p>
            <div className="flex flex-col gap-2">
              {leftItems.map((it, i) => (
                <span key={i} className={DEGREE}>
                  {it.label}
                </span>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-base font-semibold text-white">Mắt phải · {rightItems.length}</p>
            <div className="flex flex-col gap-2">
              {rightItems.map((it, i) => (
                <span key={i} className={DEGREE}>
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