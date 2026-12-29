import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { PackagePlus, Pencil } from 'lucide-react'
import Modal from './Modal'
import { useToast } from './Toast'
import { commitLensPowerInput, formatLensPowerInput, type LensPowerSignMode } from '../lib/lensPowerInput'
import { powerText } from '../../../shared/lensPower'

interface Props {
  productId: number
  productName: string
  lensType?: string | null
  /** Mục tiêu số lượng cần nhập (dùng khi tạo tròng mới từ phiếu nhập) */
  targetQty?: number
  onClose: () => void
  onChanged?: () => void
}

type Grp = 'can' | 'vien' | 'can_loan' | 'vien_loan'
function lensGroup(sph: string, cyl: string): Grp {
  const s = parseFloat(sph) || 0
  const c = parseFloat(cyl) || 0
  return ((s > 0 ? 'vien' : 'can') + (c !== 0 ? '_loan' : '')) as Grp
}
const GRP_LABEL: Record<Grp, string> = { can: 'Cận', vien: 'Viễn', can_loan: 'Cận loạn', vien_loan: 'Viễn loạn' }
const GRP_ORDER: Grp[] = ['can', 'vien', 'can_loan', 'vien_loan']

function assertStockSaved(value: unknown): void {
  if (!value || typeof value !== 'object' || ('error' in value && value.error) || !('ok' in value) || value.ok !== true) {
    throw new Error(value && typeof value === 'object' && 'error' in value ? String(value.error) : 'Máy chủ chưa xác nhận cập nhật tồn')
  }
}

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
  const pending = useRef(false)
  const [rows, setRows] = useState<LensStockRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [grp, setGrp] = useState<Grp>('can_loan')

  // bộ lọc số độ trong ma trận
  const [fSph, setFSph] = useState('')
  const [fSec, setFSec] = useState('') // Loạn (đơn) hoặc độ dưới (đa)

  // form nhập thêm — đơn tròng
  const [sphCan, setSphCan] = useState('')
  const [sphVien, setSphVien] = useState('')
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

  function powerInputHandlers(value: string, setValue: (value: string) => void, signMode: LensPowerSignMode = 'preserve'): {
    onBlur: () => void
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  } {
    return {
      onBlur: () => commitLensPowerInput(value, setValue, signMode),
      onKeyDown: (event) => {
        if (event.key === 'Enter') commitLensPowerInput(value, setValue, signMode)
      }
    }
  }

  function setCanInput(value: string): void {
    setSphCan(value)
    if (value.trim()) setSphVien('')
  }

  function setVienInput(value: string): void {
    setSphVien(value)
    if (value.trim()) setSphCan('')
  }

  async function load(): Promise<boolean> {
    setLoading(true)
    try {
      setRows(await window.api.lens.byProduct(productId))
      setLoadFailed(false)
      return true
    } catch (error) {
      setLoadFailed(true)
      toast.error('Không tải được tồn theo độ', error instanceof Error ? error.message : '')
      return false
    } finally { setLoading(false) }
  }

  async function refreshViews(): Promise<void> {
    await load()
    try { await onChanged?.() }
    catch (error) { toast.error('Chưa tải lại được danh sách sản phẩm', error instanceof Error ? error.message : '') }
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
    if (pending.current || loading || loadFailed) return
    const rawCan = sphCan.trim()
    const rawVien = sphVien.trim()
    if ((rawCan === '' && rawVien === '') || cyl.trim() === '') return
    if (rawCan !== '' && rawVien !== '') return toast.error('Chỉ nhập một ô Cận hoặc Viễn')
    const nextSph = rawCan !== '' ? formatLensPowerInput(rawCan, 'negative') : formatLensPowerInput(rawVien, 'positive')
    const nextCyl = formatLensPowerInput(cyl.trim(), 'negative')
    const d = Number(addQty)
    if (!Number.isSafeInteger(d) || d <= 0) return toast.error('Số lượng nhập phải là số nguyên lớn hơn 0')
    pending.current = true
    setSaving(true)
    try {
      assertStockSaved(await window.api.lens.addStockBatch({ productId, entries: [{ sph: nextSph, cyl: nextCyl, delta: d }] }))
      if (rawCan !== '') setSphCan(nextSph)
      else setSphVien(nextSph)
      setCyl(nextCyl)
      setAddQty('1')
      await refreshViews()
      const g = lensGroup(nextSph, nextCyl)
      const label = g === 'vien' || g === 'vien_loan' ? 'Viễn' : 'Cận'
      toast.success('Đã nhập tồn theo độ', `${label} ${nextSph} / Loạn ${nextCyl}: +${d}`)
    } catch (error) {
      toast.error('Chưa xác nhận được nhập tồn', `${error instanceof Error ? error.message : ''}. Kiểm tra tồn và lịch sử trước khi nhập lại.`)
      await refreshViews()
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  async function addMulti(): Promise<void> {
    if (pending.current || loading || loadFailed) return
    if (mSph.trim() === '' || mAdd.trim() === '') return
    const d = Number(addQty)
    if (!Number.isSafeInteger(d) || d <= 0) return toast.error('Số lượng nhập phải là số nguyên lớn hơn 0')
    const eyes: ('L' | 'R')[] = mEye === 'both' ? ['L', 'R'] : [mEye]
    pending.current = true
    setSaving(true)
    try {
      assertStockSaved(await window.api.lens.addStockBatch({ productId, entries: eyes.map((eye) => ({ sph: mSph.trim(), addPower: mAdd.trim(), eye, delta: d })) }))
      setAddQty('1')
      await refreshViews()
      toast.success('Đã nhập đa tròng', `${mSph}/${mAdd} (${mEye === 'both' ? 'cả 2 mắt' : 'mắt ' + mEye}): +${d}`)
    } catch (error) {
      toast.error('Chưa xác nhận được nhập đa tròng', `${error instanceof Error ? error.message : ''}. Kiểm tra tồn và lịch sử trước khi nhập lại.`)
      await refreshViews()
    } finally {
      pending.current = false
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
    const quantity = Number(value)
    if (!value.trim() || !Number.isSafeInteger(quantity) || quantity < 0) throw new Error('Tồn kho phải là số nguyên không âm')
    return quantity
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
    if (pending.current || loading || loadFailed || selSph == null) return
    pending.current = true
    setSaving(true)
    try {
      const oldQty = currentSingleQty(selSph, selCyl)
      const nextQty = parseStockQty(editVal)
      assertStockSaved(await window.api.lens.setStockBatch({ productId, note: `Đặt tồn tròng: ${productName}`,
        entries: [{ sph: selSph, cyl: selCyl, qty: nextQty, expectedQty: oldQty }] }))
      await refreshViews()
      const g = lensGroup(selSph, selCyl)
      const label = g === 'vien' || g === 'vien_loan' ? 'Viễn' : 'Cận'
      toast.success('Đã cập nhật tồn', `${label} ${selSph} / Loạn ${selCyl}: = ${nextQty}`)
    } catch (error) {
      toast.error('Chưa xác nhận được cập nhật tồn', `${error instanceof Error ? error.message : ''}. Kiểm tra số tồn tải lại trước khi lưu tiếp.`)
      await refreshViews()
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  async function saveMultiSet(): Promise<void> {
    if (pending.current || loading || loadFailed || selSph == null) return
    pending.current = true
    setSaving(true)
    try {
      const oldL = currentMultiQty(selSph, selAdd, 'L')
      const oldR = currentMultiQty(selSph, selAdd, 'R')
      const nextL = parseStockQty(editL)
      const nextR = parseStockQty(editR)
      assertStockSaved(await window.api.lens.setStockBatch({ productId, note: `Đặt tồn đa tròng: ${productName}`, entries: [
        { sph: selSph, addPower: selAdd, eye: 'L', qty: nextL, expectedQty: oldL },
        { sph: selSph, addPower: selAdd, eye: 'R', qty: nextR, expectedQty: oldR }
      ] }))
      await refreshViews()
      toast.success('Đã cập nhật tồn đa tròng', `${selSph}/${selAdd}`)
    } catch (error) {
      toast.error('Chưa lưu được tồn đa tròng', `${error instanceof Error ? error.message : ''}. Kiểm tra số tồn tải lại trước khi tiếp tục.`)
      await refreshViews()
    } finally {
      pending.current = false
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
    if (!sphs.length || !cyls.length) return <p className="py-6 text-center text-sm text-slate-400">Không có độ phù hợp.</p>
    return (
      <div className="max-h-[42vh] overflow-auto rounded-xl border border-white/10">
        <table className="text-base">
          <thead>
            <tr className="bg-white/[0.04]">
              <th className="sticky left-0 top-0 z-20 whitespace-nowrap bg-ink-800 px-3 py-2 text-left text-sm text-slate-300">Loạn ↓ / {sphLabel} →</th>
              {sphs.map((s) => (
                <th key={s} className="sticky top-0 z-10 bg-ink-800 px-3 py-2 text-center font-semibold text-slate-200">
                  {powerText(s)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cyls.map((c) => (
              <tr key={c} className="border-t border-white/10">
                <td className="sticky left-0 z-10 bg-ink-800 px-3 font-semibold text-slate-200">{powerText(c)}</td>
                {sphs.map((s) => {
                  const q = g[c]?.[s]
                  const sel = selSph === s && selCyl === c
                  return (
                    <td key={s} className="p-0">
                      <button
                        type="button"
                        aria-label={`${sphLabel} ${powerText(s)}, loạn ${powerText(c)}, tồn ${q ?? 0}`}
                        aria-pressed={sel}
                        onClick={() => selectSingle(s, c, q ?? 0)}
                        className={`min-h-[44px] w-full min-w-[56px] px-3 text-center hover:bg-brand-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-300 ${
                          sel ? 'bg-brand-500/40 font-bold text-white' : q == null ? 'text-slate-500' : q <= 0 ? 'text-rose-300' : 'font-semibold text-white'
                        }`}
                      >
                        {q == null ? '·' : q}
                      </button>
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
    if (!sorted.length) return <p className="py-6 text-center text-slate-300">Không có độ phù hợp.</p>
    return (
      <div className="flex max-h-[42vh] flex-wrap gap-2 overflow-y-auto">
        {sorted.map((r) => {
          const sel = selSph === r.sph && selCyl === r.cyl
          return (
            <button
              key={r.sph}
              type="button"
              aria-pressed={sel}
              onClick={() => selectSingle(r.sph, r.cyl, r.quantity)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-base ${
                sel ? 'border-brand-400 bg-brand-500/30' : 'border-white/15 bg-white/5 hover:bg-white/10'
              }`}
            >
              <span className="text-slate-300">{powerText(r.sph)}</span>
              <span className={r.quantity <= 0 ? 'text-rose-300' : 'font-bold text-white'}>{r.quantity}</span>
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
    <Modal open title={`Tồn theo số độ — ${productName}`} onClose={() => { if (!pending.current) onClose() }} width="max-w-5xl">
      {targetBanner}
      {loadFailed && <div role="alert" className="mb-3 text-sm text-amber-200">Chưa tải được tồn hiện tại. Tải lại trước khi sửa số lượng. <button disabled={loading} className="btn-ghost" onClick={() => load()}>Tải lại tồn</button></div>}
      <fieldset disabled={saving || loading || loadFailed} className="min-w-0">

      {/* Form nhập thêm */}
      {isMulti ? (
        <div className="mb-3 flex flex-wrap items-end gap-2 rounded-xl glass p-3">
          <PackagePlus className="mb-2 h-5 w-5 text-brand-300" />
          <div>
            <label className="label">Độ trên (SPH)</label>
            <input className="input w-28" placeholder="0" value={mSph} onChange={(e) => setMSph(e.target.value)} {...powerInputHandlers(mSph, setMSph)} />
          </div>
          <div>
            <label className="label">Độ dưới (ADD)</label>
            <input className="input w-28" placeholder="+1.50" value={mAdd} onChange={(e) => setMAdd(e.target.value)} {...powerInputHandlers(mAdd, setMAdd, 'positive')} />
          </div>
          <div>
            <label className="label">Mắt</label>
            <select className="input w-36" value={mEye} onChange={(e) => setMEye(e.target.value as 'both' | 'L' | 'R')}>
              <option value="both">Cả 2 mắt</option>
              <option value="L">Trái (L)</option>
              <option value="R">Phải (R)</option>
            </select>
          </div>
          <div>
            <label className="label">SL / mắt</label>
            <input className="input w-24" type="number" min={0} value={addQty} onChange={(e) => setAddQty(e.target.value)} />
          </div>
          <button className="btn-primary" onClick={addMulti} disabled={saving || !mSph.trim() || !mAdd.trim()}>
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
            <label className="label">Độ cận (SPH -)</label>
            <input className="input w-28" placeholder="vd 2.50" value={sphCan} onChange={(e) => setCanInput(e.target.value)} {...powerInputHandlers(sphCan, setSphCan, 'negative')} />
          </div>
          <div>
            <label className="label">Độ viễn (SPH +)</label>
            <input className="input w-28" placeholder="vd 1.50" value={sphVien} onChange={(e) => setVienInput(e.target.value)} {...powerInputHandlers(sphVien, setSphVien, 'positive')} />
          </div>
          <div>
            <label className="label">Loạn (CYL)</label>
            <input className="input w-28" placeholder="0" value={cyl} onChange={(e) => setCyl(e.target.value)} {...powerInputHandlers(cyl, setCyl, 'negative')} />
          </div>
          <div>
            <label className="label">Số lượng nhập</label>
            <input className="input w-28" type="number" min={0} value={addQty} onChange={(e) => setAddQty(e.target.value)} />
          </div>
          <button className="btn-primary" onClick={addSingle} disabled={saving || (!sphCan.trim() && !sphVien.trim()) || !cyl.trim()}>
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
          <input className="input w-28" placeholder="vd -2" value={fSph} onChange={(e) => setFSph(e.target.value)} {...powerInputHandlers(fSph, setFSph)} />
        </div>
        <div>
          <label className="label">{isMulti ? 'Lọc độ dưới' : 'Lọc Loạn'}</label>
          <input className="input w-28" placeholder={isMulti ? 'vd +2' : 'vd -1'} value={fSec} onChange={(e) => setFSec(e.target.value)} {...powerInputHandlers(fSec, setFSec, isMulti ? 'positive' : 'negative')} />
        </div>
        {(fSph || fSec) && (
          <button className="btn-ghost" onClick={() => { setFSph(''); setFSec('') }}>
            Bỏ lọc
          </button>
        )}

        {/* Panel chỉnh tồn theo độ đã chọn */}
        {selSph != null && (
          <div className="ml-auto flex items-end gap-2 rounded-xl border border-brand-400/30 bg-brand-500/10 px-3 py-2">
            <Pencil className="mb-1.5 h-4 w-4 text-brand-300" />
            {isMulti ? (
              <>
                <span className="mb-3 text-base font-semibold text-white">
                  {powerText(selSph)}/{powerText(selAdd)}
                </span>
                <div>
                  <label className="label">Trái (L)</label>
                  <input className="input w-24" type="number" min={0} value={editL} onChange={(e) => setEditL(e.target.value)} />
                </div>
                <div>
                  <label className="label">Phải (R)</label>
                  <input className="input w-24" type="number" min={0} value={editR} onChange={(e) => setEditR(e.target.value)} />
                </div>
                <button className="btn-primary" onClick={saveMultiSet} disabled={saving}>
                  Lưu
                </button>
              </>
            ) : (
              <>
                <span className="mb-3 text-base font-semibold text-white">
                  {lensGroup(selSph, selCyl) === 'vien' || lensGroup(selSph, selCyl) === 'vien_loan' ? 'Viễn' : 'Cận'} {powerText(selSph)}{' '}
                  {parseFloat(selCyl) !== 0 ? `/ Loạn ${powerText(selCyl)}` : '(không loạn)'}
                </span>
                <div>
                  <label className="label">Đặt tồn =</label>
                  <input className="input w-24" type="number" min={0} value={editVal} onChange={(e) => setEditVal(e.target.value)} />
                </div>
                <button className="btn-primary" onClick={saveSingleSet} disabled={saving}>
                  Lưu
                </button>
              </>
            )}
            <button className="btn-ghost" onClick={() => setSelSph(null)}>
              Đóng
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <p className="py-8 text-center text-slate-300">Đang tải...</p>
      ) : loadFailed ? null : rows.length === 0 ? (
        <p className="py-8 text-center text-slate-300">Chưa có tồn. Nhập số độ và số lượng ở trên rồi bấm “Nhập thêm”.</p>
      ) : isMulti ? (
        <div className="max-h-[42vh] overflow-auto rounded-xl border border-white/10">
          <table className="text-base">
            <thead>
              <tr className="bg-white/[0.04]">
                <th className="sticky left-0 top-0 z-20 whitespace-nowrap bg-ink-800 px-3 py-2 text-left text-sm text-slate-300">Độ dưới ↓ / Độ trên →</th>
                {multi.sphs.filter((s) => matchNum(s, fSph)).map((s) => (
                  <th key={s} className="sticky top-0 z-10 bg-ink-800 px-3 py-2 text-center font-semibold text-slate-200">
                    {powerText(s)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {multi.adds.filter((a) => matchNum(a, fSec)).map((a) => (
                <tr key={a} className="border-t border-white/10">
                  <td className="sticky left-0 z-10 bg-ink-800 px-3 font-semibold text-slate-200">{powerText(a)}</td>
                  {multi.sphs.filter((s) => matchNum(s, fSph)).map((s) => {
                    const cell = multi.grid[a]?.[s] ?? { L: 0, R: 0 }
                    const sel = selSph === s && selAdd === a
                    return (
                      <td key={s} className="p-0">
                        <button
                          type="button"
                          aria-label={`Độ trên ${powerText(s)}, độ dưới ${powerText(a)}, trái ${cell.L}, phải ${cell.R}`}
                          aria-pressed={sel}
                          title={`Trái ${cell.L} · Phải ${cell.R}`}
                          onClick={() => selectMulti(s, a, cell.L, cell.R)}
                          className={`min-h-[44px] w-full min-w-[64px] whitespace-nowrap px-3 text-center font-semibold hover:bg-brand-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-300 ${sel ? 'bg-brand-500/40' : ''}`}
                        >
                          {cell.L === 0 && cell.R === 0 ? (
                            <span className="text-slate-500">·</span>
                          ) : (
                            <>
                              <span className={cell.L > 0 ? 'text-sky-300' : 'text-slate-400'}>{cell.L}</span>
                              <span className="text-slate-400">/</span>
                              <span className={cell.R > 0 ? 'text-emerald-300' : 'text-slate-400'}>{cell.R}</span>
                            </>
                          )}
                        </button>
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
                className={`min-h-[44px] rounded-lg px-4 text-base font-semibold transition ${grp === g ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'}`}
              >
                {GRP_LABEL[g]} <span className="text-sm text-slate-300">({single.totals[g]})</span>
              </button>
            ))}
          </div>
          {single.groups[grp].length === 0 ? (
            <p className="py-8 text-center text-slate-300">Không có tồn {GRP_LABEL[grp]}.</p>
          ) : grp === 'can_loan' || grp === 'vien_loan' ? (
            renderLoanGrid(single.groups[grp])
          ) : (
            renderFlatList(single.groups[grp])
          )}
        </div>
      )}
      <p className="mt-3 text-sm text-slate-300">
        {isMulti ? 'Bấm một ô để sửa số lượng. Xanh dương là mắt trái, xanh lá là mắt phải.' : 'Bấm một ô để sửa số lượng.'}
      </p>
      </fieldset>
    </Modal>
  )
}
