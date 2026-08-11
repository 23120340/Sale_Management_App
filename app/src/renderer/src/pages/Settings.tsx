import { useEffect, useState } from 'react'
import { FolderOpen, Database, ShieldCheck, Info, SlidersHorizontal, Save, Store, AlertTriangle, Trash2, Wifi } from 'lucide-react'
import ImportPanel from '../components/ImportPanel'
import CardTitle from '../components/CardTitle'
import { useToast } from '../components/Toast'
import defaultLogoUrl from '../assets/app-logo.png'

export default function Settings(): JSX.Element {
  const toast = useToast()
  const [version, setVersion] = useState('')
  const [dataPath, setDataPath] = useState('')
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [savingSettings, setSavingSettings] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const [confirmRestore, setConfirmRestore] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [confirmNetworkReset, setConfirmNetworkReset] = useState(false)
  const [netCfg, setNetCfg] = useState<{ mode: string | null; serverHost?: string; port: number } | null>(null)
  const [localIp, setLocalIp] = useState<string | null>(null)
  const [logoPreviewFailed, setLogoPreviewFailed] = useState(false)
  const [backupDir, setBackupDir] = useState('')
  const [backups, setBackups] = useState<BackupInfo[]>([])

  function logoSrc(path?: string): string | null {
    if (!path) return null
    if (path.startsWith('file://')) return path
    return encodeURI(`file:///${path.replace(/\\/g, '/')}`)
  }

  async function chooseLogo(): Promise<void> {
    const res = await window.api.system.selectLogo()
    if (!res.ok || !res.path) return
    setVal('shopLogoPath', res.path)
    await window.api.settings.set('shopLogoPath', res.path)
    toast.success('Đã cập nhật logo cửa hàng')
  }

  async function removeLogo(): Promise<void> {
    setVal('shopLogoPath', '')
    await window.api.settings.set('shopLogoPath', '')
    toast.notify('Đã bỏ logo cửa hàng', { type: 'info' })
  }

  async function backupData(): Promise<void> {
    setBackingUp(true)
    try {
      const res = await window.api.system.backupData()
      if (res.ok) {
        toast.success('Đã sao lưu dữ liệu', res.path)
        await loadBackups()
      }
      else if (res.error) toast.error('Sao lưu thất bại', res.error)
    } finally {
      setBackingUp(false)
    }
  }

  async function restoreData(): Promise<void> {
    setRestoring(true)
    try {
      const res = await window.api.system.restoreData()
      if (res.ok) {
        toast.success('Đã phục hồi dữ liệu', 'Ứng dụng sẽ tải lại')
        setConfirmRestore(false)
        setTimeout(() => window.location.reload(), 800)
      } else if (res.error) {
        toast.error('Phục hồi thất bại', res.error)
      }
    } finally {
      setRestoring(false)
    }
  }
  
  async function resetData(): Promise<void> {
    setResetting(true)
    try {
      const res = await window.api.system.resetData()
      if (!res.ok) {
        toast.error('Reset thất bại', res.error ?? 'Không thể reset dữ liệu')
        return
      }
      toast.success('Đã xóa toàn bộ dữ liệu', res.backupPath ? `Đã sao lưu trước khi xóa: ${res.backupPath}` : 'Hãy nhập dữ liệu mới trong mục Nhập dữ liệu')
      setConfirmReset(false)
      setTimeout(() => window.location.reload(), 800)
    } finally {
      setResetting(false)
    }
  }

  async function loadBackups(): Promise<void> {
    try {
      const res = await window.api.system.listBackups()
      if (res.ok) {
        setBackupDir(res.dir ?? '')
        setBackups(res.backups)
      }
    } catch {
      setBackups([])
    }
  }

  useEffect(() => {
    window.api.system.version().then(setVersion).catch(console.error)
    window.api.system.userDataPath().then(setDataPath).catch(console.error)
    window.api.settings.all().then(setSettings).catch(console.error)
    loadBackups()
  }, [])

  useEffect(() => {
    window.api.network.getConfig().then(setNetCfg)
    window.api.network.localIp().then(setLocalIp)
  }, [])

  useEffect(() => {
    setLogoPreviewFailed(false)
  }, [settings.shopLogoPath])

  function setVal(key: string, value: string): void {
    setSettings((s) => ({ ...s, [key]: value }))
  }

  const previewLogo = logoSrc(settings.shopLogoPath)
  const previewLogoSrc = previewLogo && !logoPreviewFailed ? previewLogo : defaultLogoUrl

  function backupSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  }

  function backupDate(value: string): string {
    const d = new Date(value)
    return isNaN(d.getTime()) ? value : d.toLocaleString('vi-VN')
  }

  async function saveSettings(): Promise<void> {
    setSavingSettings(true)
    try {
      await Promise.all(
        ['lowStockThreshold', 'reorderPoint', 'shopName', 'shopPhone', 'shopAddress', 'shopLogoPath'].map((k) =>
          window.api.settings.set(k, settings[k] ?? '')
        )
      )
      toast.success('Đã lưu cài đặt')
    } finally {
      setSavingSettings(false)
    }
  }

  return (
    <div className="grid max-w-4xl gap-5">
      <div className="glass-card animate-fade-up p-5">
        <div className="mb-4 flex items-center gap-2 text-slate-200">
          <SlidersHorizontal className="h-5 w-5 text-brand-300" />
          <h2 className="text-2xl text-white">Tham số kho & cửa hàng</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Mốc “sắp hết hàng” (tồn ≤)</label>
            <input
              className="input"
              type="number"
              min={0}
              value={settings.lowStockThreshold ?? ''}
              onChange={(e) => setVal('lowStockThreshold', e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-500">Sản phẩm có tồn ≤ giá trị này sẽ vào danh sách sắp hết hàng.</p>
          </div>
          <div>
            <label className="label">Mốc tồn kho tối thiểu (gợi ý nhập)</label>
            <input
              className="input"
              type="number"
              min={0}
              value={settings.reorderPoint ?? ''}
              onChange={(e) => setVal('reorderPoint', e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-500">Dùng để cảnh báo cần nhập thêm hàng.</p>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2 text-slate-200">
          <Store className="h-4 w-4 text-accent-400" />
          <h3 className="font-sans text-base font-semibold">Thông tin in hóa đơn</h3>
        </div>
        <div className="mt-2 grid gap-4 sm:grid-cols-3">
          <input className="input" placeholder="Tên cửa hàng" value={settings.shopName ?? ''} onChange={(e) => setVal('shopName', e.target.value)} />
          <input className="input" placeholder="Điện thoại" value={settings.shopPhone ?? ''} onChange={(e) => setVal('shopPhone', e.target.value)} />
          <input className="input" placeholder="Địa chỉ" value={settings.shopAddress ?? ''} onChange={(e) => setVal('shopAddress', e.target.value)} />
        </div>
        <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="grid h-16 w-16 place-items-center overflow-hidden rounded-xl border border-white/10 bg-ink-900/70">
              <img src={previewLogoSrc} className="h-full w-full object-contain" onError={() => setLogoPreviewFailed(true)} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white">Logo cửa hàng</p>
              <p className="truncate text-xs text-slate-400">{settings.shopLogoPath || 'Chưa chọn logo'}</p>
            </div>
            <button className="btn-ghost" onClick={chooseLogo}>
              <FolderOpen className="h-4 w-4" /> Chọn logo
            </button>
            {settings.shopLogoPath && (
              <button className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200 hover:bg-rose-500/20" onClick={removeLogo}>
                <Trash2 className="inline h-4 w-4" /> Bỏ logo
              </button>
            )}
          </div>
        </div>
        <button className="btn-primary mt-4" onClick={saveSettings} disabled={savingSettings}>
          <Save className="h-4 w-4" /> {savingSettings ? 'Đang lưu...' : 'Lưu cài đặt'}
        </button>
      </div>

      <ImportPanel />

      <div className="glass-card animate-fade-up border border-rose-500/20 p-5">
        <div className="mb-3 flex items-center gap-2 text-rose-200">
          <AlertTriangle className="h-5 w-5 text-rose-400" />
          <h2 className="text-2xl text-white">Reset dữ liệu</h2>
        </div>
        <p className="text-sm text-slate-400">
          Xóa toàn bộ sản phẩm, tồn kho, hóa đơn, khách hàng, công ty… để nhập lại dữ liệu mới từ đầu. Cài đặt cửa hàng được
          giữ lại. <span className="text-rose-300">Thao tác này không thể hoàn tác</span> — nên sao lưu tệp dữ liệu trước.
        </p>
        {!confirmReset ? (
          <button
            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-sm font-medium text-rose-200 hover:bg-rose-500/20"
            onClick={() => setConfirmReset(true)}
          >
            <Trash2 className="h-4 w-4" /> Reset toàn bộ dữ liệu
          </button>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
            <span className="text-sm text-rose-100">Bạn chắc chắn muốn xóa hết dữ liệu?</span>
            <button
              className="inline-flex items-center gap-2 rounded-lg bg-rose-500/80 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-60"
              onClick={resetData}
              disabled={resetting}
            >
              <Trash2 className="h-4 w-4" /> {resetting ? 'Đang xóa...' : 'Xác nhận xóa hết'}
            </button>
            <button className="btn-ghost" onClick={() => setConfirmReset(false)} disabled={resetting}>
              Hủy
            </button>
          </div>
        )}
      </div>

      <div className="glass-card animate-fade-up p-5">
        <div className="mb-4 flex items-center gap-2 text-slate-200">
          <Database className="h-5 w-5 text-brand-300" />
          <h2 className="text-2xl text-white">Dữ liệu & Sao lưu</h2>
        </div>
        <p className="text-sm text-slate-400">
          Toàn bộ dữ liệu được lưu trong một tệp <span className="text-slate-200">salemanagement.db</span> (SQLite) trên máy
          này. Dùng nút bên dưới để sao lưu ra một tệp riêng, hoặc phục hồi lại từ tệp đã sao lưu trước đó.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <code className="flex-1 truncate rounded-lg bg-ink-900/60 px-3 py-2 text-xs text-slate-300">
            {dataPath || 'Đang tải...'}
          </code>
          <button className="btn-ghost" onClick={() => window.api.system.openUserData()}>
            <FolderOpen className="h-4 w-4" /> Mở thư mục dữ liệu
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-3">
          <button className="btn-primary" onClick={backupData} disabled={backingUp}>
            <Save className="h-4 w-4" /> {backingUp ? 'Đang sao lưu...' : 'Sao lưu dữ liệu'}
          </button>

          {!confirmRestore ? (
            <button
              className="inline-flex items-center gap-2 rounded-xl border border-brand-500/30 bg-brand-500/10 px-4 py-2 text-sm font-medium text-brand-200 hover:bg-brand-500/20"
              onClick={() => setConfirmRestore(true)}
            >
              <FolderOpen className="h-4 w-4" /> Phục hồi từ tệp sao lưu
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
              <span className="text-sm text-amber-100">
                Phục hồi sẽ ghi đè toàn bộ dữ liệu hiện tại. Chọn tệp .db đã sao lưu để tiếp tục.
              </span>
              <button
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500/80 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-500 disabled:opacity-60"
                onClick={restoreData}
                disabled={restoring}
              >
                {restoring ? 'Đang phục hồi...' : 'Chọn tệp & phục hồi'}
              </button>
              <button className="btn-ghost" onClick={() => setConfirmRestore(false)} disabled={restoring}>
                Hủy
              </button>
            </div>
          )}
        </div>

        <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">Backup tự động</p>
              <p className="truncate text-xs text-slate-400">{backupDir || 'Tạo khi app mở ở chế độ một mình/máy chủ'}</p>
            </div>
            <div className="flex gap-2">
              <button className="btn-ghost" onClick={loadBackups}>
                Tải lại
              </button>
              <button className="btn-ghost" onClick={() => window.api.system.openBackupDir()}>
                <FolderOpen className="h-4 w-4" /> Mở thư mục backup
              </button>
            </div>
          </div>
          <div className="mt-3 overflow-hidden rounded-lg border border-white/10">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.03] text-left uppercase text-slate-500">
                  <th className="px-3 py-2 font-medium">Tên file</th>
                  <th className="px-3 py-2 font-medium">Loại</th>
                  <th className="px-3 py-2 font-medium">Thời gian</th>
                  <th className="px-3 py-2 text-right font-medium">Dung lượng</th>
                </tr>
              </thead>
              <tbody>
                {backups.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-5 text-center text-slate-500">
                      Chưa có bản backup nào trong thư mục tự động.
                    </td>
                  </tr>
                ) : (
                  backups.slice(0, 5).map((backup) => (
                    <tr key={backup.path} className="border-b border-white/5 last:border-0">
                      <td className="max-w-[320px] truncate px-3 py-2 text-slate-200" title={backup.path}>
                        {backup.name}
                      </td>
                      <td className="px-3 py-2 text-slate-400">{backup.reason}</td>
                      <td className="px-3 py-2 text-slate-400">{backupDate(backup.createdAt)}</td>
                      <td className="px-3 py-2 text-right text-slate-300">{backupSize(backup.size)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="glass-card animate-fade-up p-5" style={{ animationDelay: '80ms' }}>
          <div className="mb-3 flex items-center gap-2 text-slate-200">
            <ShieldCheck className="h-5 w-5 text-accent-400" />
            <h3 className="text-lg">Người dùng & phân quyền</h3>
          </div>
          <p className="text-sm text-slate-400">
            Tài khoản mặc định: <span className="text-slate-200">admin / admin</span>. Quản lý người dùng và phân quyền
            (Chủ / Quản lý / Nhân viên) sẽ bổ sung ở giai đoạn sau.
          </p>
        </div>

        <div className="glass-card animate-fade-up p-5" style={{ animationDelay: '140ms' }}>
          <div className="mb-3 flex items-center gap-2 text-slate-200">
            <Info className="h-5 w-5 text-brand-300" />
            <h3 className="text-lg">Thông tin</h3>
          </div>
          <ul className="space-y-1.5 text-sm text-slate-300">
            <li>Phiên bản: {version || '—'}</li>
            <li>Nền tảng: Electron + React + SQLite</li>
            <li>Chế độ: Cài đặt trên máy (offline)</li>
          </ul>
        </div>
      </div>
      
      <div className="glass-card p-4">
        <CardTitle icon={Wifi}>Kết nối mạng</CardTitle>
        <p className="text-sm text-slate-400 mb-2">
          Chế độ hiện tại: <span className="text-white">{
            netCfg?.mode === 'server' ? 'Máy chủ' : netCfg?.mode === 'client' ? 'Máy khách' : 'Một mình'
          }</span>
        </p>
        {netCfg?.mode === 'server' && (
          <p className="mb-3 text-sm text-slate-300">
            Địa chỉ IP để máy khách kết nối: <code className="rounded bg-ink-900/60 px-2 py-1 text-brand-200">{localIp ?? 'Đang tải...'}</code>
          </p>
        )}
        {netCfg?.mode === 'client' && (
          <p className="mb-3 text-sm text-slate-300">
            Đang kết nối tới máy chủ: <code className="rounded bg-ink-900/60 px-2 py-1 text-brand-200">{netCfg.serverHost}</code>
          </p>
        )}
        {!confirmNetworkReset ? (
          <button className="btn-ghost" onClick={() => setConfirmNetworkReset(true)}>
            Đổi chế độ mạng
          </button>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
            <span className="text-sm text-amber-100">Chọn lại chế độ kết nối cho máy này?</span>
            <button
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500/80 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-500"
              onClick={async () => {
                await window.api.network.resetConfig()
                setConfirmNetworkReset(false)
              }}
            >
              Xác nhận
            </button>
            <button className="btn-ghost" onClick={() => setConfirmNetworkReset(false)}>
              Hủy
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
