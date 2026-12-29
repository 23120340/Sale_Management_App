import { useEffect, useRef, useState } from 'react'
import { FolderOpen, Database, SlidersHorizontal, Save, Store, AlertTriangle, Trash2, Wifi } from 'lucide-react'
import ImportPanel from '../components/ImportPanel'
import CardTitle from '../components/CardTitle'
import OutsideBackup from '../components/OutsideBackup'
import { OwnerPinCard, useOwner } from '../components/OwnerPin'
import { useToast } from '../components/Toast'
import defaultLogoUrl from '../assets/app-logo.png'
import { formatDateTime } from '../lib/format'

/** Báo cho cột trái đọc lại tên và logo cửa hàng, không cần mở lại ứng dụng. */
const announceSaved = (): void => { window.dispatchEvent(new Event('shop-settings-saved')) }

export default function Settings(): JSX.Element {
  const toast = useToast()
  const unlock = useOwner()
  const shopNameInput = useRef<HTMLInputElement>(null)
  const [version, setVersion] = useState('')
  const [dataPath, setDataPath] = useState('')
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [savingSettings, setSavingSettings] = useState(false)
  const [changingLogo, setChangingLogo] = useState(false)
  const settingsPending = useRef(false)
  const dataPending = useRef(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const [confirmRestore, setConfirmRestore] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [confirmNetworkReset, setConfirmNetworkReset] = useState(false)
  const [netCfg, setNetCfg] = useState<{ mode: string | null; serverHost?: string; port: number; paired: boolean } | null>(null)
  const [visiblePairingKey, setVisiblePairingKey] = useState('')
  const [localIp, setLocalIp] = useState<string | null>(null)
  const [logoPreviewFailed, setLogoPreviewFailed] = useState(false)
  const [backupDir, setBackupDir] = useState('')
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [backupError, setBackupError] = useState('')

  function logoSrc(path?: string): string | null {
    if (!path) return null
    if (path.startsWith('file://')) return path
    return encodeURI(`file:///${path.replace(/\\/g, '/')}`)
  }

  async function chooseLogo(): Promise<void> {
    if (settingsPending.current) return
    settingsPending.current = true; setChangingLogo(true)
    try {
      const res = await window.api.system.selectLogo()
      if (!res.ok || !res.path) { if ('error' in res && res.error) throw new Error(String(res.error)); return }
      const saved = await window.api.settings.set('shopLogoPath', res.path)
      if (!saved.ok) throw new Error('Máy chủ chưa xác nhận lưu logo')
      setVal('shopLogoPath', res.path)
      announceSaved()
      toast.success('Đã cập nhật logo cửa hàng')
    } catch (error) { toast.error('Không cập nhật được logo', error instanceof Error ? error.message : '') }
    finally { settingsPending.current = false; setChangingLogo(false) }
  }

  async function removeLogo(): Promise<void> {
    if (settingsPending.current) return
    settingsPending.current = true; setChangingLogo(true)
    try {
      const result = await window.api.settings.set('shopLogoPath', '')
      if (!result.ok) throw new Error('Máy chủ chưa xác nhận bỏ logo')
      setVal('shopLogoPath', '')
      announceSaved()
      toast.notify('Đã bỏ logo cửa hàng', { type: 'info' })
    } catch (error) { toast.error('Không bỏ được logo', error instanceof Error ? error.message : '') }
    finally { settingsPending.current = false; setChangingLogo(false) }
  }

  async function backupData(): Promise<void> {
    if (dataPending.current) return
    dataPending.current = true
    setBackingUp(true)
    try {
      const res = await window.api.system.backupData()
      if (res.ok) {
        toast.success('Đã sao lưu dữ liệu', res.path)
        await loadBackups()
      }
      else if (res.error) toast.error('Sao lưu thất bại', res.error)
    } catch (error) { toast.error('Sao lưu thất bại', error instanceof Error ? error.message : '') }
    finally {
      dataPending.current = false
      setBackingUp(false)
    }
  }

  async function restoreData(): Promise<void> {
    if (dataPending.current || !(await unlock())) return
    dataPending.current = true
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
    } catch (error) { toast.error('Phục hồi thất bại', error instanceof Error ? error.message : '') }
    finally {
      dataPending.current = false
      setRestoring(false)
    }
  }
  
  async function resetData(): Promise<void> {
    if (dataPending.current || !(await unlock())) return
    dataPending.current = true
    setResetting(true)
    try {
      const res = await window.api.system.resetData()
      if (!res.ok) {
        if (res.error) toast.error('Chưa xóa được dữ liệu', res.error)
        return
      }
      toast.success('Đã xóa toàn bộ dữ liệu', res.backupPath ? `Đã sao lưu trước khi xóa: ${res.backupPath}` : 'Hãy nhập dữ liệu mới trong mục Nhập dữ liệu')
      setConfirmReset(false)
      setTimeout(() => window.location.reload(), 800)
    } catch (error) { toast.error('Chưa xóa được dữ liệu', error instanceof Error ? error.message : '') }
    finally {
      dataPending.current = false
      setResetting(false)
    }
  }

  async function loadBackups(showError = true): Promise<void> {
    try {
      const res = await window.api.system.listBackups()
      if (res.ok) {
        setBackupDir(res.dir ?? '')
        setBackups(res.backups)
        setBackupError('')
      } else throw new Error(res.error || 'Không tải được danh sách sao lưu')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Không tải được danh sách sao lưu'
      setBackupError(message)
      if (showError) toast.error('Không tải được danh sách sao lưu', message)
    }
  }

  useEffect(() => {
    window.api.system.version().then(setVersion).catch(error => toast.error('Không tải được phiên bản', String(error)))
    window.api.system.userDataPath().then(setDataPath).catch(error => toast.error('Không tải được thư mục dữ liệu', String(error)))
  }, [])

  useEffect(() => {
    window.api.network.getConfig()
      .then(config => { setNetCfg(config); return config.mode }, error => { toast.error('Không tải được cấu hình mạng', String(error)); return null })
      .then(mode => {
        if (mode === 'client') return
        window.api.settings.all().then(setSettings).catch(error => toast.error('Không tải được cài đặt', String(error)))
        void loadBackups(false)
      })
    window.api.network.localIp().then(setLocalIp).catch(error => toast.error('Không tải được địa chỉ mạng', String(error)))
  }, [])

  useEffect(() => {
    setLogoPreviewFailed(false)
  }, [settings.shopLogoPath])

  function setVal(key: string, value: string): void {
    setSettings((s) => ({ ...s, [key]: value }))
  }

  const previewLogo = logoSrc(settings.shopLogoPath)
  const previewLogoSrc = previewLogo && !logoPreviewFailed ? previewLogo : defaultLogoUrl

  function backupReason(reason: string): string {
    if (reason === 'auto-daily') return 'Tự động mỗi ngày'
    if (reason === 'before-reset-data') return 'Trước khi xóa dữ liệu'
    if (reason === 'before-restore-data') return 'Trước khi phục hồi'
    if (reason.startsWith('before-import')) return 'Trước khi nạp Excel'
    return reason === 'manual' ? 'Tự lưu' : reason
  }

  function backupSize(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  }

  async function saveSettings(): Promise<void> {
    if (settingsPending.current) return
    settingsPending.current = true
    setSavingSettings(true)
    try {
      for (const key of ['lowStockThreshold']) {
        if (!/^\d+$/.test(settings[key] ?? '') || Number(settings[key]) > 10000000) throw new Error('Mốc sắp hết hàng phải là số nguyên từ 0 đến 10.000.000')
      }
      const result = await window.api.settings.setMany(Object.fromEntries(
        ['lowStockThreshold', 'shopName', 'shopPhone', 'shopAddress', 'shopLogoPath'].map(k => [k, settings[k] ?? ''])
      ))
      if (!result.ok) throw new Error('Cài đặt chưa được lưu; vui lòng kiểm tra và lưu lại')
      announceSaved()
      toast.success('Đã lưu cài đặt')
    } catch (error) { toast.error('Chưa lưu được cài đặt', error instanceof Error ? error.message : '') }
    finally {
      settingsPending.current = false
      setSavingSettings(false)
    }
  }

  async function openDirectory(kind: 'data' | 'backup'): Promise<void> {
    try {
      const result = await (kind === 'data' ? window.api.system.openUserData() : window.api.system.openBackupDir())
      if (!result.ok) throw new Error('error' in result ? String(result.error) : 'Không mở được thư mục')
    } catch (error) { toast.error('Không mở được thư mục', error instanceof Error ? error.message : '') }
  }

  // Máy khách không giữ dữ liệu, nên chỉ thấy phần kết nối; mọi việc khác làm ở Máy chủ.
  const client = netCfg?.mode === 'client'

  return (
    <div className="grid max-w-4xl grid-cols-[minmax(0,1fr)] gap-5">
      {client ? (
        <div className="glass-card animate-fade-up p-5">
          <CardTitle icon={Database}>Dữ liệu ở Máy chủ</CardTitle>
          <p className="text-base text-slate-200">Đổi tên cửa hàng, nhập Excel, sao lưu, phục hồi: mở Cài đặt trên Máy chủ.</p>
        </div>
      ) : (
        <>
          <fieldset disabled={savingSettings || changingLogo} className="glass-card min-w-0 animate-fade-up p-5">
            <CardTitle icon={SlidersHorizontal}>Cửa hàng & tồn kho</CardTitle>
            <div className="flex items-center gap-2 text-slate-200">
              <Store aria-hidden="true" className="h-5 w-5 text-accent-400" />
              <h3 className="text-base">Thông tin in trên hóa đơn</h3>
            </div>
            <div className="mt-2 grid gap-4 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor="shop-name">Tên cửa hàng</label>
                <input id="shop-name" ref={shopNameInput} className="input" value={settings.shopName ?? ''} onChange={(e) => setVal('shopName', e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="shop-phone">Điện thoại</label>
                <input id="shop-phone" className="input" value={settings.shopPhone ?? ''} onChange={(e) => setVal('shopPhone', e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="shop-address">Địa chỉ</label>
                <input id="shop-address" className="input" value={settings.shopAddress ?? ''} onChange={(e) => setVal('shopAddress', e.target.value)} />
              </div>
            </div>
            <div className="mt-4 max-w-sm">
              <label className="label" htmlFor="low-stock">Báo “sắp hết hàng” khi còn ≤</label>
              <input
                id="low-stock"
                className="input"
                type="number"
                min={0}
                value={settings.lowStockThreshold ?? ''}
                onChange={(e) => setVal('lowStockThreshold', e.target.value)}
              />
              <p className="mt-1 text-sm text-slate-300">Gọng / kính mát còn ít hơn hoặc bằng số này sẽ hiện ở thẻ “Sắp hết hàng”.</p>
            </div>
            <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="grid h-16 w-16 place-items-center overflow-hidden rounded-xl border border-white/10 bg-ink-900/70">
                  <img src={previewLogoSrc} alt="Logo cửa hàng" className="h-full w-full object-contain" onError={() => setLogoPreviewFailed(true)} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">Logo cửa hàng</p>
                  <p className="truncate text-sm text-slate-300">{settings.shopLogoPath ? 'Đang dùng logo của cửa hàng' : 'Đang dùng logo mặc định'}</p>
                </div>
                <button disabled={changingLogo || savingSettings} className="btn-ghost" onClick={chooseLogo}>
                  <FolderOpen className="h-4 w-4" /> Chọn logo
                </button>
                {settings.shopLogoPath && (
                  <button disabled={changingLogo || savingSettings} className="btn-danger" onClick={removeLogo}>
                    <Trash2 className="h-4 w-4" /> Bỏ logo
                  </button>
                )}
              </div>
            </div>
            <button className="btn-primary mt-4" onClick={saveSettings} disabled={savingSettings || changingLogo}>
              <Save className="h-4 w-4" /> {savingSettings ? 'Đang lưu...' : 'Lưu cài đặt'}
            </button>
          </fieldset>

          <OwnerPinCard />

          <ImportPanel />

          <div className="glass-card animate-fade-up p-5">
            <div className="mb-4 flex items-center gap-2 text-slate-200">
              <Database className="h-5 w-5 text-brand-300" />
              <h2 className="text-2xl text-white">Dữ liệu & Sao lưu</h2>
            </div>
            <p className="text-base text-slate-300">Dữ liệu nằm trên máy này.</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <code className="flex-1 truncate rounded-lg bg-ink-900/60 px-3 py-2 text-sm text-slate-300">
                {dataPath || 'Đang tải...'}
              </code>
              <button className="btn-ghost" onClick={() => openDirectory('data')}>
                <FolderOpen className="h-4 w-4" /> Mở thư mục dữ liệu
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-3">
              <button className="btn-primary" onClick={backupData} disabled={backingUp || resetting || restoring}>
                <Save className="h-4 w-4" /> {backingUp ? 'Đang sao lưu...' : 'Sao lưu dữ liệu'}
              </button>

              {!confirmRestore ? (
                <button
                  className="btn-ghost"
                  onClick={() => setConfirmRestore(true)}
                >
                  <FolderOpen className="h-4 w-4" /> Phục hồi từ tệp sao lưu
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                  <span className="text-base text-amber-100">Dữ liệu hiện tại sẽ được thay bằng bản sao lưu.</span>
                  <button
                    className="btn border border-amber-400/40 bg-amber-500/80 text-ink-950 hover:bg-amber-400"
                    onClick={restoreData}
                    disabled={restoring || resetting || backingUp}
                  >
                    {restoring ? 'Đang phục hồi...' : 'Chọn tệp & phục hồi'}
                  </button>
                  <button className="btn-ghost" onClick={() => setConfirmRestore(false)} disabled={restoring}>
                    Hủy
                  </button>
                </div>
              )}
            </div>

            <OutsideBackup />

            <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-white">Sao lưu tự động mỗi ngày</p>
                  <p className="truncate text-sm text-slate-300">{backupDir || 'Chạy trên máy đang giữ dữ liệu'}</p>
                </div>
                <div className="flex gap-2">
                  <button className="btn-ghost" onClick={() => loadBackups()}>
                    Tải lại
                  </button>
                  <button className="btn-ghost" onClick={() => openDirectory('backup')}>
                    <FolderOpen className="h-4 w-4" /> Mở thư mục sao lưu
                  </button>
                </div>
              </div>
              {backupError && <p role="alert" className="mt-2 text-sm text-amber-200">{backupError}</p>}
              <div className="mt-3 overflow-x-auto rounded-lg border border-white/10">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-white/10 bg-white/[0.05] text-left text-sm text-slate-200">
                      <th className="px-3 py-2 font-medium">Thời gian</th>
                      <th className="px-3 py-2 font-medium">Loại</th>
                      <th className="px-3 py-2 font-medium">Tên tệp</th>
                      <th className="px-3 py-2 text-right font-medium">Dung lượng</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backups.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-5 text-center text-slate-300">
                          Chưa có bản sao lưu nào.
                        </td>
                      </tr>
                    ) : (
                      backups.slice(0, 5).map((backup) => (
                        <tr key={backup.path} className="border-b border-white/5 last:border-0">
                          <td className="whitespace-nowrap px-3 py-2 font-semibold text-slate-100">{formatDateTime(backup.createdAt)}</td>
                          <td className="px-3 py-2 text-slate-200">{backupReason(backup.reason)}</td>
                          <td className="max-w-[320px] truncate px-3 py-2 text-slate-300" title={backup.path}>
                            {backup.name}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-300">{backupSize(backup.size)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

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
        {netCfg?.mode === 'server' && netCfg.paired && (
          <div className="mb-3 space-y-2">
            <label className="label">Mã ghép nối Máy khách</label>
            {visiblePairingKey ? (
              <div className="flex gap-2">
                <input className="input font-mono text-sm" readOnly value={visiblePairingKey} onFocus={event => event.target.select()} />
                <button className="btn-ghost" onClick={() => setVisiblePairingKey('')}>Ẩn</button>
              </div>
            ) : (
              <button className="btn-ghost" onClick={async () => {
                try {
                  const result = await window.api.network.revealPairingKey()
                  if (result.ok && result.pairingKey) setVisiblePairingKey(result.pairingKey)
                } catch (error) { toast.error('Không hiện được mã ghép nối', error instanceof Error ? error.message : '') }
              }}>Hiện mã ghép nối</button>
            )}
            <p className="text-sm text-slate-400">Mã này cho phép xem và sửa dữ liệu. Chỉ chia sẻ với máy tin cậy. Để thu hồi mã, chọn Đổi chế độ mạng rồi thiết lập lại Máy chủ; các máy khách phải nhập mã mới.</p>
          </div>
        )}
        {!confirmNetworkReset ? (
          <button className="btn-ghost" onClick={() => setConfirmNetworkReset(true)}>
            Đổi chế độ mạng
          </button>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
            <span className="text-sm text-amber-100">Chọn lại chế độ kết nối cho máy này?</span>
            <button
              className="btn border border-amber-400/40 bg-amber-500/80 text-ink-950 hover:bg-amber-400"
              onClick={async () => {
                try {
                  const result = await window.api.network.resetConfig()
                  if (result.ok) { setVisiblePairingKey(''); setConfirmNetworkReset(false) }
                } catch (error) { toast.error('Không đổi được kết nối', error instanceof Error ? error.message : '') }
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

      {!client && (
        <div className="glass-card animate-fade-up border border-rose-500/20 p-5">
          <div className="mb-3 flex items-center gap-2 text-rose-200">
            <AlertTriangle className="h-5 w-5 text-rose-400" />
            <h2 className="text-2xl text-white">Xóa toàn bộ dữ liệu</h2>
          </div>
          <p className="text-base text-slate-300">
            Xóa hết sản phẩm, tồn kho, hóa đơn, khách hàng và công ty. Ứng dụng tự sao lưu trước khi xóa.
          </p>
          {!confirmReset ? (
            <button
              className="btn-danger mt-4"
              onClick={() => setConfirmReset(true)}
            >
              <Trash2 className="h-4 w-4" /> Xóa toàn bộ dữ liệu…
            </button>
          ) : (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
              <span className="text-base text-rose-100">Bạn chắc chắn muốn xóa hết dữ liệu?</span>
              <button
                className="btn bg-rose-600 text-white hover:bg-rose-500"
                onClick={resetData}
                disabled={resetting || restoring || backingUp}
              >
                <Trash2 className="h-4 w-4" /> {resetting ? 'Đang xóa...' : 'Xác nhận xóa hết'}
              </button>
              <button className="btn-ghost" onClick={() => setConfirmReset(false)} disabled={resetting}>
                Hủy
              </button>
            </div>
          )}
        </div>
      )}

      <p className="px-1 text-sm text-slate-400">Phiên bản {version || '—'}</p>
    </div>
  )
}
