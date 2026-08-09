import { useState } from 'react'
import { FileSpreadsheet, Upload, CheckCircle2, AlertTriangle, Boxes, Users, Eye } from 'lucide-react'

type Mode = 'inventory' | 'trong' | 'customers'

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
}

export default function ImportPanel(): JSX.Element {
  const [file, setFile] = useState<{ path: string; sheets: { name: string; rows: number }[] } | null>(null)
  const [mode, setMode] = useState<Mode>('inventory')
  const [sheet, setSheet] = useState('')
  const [clearFirst, setClearFirst] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  async function choose(): Promise<void> {
    const res = await window.api.importer.openFile()
    setResult(null)
    if (res) {
      setFile(res)
      const sheet1 = res.sheets.find((s) => s.name.toLowerCase().includes('sheet1')) ?? res.sheets[0]
      setSheet(sheet1?.name ?? '')
      // đoán loại theo tên sheet
      const has = (kw: string): boolean => res.sheets.some((s) => s.name.toLowerCase().includes(kw))
      setMode(has('tròng') ? 'trong' : has('gọng') || has('gong') ? 'inventory' : 'customers')
    }
  }

  async function run(): Promise<void> {
    if (!file) return
    setBusy(true)
    setResult(null)
    try {
      const r = await window.api.importer.run({
        path: file.path,
        sheetName: mode === 'customers' ? sheet : undefined,
        mode,
        clearFirst
      })
      setResult(r)
    } finally {
      setBusy(false)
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
        Nạp dữ liệu cũ từ file Excel. Chọn file → chọn loại → nhập. Dữ liệu được làm sạch tự động (SĐT, ngày, số độ);
        công ty được gắn đúng theo file. Dòng thiếu thông tin sẽ bỏ qua.
      </p>

      <button className="btn-ghost" onClick={choose}>
        <Upload className="h-4 w-4" /> Chọn file Excel...
      </button>

      {file && (
        <div className="mt-4 space-y-4">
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
                <span className="block text-xs text-slate-400">File “Nhập kho gọng…”. Tồn theo công ty + xuất gọng. Hàng tồn nằm trong “Công ty khác”.</span>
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
                <span className="block text-xs text-slate-400">File “Nhập xuất tròng…”. Tồn từng loại tròng + doanh thu xuất tròng.</span>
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
                <span className="block text-xs text-slate-400">File “DANH BẠ KHÁCH HÀNG…”. Chọn đúng sheet bên dưới.</span>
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

          <label className="flex items-center gap-2 text-sm text-amber-200">
            <input type="checkbox" className="h-4 w-4 accent-amber-500" checked={clearFirst} onChange={(e) => setClearFirst(e.target.checked)} />
            Xóa dữ liệu cũ cùng loại trước khi nhập (nhập lại sạch, tránh trùng)
          </label>

          <button className="btn-primary" onClick={run} disabled={busy}>
            <Upload className="h-4 w-4" /> {busy ? 'Đang nhập...' : 'Bắt đầu nhập'}
          </button>
        </div>
      )}

      {result && (
        <div className="mt-4">
          {result.error ? (
            <div className="flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              <AlertTriangle className="h-4 w-4" /> Lỗi: {result.error}
            </div>
          ) : result.sheets ? (
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold text-emerald-100">
                <CheckCircle2 className="h-4 w-4" /> Đã nhập kho xong
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-400">
                      <th className="py-1">Sheet</th>
                      <th className="py-1">Loại</th>
                      <th className="py-1 text-right">Thêm</th>
                      <th className="py-1 text-right">Cộng dồn</th>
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
              <p className="mt-2 text-xs text-slate-400">Mở lại trang Sản phẩm / Báo cáo để xem dữ liệu.</p>
              {result.backupPath && <p className="mt-1 truncate text-xs text-slate-500">Backup trước khi nhập: {result.backupPath}</p>}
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
              {result.backupPath && <p className="mt-1 truncate text-xs text-slate-400">Backup trước khi nhập: {result.backupPath}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
