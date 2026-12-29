import { useEffect, useMemo, useRef, useState } from 'react'
import { ClipboardCheck, RefreshCw } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import DraftBanner from '../components/DraftBanner'
import EditTitle from '../components/EditTitle'
import LoadFailed from '../components/LoadFailed'
import Modal from '../components/Modal'
import { useToast } from '../components/Toast'
import { formatDateTime, formatNumber } from '../lib/format'
import { useFormDraft } from '../lib/useFormDraft'
import { foldText, hasWords, searchWords } from '../../../shared/searchText'

const PAGE = 50
const MAX_COUNT = 10000000
const rowId = (row: StockCheckItem): string => `${row.source}:${row.sourceId}`
const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const isCount = (text: string): boolean => /^\d+$/.test(text) && Number(text) <= MAX_COUNT

interface CheckDraft {
  counts: Record<string, string>
  /** Tồn trong app lúc đếm từng dòng; mở lại nháp mà tồn đã khác thì phải đếm lại dòng đó. */
  expected: Record<string, number>
  note: string
  requestKey: string
}

export default function StockChecks(): JSX.Element {
  const [params] = useSearchParams()
  const toast = useToast()
  const pending = useRef(false)
  const table = useRef<HTMLFieldSetElement>(null)
  const [items, setItems] = useState<StockCheckItem[]>([])
  const [history, setHistory] = useState<StockCheckHistory[]>([])
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  const [requestKey, setRequestKey] = useState<string>(() => crypto.randomUUID())
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmApply, setConfirmApply] = useState(false)
  const [detail, setDetail] = useState<StockCheckDetail | null>(null)

  const entered = useMemo(() => items.filter((row) => counts[rowId(row)]), [items, counts])
  const different = useMemo(() => entered.filter((row) => Number(counts[rowId(row)]) !== row.quantity), [entered, counts])
  const valid = entered.every((row) => isCount(counts[rowId(row)]))
  const canSave = valid && entered.length > 0 && note.trim().length >= 3

  // Đếm cả buổi mới xong một kho: số đang đếm được giữ trên máy, rời trang hay tắt app không mất.
  const draftValue = useMemo<CheckDraft>(() => ({
    counts: Object.fromEntries(entered.map((row) => [rowId(row), counts[rowId(row)]])),
    expected: Object.fromEntries(entered.map((row) => [rowId(row), row.quantity])),
    note,
    requestKey
  }), [entered, counts, note, requestKey])
  const draft = useFormDraft<CheckDraft>('stock-check', draftValue, entered.length > 0 || !!note.trim(), async (value) => {
    if (!value || typeof value.note !== 'string' || !value.counts || !value.expected || !/^[a-f0-9-]{36}$/i.test(value.requestKey)) throw new Error('Invalid draft')
    const rows = await window.api.stockChecks.items()
    const stock = new Map(rows.map((row) => [rowId(row), row.quantity]))
    const saved = Object.entries(value.counts).filter(([, text]) => isCount(text))
    const kept = saved.filter(([id]) => stock.has(id) && stock.get(id) === value.expected[id])
    const recount = saved.length - kept.length
    setItems(rows)
    setCounts(Object.fromEntries(kept))
    setNote(value.note)
    // Có dòng phải đếm lại thì đây là một lần kiểm mới.
    setRequestKey(recount ? crypto.randomUUID() : value.requestKey)
    toast.notify(recount ? `Đã mở lại số đang đếm. ${recount} dòng có tồn vừa đổi, cần đếm lại.` : 'Đã mở lại số đang đếm', { type: 'info' })
  })

  async function load(): Promise<void> {
    setLoading(true)
    try {
      const [rows, checks] = await Promise.all([window.api.stockChecks.items(), window.api.stockChecks.list()])
      setItems(rows)
      setHistory(checks)
      setFailed(false)
    } catch (error) { setFailed(true); toast.error('Chưa tải được kiểm hàng', reason(error)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])

  async function refreshCounts(): Promise<void> {
    if (pending.current) return
    pending.current = true
    setLoading(true)
    try {
      const [rows, checks] = await Promise.all([window.api.stockChecks.items(), window.api.stockChecks.list()])
      const prior = new Map(items.map((row) => [rowId(row), row.quantity]))
      const retained: Record<string, string> = {}
      let recount = 0
      for (const row of rows) {
        const id = rowId(row)
        if (!counts[id]) continue
        if (prior.get(id) === row.quantity) retained[id] = counts[id]
        else recount++
      }
      setCounts(retained)
      setItems(rows)
      setHistory(checks)
      setRequestKey(crypto.randomUUID())
      toast.success('Đã tải lại tồn', recount ? `${recount} dòng có tồn vừa đổi, cần đếm lại.` : undefined)
    } catch (error) { toast.error('Chưa tải lại được tồn', reason(error)) }
    finally { setLoading(false); pending.current = false }
  }

  const searchable = useMemo(
    () => new Map(items.map((row) => [rowId(row), foldText([row.name, row.sku, row.supplier, row.productId, row.degree].filter(Boolean).join('\n'))])),
    [items]
  )
  const filtered = useMemo(() => {
    const words = searchWords(query)
    const lech = onlyDiff ? new Set(different.map(rowId)) : null
    return items.filter((row) => (!lech || lech.has(rowId(row))) && hasWords(searchable.get(rowId(row)) ?? '', words))
  }, [items, searchable, query, onlyDiff, different])
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE))
  const currentPage = Math.min(page, pages - 1)

  function openPage(next: number): void {
    setPage(next)
    table.current?.scrollIntoView({ block: 'start' })
  }

  async function save(apply: boolean): Promise<void> {
    if (pending.current || !canSave) return
    pending.current = true
    setSaving(true)
    try {
      const result = await window.api.stockChecks.save({
        clientKey: requestKey,
        apply,
        note,
        lines: entered.map((row) => ({ source: row.source, sourceId: row.sourceId, expectedQuantity: row.quantity, actualQuantity: Number(counts[rowId(row)]) }))
      })
      if (!result.id) throw new Error('Không lưu được phiếu kiểm hàng')
      draft.clear()
      setCounts({})
      setNote('')
      setConfirmApply(false)
      setRequestKey(crypto.randomUUID())
      toast.success(`Đã lưu phiếu kiểm hàng #${result.id}`, result.applied ? 'Đã cập nhật tồn theo số đếm thực tế.' : 'Chỉ lưu đối chiếu, tồn kho giữ nguyên.')
      await load()
    } catch (error) { setConfirmApply(false); toast.error('Chưa lưu kiểm hàng', reason(error)) }
    finally { pending.current = false; setSaving(false) }
  }

  return (
    <div className="space-y-5">
      <DraftBanner draft={draft} />
      <div className="glass-card space-y-3 p-5">
        <h2 className="flex items-center gap-3 text-2xl text-white"><ClipboardCheck /> Kiểm hàng thực tế</h2>
        <p className="text-base text-slate-300">Gõ số vừa đếm. Để trống là chưa kiểm, số 0 là hết hàng. Tròng đếm theo từng độ.</p>
        <div className="flex flex-wrap gap-3">
          <input className="input min-w-64 flex-1" aria-label="Tìm hàng để kiểm" placeholder="Tìm tên, mã, công ty, độ..." value={query} onChange={(e) => { setQuery(e.target.value); setPage(0) }} />
          <button className="btn-ghost" disabled={loading || saving} onClick={() => void refreshCounts()}><RefreshCw className="h-4 w-4" /> Tải lại tồn</button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-base text-slate-200">
            <input type="checkbox" className="h-6 w-6 accent-brand-500" checked={onlyDiff} onChange={(e) => { setOnlyDiff(e.target.checked); setPage(0) }} /> Chỉ xem dòng lệch
          </label>
          <p role="status" className="text-base text-brand-200">{loading ? 'Đang tải...' : failed && !items.length ? '' : `${formatNumber(items.length)} dòng · Đã đếm ${formatNumber(entered.length)} · Lệch ${formatNumber(different.length)}`}</p>
        </div>
      </div>

      <fieldset ref={table} disabled={saving || loading} className="glass-card min-w-0 scroll-mt-24 overflow-x-auto p-4">
        <table className="w-full text-left text-base">
          <thead className="text-sm text-slate-200">
            <tr>
              <th className="p-2">Hàng / độ</th>
              <th className="p-2 text-right">Trong app</th>
              <th className="p-2">Đếm thực tế</th>
              <th className="p-2 text-right">Chênh lệch</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(currentPage * PAGE, currentPage * PAGE + PAGE).map((row) => {
              const id = rowId(row)
              const text = counts[id] ?? ''
              const gap = isCount(text) ? Number(text) - row.quantity : null
              return (
                <tr key={id} className="border-t border-white/10 even:bg-white/[0.025]">
                  <td className="p-2 text-white">
                    <span className="font-semibold">{row.name}</span>
                    <p className="text-sm text-slate-300">{row.supplier || 'Chưa gắn công ty'} · mã {row.productId}</p>
                    {(row.degree || !!row.noDegree) && <p className="text-sm text-brand-200">{row.degree || 'Tròng chưa có số độ'}</p>}
                  </td>
                  <td className={`p-2 text-right ${row.quantity < 0 ? 'text-rose-300' : 'text-slate-200'}`}>{formatNumber(row.quantity)}</td>
                  <td className="p-2">
                    <input
                      data-count-input
                      className="input w-28"
                      inputMode="numeric"
                      aria-label={`Số đếm ${row.name} ${row.degree || ''}`}
                      aria-invalid={(!!text && !isCount(text)) || undefined}
                      placeholder="Chưa đếm"
                      value={text}
                      onChange={(e) => { const next = e.target.value; if (/^\d*$/.test(next)) setCounts((current) => ({ ...current, [id]: next })) }}
                      onKeyDown={(e) => {
                        // Enter xuống dòng kế, đếm liền tay không cần chuột.
                        if (e.key !== 'Enter') return
                        e.preventDefault()
                        const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('[data-count-input]'))
                        inputs[inputs.indexOf(e.currentTarget) + 1]?.focus()
                      }}
                    />
                  </td>
                  <td className={`p-2 text-right font-semibold ${gap ? 'text-amber-200' : 'text-slate-300'}`}>{gap == null ? '—' : gap > 0 ? `+${formatNumber(gap)}` : formatNumber(gap)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!filtered.length && !loading && (failed ? <LoadFailed onRetry={() => void load()} /> : <p className="p-4 text-slate-300">Không có dòng phù hợp.</p>)}
        {pages > 1 && (
          <div className="mt-3 flex items-center justify-between text-base text-slate-300">
            <button className="btn-ghost" disabled={currentPage === 0} onClick={() => openPage(currentPage - 1)}>Trang trước</button>
            <span>{currentPage + 1} / {pages}</span>
            <button className="btn-ghost" disabled={currentPage >= pages - 1} onClick={() => openPage(currentPage + 1)}>Trang sau</button>
          </div>
        )}
      </fieldset>

      <fieldset disabled={saving || loading} className="glass-card min-w-0 space-y-3 p-5">
        <label className="label" htmlFor="stock-check-note">Người kiểm, lý do</label>
        <textarea id="stock-check-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: Chị Lan đếm tại quầy" />
        {!valid && <p className="text-rose-300">Số đếm phải từ 0 đến 10.000.000.</p>}
        {valid && entered.length > 0 && note.trim().length < 3 && <p className="text-amber-200">Ghi người kiểm để lưu.</p>}
        <div className="flex flex-wrap gap-3">
          <button className="btn-ghost" disabled={!canSave} onClick={() => void save(false)}>Lưu đối chiếu, giữ nguyên tồn</button>
          <button className="btn-primary" disabled={!canSave} onClick={() => setConfirmApply(true)}>Cập nhật tồn theo số đã đếm</button>
        </div>
      </fieldset>

      <div className="glass-card space-y-2 p-5">
        <h3 className="text-xl text-white">Phiếu kiểm gần đây</h3>
        {history.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center justify-between gap-x-4 border-t border-white/10 py-2 text-base text-slate-300">
            <EditTitle label={`Xem phiếu kiểm hàng ${row.id}`} actionText="Xem" onEdit={() => { window.api.stockChecks.get(row.id).then(setDetail).catch((error) => toast.error('Chưa mở được phiếu', reason(error))) }}>
              Phiếu #{row.id} · {formatDateTime(row.created_at)}
            </EditTitle>
            <span>{row.lineCount} dòng · {row.differenceCount} lệch · {row.applied ? 'Đã cập nhật tồn' : 'Chỉ đối chiếu'}</span>
          </div>
        ))}
        {!history.length && <p className="text-slate-300">{failed ? 'Chưa tải được' : 'Chưa có phiếu kiểm hàng.'}</p>}
      </div>

      <Modal
        open={confirmApply}
        title="Cập nhật tồn sau kiểm hàng"
        busy={saving}
        onClose={() => setConfirmApply(false)}
        footer={
          <>
            <button className="btn-ghost" onClick={() => setConfirmApply(false)}>Quay lại</button>
            <button className="btn-primary" onClick={() => void save(true)}>{saving ? 'Đang lưu...' : 'Xác nhận số đã đếm'}</button>
          </>
        }
      >
        <p className="text-slate-200">Đã đếm {formatNumber(entered.length)} dòng, sửa tồn {formatNumber(different.length)} dòng lệch. Dòng chưa đếm giữ nguyên.</p>
      </Modal>

      <Modal open={!!detail} title={`Phiếu kiểm hàng #${detail?.check.id ?? ''}`} onClose={() => setDetail(null)} width="max-w-3xl">
        <p className="mb-3 text-slate-200">{detail?.check.note}</p>
        {detail?.lines.map((line) => (
          <p key={line.id} className="border-t border-white/10 py-2 text-base text-slate-300">
            <span className="font-semibold text-white">{line.product_name}</span> {line.degree} · Trong app {formatNumber(line.expected_quantity)} · Đếm {formatNumber(line.actual_quantity)}
            {line.difference !== 0 && <span className="text-amber-200"> · Lệch {line.difference > 0 ? '+' : ''}{formatNumber(line.difference)}</span>}
          </p>
        ))}
      </Modal>
    </div>
  )
}
