import { useEffect, useRef, useState } from 'react'
import { FileSpreadsheet, Upload, CheckCircle2, AlertTriangle, Boxes, Users, Eye } from 'lucide-react'

type Mode = 'inventory' | 'trong' | 'customers'
interface CellEdit {sheet:string;address:string;value:string|number|boolean|null}
interface EditRow {sheet:string;row:number;cells:{address:string;column:string;header:string;raw:string|number|boolean|null;value:string|number|boolean|null}[]}

interface SheetResult {
  sheet: string
  action: string
  imported: number
  updated: number
  skipped: number
}
interface Result {
  imported?: number
  updated?: number
  skipped?: number
  total?: number
  error?: string
  backupPath?: string
  sheets?: SheetResult[]
  duplicate?: boolean
  message?: string
}
interface Preview {
  grid?:EditRow[]
  canImport: boolean; previewToken?: string; error?: string; totalRows?: number
  summary?: { new: number; old: number; update: number; conflict: number }
  rows?: { kind: string; sheet: string; row: number; status: string; reason: string; identity: string;interpreted?:string; before?: number; after?: number }[]
}

export default function ImportPanel(): JSX.Element {
  const [file, setFile] = useState<{ path: string; sheets: { name: string; rows: number }[] } | null>(null)
  const [mode, setMode] = useState<Mode>('inventory')
  const [sheet, setSheet] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [strategy,setStrategy] = useState<'sync'|'append'>('sync')
  const [snapshotAt,setSnapshotAt] = useState(''), [confirmBaseline,setConfirmBaseline] = useState(false)
  const [preview,setPreview] = useState<Preview | null>(null)
  const [edits,setEdits]=useState<CellEdit[]>([]),[focusSheet,setFocusSheet]=useState(''),[focusNumber,setFocusNumber]=useState('')
  const pending = useRef(false)
  useEffect(() => {setPreview(null)},[file,mode,sheet,strategy,snapshotAt,confirmBaseline])
  useEffect(()=>{setEdits([]);setFocusNumber('');setFocusSheet('')},[file,mode,sheet])
  useEffect(()=>{setPreview(previous=>previous?{...previous,canImport:false,previewToken:undefined}:null)},[edits])
  useEffect(() => {setResult(null)},[mode,sheet,strategy,snapshotAt,confirmBaseline])
  const options = () => ({path:file?.path ?? '',sheetName:mode==='customers' ? sheet : undefined,mode,strategy,snapshotAt:mode==='customers' ? null : snapshotAt,confirmBaseline:strategy==='sync' && confirmBaseline,edits,focusRow:focusNumber ? {sheet:focusSheet||sheet||file?.sheets[0]?.name||'',row:Number(focusNumber)} : undefined})

  async function choose(): Promise<void> {
    if(pending.current)return
    pending.current=true;setBusy(true)
    setResult(null)
    try {
      const res = await window.api.importer.openFile()
      if (!res) return
      setFile(res)
      const sheet1 = res.sheets.find((s) => s.name.toLowerCase().includes('sheet1')) ?? res.sheets[0]
      setSheet(sheet1?.name ?? '')
      // đoán loại theo tên sheet
      const has = (kw: string): boolean => res.sheets.some((s) => s.name.toLowerCase().includes(kw))
      setMode(has('tròng') ? 'trong' : has('gọng') || has('gong') ? 'inventory' : 'customers')
    } catch (error) { setFile(null); setResult({ error: String(error instanceof Error ? error.message : error) }) }
    finally {pending.current=false;setBusy(false)}
  }

  async function examine(): Promise<void> {
    if(!file || pending.current)return
    pending.current=true;setBusy(true);setResult(null);setPreview(null)
    try {setPreview(await window.api.importer.preview(options()))}
    catch(error){setPreview({canImport:false,error:error instanceof Error ? error.message : String(error)})}
    finally{pending.current=false;setBusy(false)}
  }

  async function run(): Promise<void> {
    if (!file || pending.current || !preview?.canImport || !preview.previewToken) return
    pending.current=true
    setBusy(true)
    setResult(null)
    try {
      const r = await window.api.importer.run({...options(),previewToken:preview.previewToken})
      setResult(r)
    } catch (error) {
      setResult({ error: String(error instanceof Error ? error.message : error) })
    } finally {
      setBusy(false)
      pending.current=false;setPreview(null)
    }
  }

  const fileName = file?.path.split(/[\\/]/).pop()

  return (
    <div className="glass-card animate-fade-up p-5">
      <div className="mb-4 flex items-center gap-2 text-slate-200">
        <FileSpreadsheet className="h-5 w-5 text-accent-400" />
        <h2 className="text-2xl text-white">Nhập dữ liệu từ Excel</h2>
      </div>
      <p className="mb-4 text-sm text-slate-400">
        Chọn file, chọn cách nạp rồi xem trước dòng cũ, dòng mới và chỗ cần kiểm tra. Chỉ nạp khi đối chiếu hợp lệ.
        Ứng dụng sao lưu trước khi ghi và giữ lịch sử bán hàng, đơn kính đã có.
      </p>

      <button className="btn-ghost" onClick={choose} disabled={busy}>
        <Upload className="h-4 w-4" /> Chọn file Excel...
      </button>

      {file && (
        <fieldset disabled={busy} className="mt-4 min-w-0 space-y-4">
          <p className="text-sm text-slate-300">
            Đã chọn: <span className="font-medium text-white">{fileName}</span>
          </p>

          <div className="grid gap-2 sm:grid-cols-3">
            <button
              onClick={() => setMode('inventory')}
              className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                mode === 'inventory' ? 'border-brand-400/50 bg-brand-500/15' : 'border-white/10 bg-white/5 hover:bg-white/10'
              }`}
            >
              <Boxes className="mt-0.5 h-5 w-5 text-brand-300" />
              <span>
                <span className="block text-sm font-semibold text-white">Kho gọng (tự động)</span>
                <span className="block text-sm text-slate-400">Tệp “Nhập kho gọng…”: tồn theo công ty và gọng đã xuất. Hàng tồn nằm trong “Công ty khác”.</span>
              </span>
            </button>
            <button
              onClick={() => setMode('trong')}
              className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                mode === 'trong' ? 'border-brand-400/50 bg-brand-500/15' : 'border-white/10 bg-white/5 hover:bg-white/10'
              }`}
            >
              <Eye className="mt-0.5 h-5 w-5 text-accent-400" />
              <span>
                <span className="block text-sm font-semibold text-white">Kho tròng (nhập/xuất)</span>
                <span className="block text-sm text-slate-400">Tệp “Nhập xuất tròng…”: tồn từng loại tròng và tròng đã xuất.</span>
              </span>
            </button>
            <button
              onClick={() => setMode('customers')}
              className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                mode === 'customers' ? 'border-brand-400/50 bg-brand-500/15' : 'border-white/10 bg-white/5 hover:bg-white/10'
              }`}
            >
              <Users className="mt-0.5 h-5 w-5 text-accent-400" />
              <span>
                <span className="block text-sm font-semibold text-white">Khách hàng & đơn (danh bạ)</span>
                <span className="block text-sm text-slate-400">Tệp “DANH BẠ KHÁCH HÀNG…”: chọn đúng trang tính bên dưới.</span>
              </span>
            </button>
          </div>

          {mode === 'customers' && (
            <div>
              <label className="label">Sheet chứa danh bạ</label>
              <select className="input w-full sm:w-72" value={sheet} onChange={(e) => setSheet(e.target.value)}>
                {file.sheets.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name} ({s.rows} dòng)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="rounded-xl border border-white/10 p-3 text-sm text-slate-200"><input type="radio" name="import-strategy" checked={strategy==='sync'} onChange={() => setStrategy('sync')} /> Nạp lại / đối chiếu toàn bộ file<p className="mt-1 text-sm text-slate-400">Kiểm tra tất cả dòng, giữ dòng đã có, áp dụng phần thay đổi tồn nguồn đã đối chiếu. Không xóa lịch sử hoặc các dòng vắng mặt trong file.</p></label>
            <label className="rounded-xl border border-white/10 p-3 text-sm text-slate-200"><input type="radio" name="import-strategy" checked={strategy==='append'} onChange={() => setStrategy('append')} /> Chỉ nạp dòng mới<p className="mt-1 text-sm text-slate-400">Dùng mã hàng, ngày, chứng từ và dữ liệu đã nạp để bỏ qua dòng cũ. Không cộng lại số tồn tổng hợp của hàng đã có.</p></label>
          </div>
          {mode!=='customers' && <div className="space-y-2">
            <label className="label" htmlFor="import-snapshot-at">Số tồn trong file được chốt lúc</label><input id="import-snapshot-at" aria-label="Thời điểm chốt tồn Excel" type="datetime-local" className="input max-w-sm" value={snapshotAt} onChange={e => setSnapshotAt(e.target.value)} />
            {strategy==='sync' && <label className="flex items-start gap-2 text-sm text-slate-300"><input type="checkbox" checked={confirmBaseline} onChange={e => setConfirmBaseline(e.target.checked)} /> Xác nhận dùng số tồn trong file làm mốc kiểm kê đầu tiên nếu nguồn này chưa từng được đối chiếu. Chỉ chọn khi đã kiểm tra số tồn và thời điểm chốt.</label>}
          </div>}
          <button className="btn-ghost" onClick={() => void examine()} disabled={busy}><Eye className="h-4 w-4" /> {busy ? 'Đang xử lý...' : 'Xem trước và đối chiếu cũ/mới'}</button>
          <details className="rounded-xl border border-white/10 p-3"><summary className="cursor-pointer text-sm text-brand-200">Đến sheet / dòng cần sửa</summary><div className="mt-3 flex flex-wrap gap-2"><select className="input w-auto" aria-label="Sheet cần sửa" value={focusSheet||sheet} onChange={e=>{setFocusSheet(e.target.value);setPreview(null)}}>{file.sheets.map(item=><option key={item.name}>{item.name}</option>)}</select><input className="input w-32" aria-label="Dòng Excel cần xem" type="number" min={2} max={100000} value={focusNumber} onChange={e=>{setFocusNumber(e.target.value);setPreview(null)}}/><button type="button" className="btn-ghost" onClick={()=>void examine()} disabled={busy}>Xem dòng này</button></div></details>
          {preview && <div className="space-y-3 rounded-xl border border-white/10 p-4">
            {!!edits.length && <p role="status" className="text-sm text-amber-200">Đã sửa {edits.length} ô trong bản xem trước. File gốc giữ nguyên. Bấm “Xem trước và đối chiếu cũ/mới” để kiểm tra lại trước khi nạp.</p>}
            {!!preview.grid?.length && <details open={!!preview.error || !!preview.summary?.conflict} className="rounded-xl border border-white/10 p-3"><summary className="min-h-[44px] cursor-pointer py-2 text-sm font-semibold text-brand-100">Sửa dữ liệu theo từng dòng</summary><p className="mb-3 text-sm text-slate-400">Chỉ sửa nội dung cần thiết. Dòng nguồn và các ô trước/sau được lưu cùng lần nhập; không bỏ qua dòng lỗi hoặc ghi một phần.</p><div className="max-h-[32rem] space-y-3 overflow-auto">{preview.grid.map(row=><fieldset key={row.sheet+':'+row.row} className="min-w-0 rounded-lg border border-white/10 p-3"><legend className="px-1 text-sm text-white">{row.sheet} · dòng {row.row}</legend><div className="grid gap-3 md:grid-cols-2">{row.cells.filter(cell=>cell.header || cell.raw!=null || edits.some(edit=>edit.sheet===row.sheet&&edit.address===cell.address)).map(cell=>{
              const edit=edits.find(item=>item.sheet===row.sheet&&item.address===cell.address),value=edit?edit.value:cell.value
              return <label className="min-w-0" key={cell.address}><span className="block text-sm text-slate-300">{cell.address} · {cell.header||cell.column}</span><span className="block break-words text-sm text-slate-400">Gốc: {cell.raw==null?'(trống)':String(cell.raw)}</span><input className="input mt-1" aria-label={`${row.sheet} ô ${cell.address}`} value={String(value??'')} onChange={event=>{const next=event.target.value;setEdits(current=>[...current.filter(item=>item.sheet!==row.sheet||item.address!==cell.address),{sheet:row.sheet,address:cell.address,value:next}])}}/>{edit&&<button type="button" className="min-h-[44px] text-sm text-brand-200" onClick={()=>setEdits(current=>current.filter(item=>item.sheet!==row.sheet||item.address!==cell.address))}>Dùng lại giá trị gốc</button>}</label>
            })}</div></fieldset>)}</div></details>}
            {preview.summary && <p role="status" className="text-sm text-slate-200">Dòng mới: {preview.summary.new} · Đã có: {preview.summary.old} · Đổi tồn: {preview.summary.update} · Cần kiểm tra: {preview.summary.conflict}</p>}
            {preview.error && <p role="alert" className="text-sm text-rose-300">{preview.error}</p>}
            {preview.rows && preview.rows.length>0 && <div className="max-h-80 overflow-auto"><table className="w-full text-left text-sm text-slate-300"><thead><tr><th className="p-2">Dòng nguồn</th><th className="p-2">Kết quả</th><th className="p-2">Tồn app</th></tr></thead><tbody>{preview.rows.map((row,index) => <tr key={index} className="border-t border-white/10"><td className="p-2">{row.sheet} · dòng {row.row}<p className="max-w-64 break-words text-slate-400">{row.identity}</p></td><td className={`p-2 ${row.status==='conflict' ? 'text-rose-300' : ''}`}>{row.reason}{row.interpreted&&<p className="mt-1 max-w-lg break-words text-sm text-slate-400">{row.interpreted}</p>}</td><td className="p-2">{row.before===undefined ? '—' : `${row.before} → ${row.after ?? 'chưa xác định'}`}</td></tr>)}</tbody></table></div>}
            {(preview.totalRows ?? 0)>500 && <p className="text-sm text-slate-400">Hiện tối đa 500 dòng, ưu tiên các dòng cần kiểm tra. Tổng số vẫn được đối chiếu đầy đủ.</p>}
            <p className="text-sm text-slate-300">{preview.canImport ? 'Đối chiếu hợp lệ. Có thể nạp theo kết quả này.' : 'Chưa nạp dữ liệu. Sửa các chỗ cần kiểm tra hoặc chọn lại đúng cách nạp rồi xem trước lần nữa.'}</p>
          </div>}

          <button className="btn-primary" onClick={run} disabled={busy || !preview?.canImport}>
            <Upload className="h-4 w-4" /> {busy ? 'Đang nhập...' : 'Bắt đầu nhập'}
          </button>
        </fieldset>
      )}

      {result && (
        <div className="mt-4">
          {result.error ? (
            <div className="flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              <AlertTriangle className="h-4 w-4" /> Lỗi: {result.error}
            </div>
          ) : result.duplicate ? (
            <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-100">{result.message}</div>
          ) : result.sheets ? (
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold text-emerald-100">
                <CheckCircle2 className="h-4 w-4" /> Đã nhập kho xong
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-sm uppercase text-slate-400">
                      <th className="py-1">Sheet</th>
                      <th className="py-1">Loại</th>
                      <th className="py-1 text-right">Thêm</th>
                      <th className="py-1 text-right">Cập nhật</th>
                      <th className="py-1 text-right">Bỏ qua</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.sheets.map((s) => (
                      <tr key={s.sheet} className="border-t border-white/5 text-slate-200">
                        <td className="py-1">{s.sheet}</td>
                        <td className="py-1 text-slate-400">{s.action}</td>
                        <td className="py-1 text-right">{s.imported}</td>
                        <td className="py-1 text-right">{s.updated}</td>
                        <td className="py-1 text-right">{s.skipped}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-sm text-slate-400">Mở trang Sản phẩm hoặc Báo cáo để xem dữ liệu.</p>
              {result.backupPath && <p className="mt-1 truncate text-sm text-slate-400">Bản sao lưu trước khi nạp: {result.backupPath}</p>}
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
              <div className="mb-1 flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4" /> Hoàn tất
              </div>
              <p className="text-slate-200">
                Tổng dòng: {result.total ?? 0} · Thêm: {result.imported ?? 0} · Cập nhật: {result.updated ?? 0} · Bỏ qua:{' '}
                {result.skipped ?? 0}
              </p>
              {result.backupPath && <p className="mt-1 truncate text-sm text-slate-400">Bản sao lưu trước khi nạp: {result.backupPath}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
