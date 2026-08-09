import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { PackagePlus, Pencil } from 'lucide-react'
import Modal from './Modal'
import { useToast } from './Toast'
import { commitLensPowerInput } from '../lib/lensPowerInput'

interface Props {
  productId: number
  productName: string
  lensType?: string | null
  /** Mục tiêu số lượng cần nhập (dùng khi tạo tròng mới từ phiếu nhập) */
  targetQty?: number
  onClose: () => void
  onChanged?: () => void
}

function fmtPow(s: string | number): string {
  const n = typeof s === 'number' ? s : parseFloat(s)
  if (isNaN(n)) return String(s)
  if (n === 0) return '0'
  return (n > 0 ? '+' : '-') + Math.abs(n).toFixed(2)
}

type Grp = 'can' | 'vien' | 'can_loan' | 'vien_loan'
function lensGroup(sph: string, cyl: string): Grp {
  const s = parseFloat(sph) || 0
  const c = parseFloat(cyl) || 0
  return ((s > 0 ? 'vien' : 'can') + (c !== 0 ? '_loan' : '')) as Grp
}
const GRP_LABEL: Record<Grp, string> = { can: 'Cận', vien: 'Viễn', can_loan: 'Cận loạn', vien_loan: 'Viễn loạn' }
const GRP_ORDER: Grp[] = ['can', 'vien', 'can_loan', 'vien_loan']

/** filter rỗng -> khớp; ngược lại so khớp giá trị số */
function matchNum(val: string, filter: string): boolean {
  if (filter.trim() === '') return true
  const f = parseFloat(filter.replace(',', '.'))
  if (isNaN(f)) return String(val).includes(filter.trim())
  return parseFloat(val) === f
}

/** Sắp xếp theo giá trị TUYỆT ĐỐI tăng dần: 0, 0.25, 0.5, 0.75, 1, ... (không quan tâm dấu +/-) */
function absAscNum(a: string, b: string): number {
  return Math.abs(parseFloat(a)) - Math.abs(parseFloat(b))
}

export default function LensStockModal({ productId, productName, lensType, targetQty, onClose, onChanged }: Props): JSX.Element {
  const toast = useToast()
  const [rows, setRows] = useState<LensStockRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [grp, setGrp] = useState<Grp>('can_loan')

  // bộ lọc số độ trong ma trận
  const [fSph, setFSph] = useState('')
  const [fSec, setFSec] = useState('') // Loạn (đơn) hoặc độ dưới (đa)

  // form nhập thêm — đơn tròng
  const [sph, setSph] = useState('')
  const [cyl, setCyl] = useState('0')
  // form nhập thêm — đa tròng
  const [mSph, setMSph] = useState('')
  const [mAdd, setMAdd] = useState('')
  const [mEye, setMEye] = useState<'both' | 'L' | 'R'>('both')
  const [addQty, setAddQty] = useState('1')

  // chỉnh tồn theo độ cụ thể (đặt tuyệt đối)
  const [selSph, setSelSph] = useState<string | null>(null)
  const [selCyl, setSelCyl] = useState<string>('')
  const [selAdd, setSelAdd] = useState<string>('')
  const [editVal, setEditVal] = useState('0')
  const [editL, setEditL] = useState('0')
  const [editR, setEditR] = useState('0')

  function powerInputHandlers(value: string, setValue: (value: string) => void): {
    onBlur: () => void
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  } {
    return {
      onBlur: () => commitLensPowerInput(value, setValue),
      onKeyDown: (event) => {
        if (event.key === 'Enter') commitLensPowerInput(value, setValue)
      }
    }
  }

  async function load(): Promise<void> {
    setLoading(true)
    setRows(await window.api.lens.byProduct(productId))
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId])

  const isMulti = lensType === 'multi' || rows.some((r) => r.add_power)
  const ascNum = (a: string, b: string): number => parseFloat(a) - parseFloat(b)

  const single = useMemo(() => {
    const groups: Record<Grp, LensStockRow[]> = { can: [], vien: [], can_loan: [], vien_loan: [] }
    const totals: Record<Grp, number> = { can: 0, vien: 0, can_loan: 0, vien_loan: 0 }
    let total = 0
    for (const r of rows) {
      if (r.add_power) continue
      const g = lensGroup(r.sph, r.cyl)
      groups[g].push(r)
      totals[g] += r.quantity
      total += r.quantity
    }
    return { groups, totals, total }
  }, [rows])

  const multi = useMemo(() => {
    const sphSet = new Set<string>()
    const addSet = new Set<string>()
    const g: Record<string, Record<string, { L: number; R: number }>> = {}
    let t = 0
    for (const r of rows) {
      sphSet.add(r.sph)
      addSet.add(r.add_power)
      g[r.add_power] = g[r.add_power] || {}
      const cell = (g[r.add_power][r.sph] = g[r.add_power][r.sph] || { L: 0, R: 0 })
      if (r.eye === 'L') cell.L += r.quantity
      else if (r.eye === 'R') cell.R += r.quantity
      t += r.quantity
    }
    return { sphs: [...sphSet].sort(ascNum), adds: [...addSet].sort(ascNum), grid: g, total: t }
  }, [rows])

  const total = isMulti ? multi.total : single.total

  async function addSingle(): Promise<void> {
    if (sph.trim() === '' || cyl.trim() === '') return
    const d = Math.max(0, Number(addQty) || 0)
    if (d <= 0) return toast.error('Số lượng nhập phải > 0')
    setSaving(true)
    try {
      await window.api.lens.addStockBatch({ productId, entries: [{ sph: sph.trim(), cyl: cyl.trim(), delta: d }] })
      setAddQty('1')
      await load()
      onChanged?.()
      const g = lensGroup(sph.trim(), cyl.trim())
      const label = g === 'vien' || g === 'vien_loan' ? 'Viễn' : 'Cận'
      toast.success('Đã nhập tồn theo độ', `${label} ${sph} / Loạn ${cyl}: +${d}`)
    } finally {
      setSaving(false)
    }
  }

  async function addMulti(): Promise<void> {
    if (mSph.trim() === '' || mAdd.trim() === '') return
    const d = Math.max(0, Number(addQty) || 0)
    if (d <= 0) return toast.error('Số lượng nhập phải > 0')
    const eyes: ('L' | 'R')[] = mEye === 'both' ? ['L', 'R'] : [mEye]
    setSaving(true)
    try {
      await window.api.lens.addStockBatch({ productId, entries: eyes.map((eye) => ({ sph: mSph.trim(), addPower: mAdd.trim(), eye, delta: d })) })
      setAddQty('1')
      await load()
      onChanged?.()
      toast.success('Đã nhập đa tròng', `${mSph}/${mAdd} (${mEye === 'both' ? 'cả 2 mắt' : 'mắt ' + mEye}): +${d}`)
    } finally {
      setSaving(false)
    }
  }

  function selectSingle(s: string, c: string, q: number): void {
    setSelSph(s)
    setSelCyl(c)
    setEditVal(String(q))
  }
  function selectMulti(s: string, a: string, l: number, r: number): void {
    setSelSph(s)
    setSelAdd(a)
    setEditL(String(l))
    setEditR(String(r))
  }

  function parseStockQty(value: string): number {
    return Math.max(0, Math.round(Number(value) || 0))
  }

  function currentSingleQty(s: string, c: string): number {
    return rows
      .filter((row) => !row.add_power && row.sph === s && row.cyl === c)
      .reduce((sum, row) => sum + (Number(row.quantity) || 0), 0)
  }

  function currentMultiQty(s: string, a: string, eye: 'L' | 'R'): number {
    return rows
      .filter((row) => row.sph === s && row.add_power === a && row.eye === eye)
      .reduce((sum, row) => sum + (Number(row.quantity) || 0), 0)
  }

  async function saveSingleSet(): Promise<void> {
    if (selSph == null) return
    setSaving(true)
    try {
      const oldQty = currentSingleQty(selSph, selCyl)
      const nextQty = parseStockQty(editVal)
      if (nextQty > oldQty) {
        await window.api.lens.addStockBatch({
          productId,
          note: `Đặt tồn tăng tròng theo độ: ${productName}`,
          entries: [{ sph: selSph, cyl: selCyl, delta: nextQty - oldQty }]
        })
      } else if (nextQty < oldQty) {
        await window.api.lens.setStock({ productId, sph: selSph, cyl: selCyl, qty: nextQty })
      }
      await load()
      onChanged?.()
      const g = lensGroup(selSph, selCyl)
      const label = g === 'vien' || g === 'vien_loan' ? 'Viễn' : 'Cận'
      toast.success('Đã cập nhật tồn', `${label} ${selSph} / Loạn ${selCyl}: = ${nextQty}`)
    } finally {
      setSaving(false)
    }
  }

  async function saveMultiSet(): Promise<void> {
    if (selSph == null) return
    setSaving(true)
    try {
      const oldL = currentMultiQty(selSph, selAdd, 'L')
      const oldR = currentMultiQty(selSph, selAdd, 'R')
      const nextL = parseStockQty(editL)
      const nextR = parseStockQty(editR)
      const entries: { sph: string; addPower: string; eye: 'L' | 'R'; delta: number }[] = []
      if (nextL > oldL) entries.push({ sph: selSph, addPower: selAdd, eye: 'L', delta: nextL - oldL })
      if (nextR > oldR) entries.push({ sph: selSph, addPower: selAdd, eye: 'R', delta: nextR - oldR })
      if (entries.length) {
        await window.api.lens.addStockBatch({
          productId,
          note: `Đặt tồn tăng tròng theo độ: ${productName}`,
          entries
        })
      }
      if (nextL < oldL) await window.api.lens.setStock({ productId, sph: selSph, addPower: selAdd, eye: 'L', qty: nextL })
      if (nextR < oldR) await window.api.lens.setStock({ productId, sph: selSph, addPower: selAdd, eye: 'R', qty: nextR })
      await load()
      onChanged?.()
      toast.success('Đã cập nhật tồn đa tròng', `${selSph}/${selAdd}`)
    } finally {
      setSaving(false)
    }
  }

  // Lưới Loạn × Cận/Viễn cho nhóm loạn (đơn tròng) — có lọc + click để chỉnh.
  // Sắp xếp theo trị tuyệt đối tăng dần (0, 0.25, 0.5, ...) cho cả 2 trục.
  function renderLoanGrid(list: LensStockRow[]): JSX.Element {
    const sphSet = new Set<string>()
    const cylSet = new Set<string>()
    const g: Record<string, Record<string, number>> = {}
    for (const r of list) {
      g[r.cyl] = g[r.cyl] || {}
      g[r.cyl][r.sph] = r.quantity
      if (matchNum(r.sph, fSph)) sphSet.add(r.sph)
      if (matchNum(r.cyl, fSec)) cylSet.add(r.cyl)
    }
    const sphs = [...sphSet].sort(absAscNum)
    const cyls = [...cylSet].sort(absAscNum)
    const sphLabel = grp === 'vien_loan' ? 'Viễn' : 'Cận'
    if (!sphs.length || !cyls.length) return <p className="py-6 text-center text-sm text-slate-500">Không có độ khớp bộ lọc.</p>
    return (
      <div className="max-h-[42vh] overflow-auto rounded-xl border border-white/10">
        <table className="text-xs">
          <thead>
            <tr className="bg-white/[0.04]">
              <th className="sticky left-0 top-0 z-20 bg-ink-800 px-2 py-1.5 text-left text-slate-400">Loạn ↓ / {sphLabel} →</th>
              {sphs.map((s) => (
                <th key={s} className="sticky top-0 z-10 bg-ink-800 px-2 py-1.5 text-center font-medium text-slate-300">
                  {fmtPow(s)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cyls.map((c) => (
              <tr key={c} className="border-t border-white/5">
                <td className="sticky left-0 z-10 bg-ink-800 px-2 py-1 font-medium text-slate-300">{fmtPow(c)}</td>
                {sphs.map((s) => {
                  const q = g[c]?.[s]
                  const sel = selSph === s && selCyl === c
                  return (
                    <td
                      key={s}
                      onClick={() => selectSingle(s, c, q ?? 0)}
                      className={`cursor-pointer px-2 py-1 text-center hover:bg-brand-500/20 ${
                        sel ? 'bg-brand-500/30 text-white' : q == null ? 'text-slate-700' : q <= 0 ? 'text-rose-300' : 'text-white'
                      }`}
                    >
                      {q == null ? '·' : q}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  // Danh sách phẳng cho nhóm Cận/Viễn thường — sắp xếp theo trị tuyệt đối tăng dần.
  function renderFlatList(list: LensStockRow[]): JSX.Element {
    const sorted = [...list].filter((r) => matchNum(r.sph, fSph)).sort((a, b) => absAscNum(a.sph, b.sph))
    if (!sorted.length) return <p className="py-6 text-center text-sm text-slate-500">Không có độ khớp bộ lọc.</p>
    return (
      <div className="flex flex-wrap gap-1.5">
        {sorted.map((r) => {
          const sel = selSph === r.sph && selCyl === r.cyl
          return (
            <button
              key={r.sph}
              onClick={() => selectSingle(r.sph, r.cyl, r.quantity)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                sel ? 'border-brand-400 bg-brand-500/25' : 'border-white/10 bg-white/5 hover:bg-white/10'
              }`}
            >
              <span className="text-slate-300">{fmtPow(r.sph)}</span>
              <span className={r.quantity <= 0 ? 'text-rose-300' : 'font-semibold text-white'}>{r.quantity}</span>
            </button>
          )
        })}
      </div>
    )
  }

  const targetBanner =
    targetQty != null && targetQty > 0 ? (
      <div
        className={`mb-3 rounded-xl border px-3 py-2 text-sm ${
          total === targetQty
            ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
            : 'border-amber-400/30 bg-amber-500/10 text-amber-100'
        }`}
      >
        Mục tiêu phiếu nhập: <b>{targetQty}</b> · Đã nhập theo độ: <b>{total}</b>
        {total === targetQty ? ' ✓ khớp' : total < targetQty ? ` · còn thiếu ${targetQty - total}` : ` · dư ${total - targetQty}`}
      </div>
    ) : null

  return (
    <Modal open title={`Tồn theo số độ — ${productName}`} onClose={onClose} width="max-w-5xl">
      {targetBanner}

      {/* Form nhập thêm */}
      {isMulti ? (
        <div className="mb-3 flex flex-wrap items-end gap-2 rounded-xl glass p-3">
          <PackagePlus className="mb-2 h-5 w-5 text-brand-300" />
          <div>
            <label className="label">Độ trên (SPH)</label>
            <input className="input h-9 w-24 py-1" placeholder="0" value={mSph} onChange={(e) => setMSph(e.target.value)} {...powerInputHandlers(mSph, setMSph)} />
          </div>
          <div>
            <label className="label">Độ dưới (ADD)</label>
            <input className="input h-9 w-24 py-1" placeholder="+1.50" value={mAdd} onChange={(e) => setMAdd(e.target.value)} {...powerInputHandlers(mAdd, setMAdd)} />
          </div>
          <div>
            <label className="label">Mắt</label>
            <select className="input h-9 w-28 py-1" value={mEye} onChange={(e) => setMEye(e.target.value as 'both' | 'L' | 'R')}>
              <option value="both">Cả 2 mắt</option>
              <option value="L">Trái (L)</option>
              <option value="R">Phải (R)</option>
            </select>
          </div>
          <div>
            <label className="label">SL / mắt</label>
            <input className="input h-9 w-20 py-1" type="number" min={0} value={addQty} onChange={(e) => setAddQty(e.target.value)} />
          </div>
          <button className="btn-primary h-9 py-1" onClick={addMulti} disabled={saving || !mSph.trim() || !mAdd.trim()}>
            Nhập thêm
          </button>
          <span className="ml-auto mb-2 text-sm text-slate-300">
            Tổng tồn: <span className="font-semibold text-white">{multi.total}</span> miếng
          </span>
        </div>
      ) : (
        <div className="mb-3 flex flex-wrap items-end gap-2 rounded-xl glass p-3">
          <PackagePlus className="mb-2 h-5 w-5 text-brand-300" />
          <div>
            <label className="label">Cận / Viễn (SPH)</label>
            <input className="input h-9 w-28 py-1" placeholder="-2.5 / +1.5" value={sph} onChange={(e) => setSph(e.target.value)} {...powerInputHandlers(sph, setSph)} />
          </div>
          <div>
            <label className="label">Loạn (CYL)</label>
            <input className="input h-9 w-24 py-1" placeholder="0" value={cyl} onChange={(e) => setCyl(e.target.value)} {...powerInputHandlers(cyl, setCyl)} />
          </div>
          <div>
            <label className="label">Số lượng nhập</label>
            <input className="input h-9 w-24 py-1" type="number" min={0} value={addQty} onChange={(e) => setAddQty(e.target.value)} />
          </div>
          <button className="btn-primary h-9 py-1" onClick={addSingle} disabled={saving || !sph.trim() || !cyl.trim()}>
            Nhập thêm
          </button>
          <span className="ml-auto mb-2 text-sm text-slate-300">
            Tổng tồn: <span className="font-semibold text-white">{single.total}</span>
          </span>
        </div>
      )}

      {/* Bộ lọc + chỉnh tồn theo độ */}
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div>
          <label className="label">{isMulti ? 'Lọc độ trên' : 'Lọc Cận'}</label>
          <input className="input h-9 w-24 py-1" placeholder="vd -2" value={fSph} onChange={(e) => setFSph(e.target.value)} {...powerInputHandlers(fSph, setFSph)} />
        </div>
        <div>
          <label className="label">{isMulti ? 'Lọc độ dưới' : 'Lọc Loạn'}</label>
          <input className="input h-9 w-24 py-1" placeholder={isMulti ? 'vd +2' : 'vd -1'} value={fSec} onChange={(e) => setFSec(e.target.value)} {...powerInputHandlers(fSec, setFSec)} />
        </div>
        {(fSph || fSec) && (
          <button className="btn-ghost h-9 py-1" onClick={() => { setFSph(''); setFSec('') }}>
            Xóa lọc
          </button>
        )}

        {/* Panel chỉnh tồn theo độ đã chọn */}
        {selSph != null && (
          <div className="ml-auto flex items-end gap-2 rounded-xl border border-brand-400/30 bg-brand-500/10 px-3 py-2">
            <Pencil className="mb-1.5 h-4 w-4 text-brand-300" />
            {isMulti ? (
              <>
                <span className="mb-1.5 text-xs text-slate-300">
                  {fmtPow(selSph)}/{fmtPow(selAdd)}
                </span>
                <div>
                  <label className="label">Trái (L)</label>
                  <input className="input h-9 w-20 py-1" type="number" min={0} value={editL} onChange={(e) => setEditL(e.target.value)} />
                </div>
                <div>
                  <label className="label">Phải (R)</label>
                  <input className="input h-9 w-20 py-1" type="number" min={0} value={editR} onChange={(e) => setEditR(e.target.value)} />
                </div>
                <button className="btn-primary h-9 py-1" onClick={saveMultiSet} disabled={saving}>
                  Lưu
                </button>
              </>
            ) : (
              <>
                <span className="mb-1.5 text-xs text-slate-300">
                  {lensGroup(selSph, selCyl) === 'vien' || lensGroup(selSph, selCyl) === 'vien_loan' ? 'Viễn' : 'Cận'} {fmtPow(selSph)}{' '}
                  {parseFloat(selCyl) !== 0 ? `/ Loạn ${fmtPow(selCyl)}` : '(không loạn)'}
                </span>
                <div>
                  <label className="label">Đặt tồn =</label>
                  <input className="input h-9 w-20 py-1" type="number" min={0} value={editVal} onChange={(e) => setEditVal(e.target.value)} />
                </div>
                <button className="btn-primary h-9 py-1" onClick={saveSingleSet} disabled={saving}>
                  Lưu
                </button>
              </>
            )}
            <button className="btn-ghost h-9 py-1" onClick={() => setSelSph(null)}>
              Đóng
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <p className="py-8 text-center text-sm text-slate-500">Đang tải...</p>
      ) : rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">Chưa có tồn theo độ. Dùng ô "Nhập thêm" phía trên để thêm.</p>
      ) : isMulti ? (
        <div className="max-h-[42vh] overflow-auto rounded-xl border border-white/10">
          <table className="text-xs">
            <thead>
              <tr className="bg-white/[0.04]">
                <th className="sticky left-0 top-0 z-20 bg-ink-800 px-2 py-1.5 text-left text-slate-400">Độ dưới ↓ / Độ trên →</th>
                {multi.sphs.filter((s) => matchNum(s, fSph)).map((s) => (
                  <th key={s} className="sticky top-0 z-10 bg-ink-800 px-2 py-1.5 text-center font-medium text-slate-300">
                    {fmtPow(s)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {multi.adds.filter((a) => matchNum(a, fSec)).map((a) => (
                <tr key={a} className="border-t border-white/5">
                  <td className="sticky left-0 z-10 bg-ink-800 px-2 py-1 font-medium text-slate-300">{fmtPow(a)}</td>
                  {multi.sphs.filter((s) => matchNum(s, fSph)).map((s) => {
                    const cell = multi.grid[a]?.[s]
                    const sel = selSph === s && selAdd === a
                    if (!cell || (cell.L === 0 && cell.R === 0))
                      return (
                        <td key={s} onClick={() => selectMulti(s, a, 0, 0)} className={`cursor-pointer px-2 py-1 text-center hover:bg-brand-500/20 ${sel ? 'bg-brand-500/30' : 'text-slate-700'}`}>
                          ·
                        </td>
                      )
                    return (
                      <td
                        key={s}
                        onClick={() => selectMulti(s, a, cell.L, cell.R)}
                        className={`cursor-pointer px-2 py-1 text-center hover:bg-brand-500/20 ${sel ? 'bg-brand-500/30' : 'text-white'}`}
                        title={`Trái ${cell.L} · Phải ${cell.R}`}
                      >
                        <span className={cell.L > 0 ? 'text-sky-300' : 'text-slate-600'}>{cell.L}</span>
                        <span className="text-slate-600">/</span>
                        <span className={cell.R > 0 ? 'text-emerald-300' : 'text-slate-600'}>{cell.R}</span>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="inline-flex flex-wrap gap-1 rounded-xl glass p-1">
            {GRP_ORDER.map((g) => (
              <button
                key={g}
                onClick={() => setGrp(g)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${grp === g ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'}`}
              >
                {GRP_LABEL[g]} <span className="text-xs text-slate-400">({single.totals[g]})</span>
              </button>
            ))}
          </div>
          {single.groups[grp].length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Không có tồn ở nhóm "{GRP_LABEL[grp]}".</p>
          ) : grp === 'can_loan' || grp === 'vien_loan' ? (
            renderLoanGrid(single.groups[grp])
          ) : (
            renderFlatList(single.groups[grp])
          )}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">
        {isMulti
          ? 'Bấm vào 1 ô để xem/sửa số lượng theo Trái (xanh dương) / Phải (xanh lá). Dùng ô "Lọc" để thu gọn ma trận.'
          : 'Cận = SPH âm, Viễn = SPH dương, "loạn" = có CYL. Bấm 1 ô/độ để xem và đặt lại số lượng. Giảm số lượng sẽ tự vào Xuất kho.'}
      </p>
    </Modal>
  )
}
