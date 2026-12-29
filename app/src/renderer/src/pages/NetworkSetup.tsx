import { useEffect, useRef, useState } from 'react'
import { User, Server, Laptop } from 'lucide-react'

export default function NetworkSetup(): JSX.Element {
  const [mode, setMode] = useState<'server' | 'client' | null>(null)
  const [host, setHost] = useState('')
  const [pairingKey, setPairingKey] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const hostRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (mode === 'client') {
      const t = window.setTimeout(() => hostRef.current?.focus(), 50)
      return () => window.clearTimeout(t)
    }
    return undefined
  }, [mode])

  async function confirmServer(): Promise<void> {
    setSaving(true)
    setError('')
    try {
      await window.api.network.setConfig({ mode: 'server', port: 4321 })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không mở được Máy chủ')
    } finally {
      setSaving(false)
    }
  }

  async function confirmClient(): Promise<void> {
    if (!host.trim() || !/^[a-f\d]{64}$/i.test(pairingKey.trim())) return
    setSaving(true)
    setError('')
    try {
      await window.api.network.setConfig({ mode: 'client', serverHost: host.trim(), port: 4321, pairingKey: pairingKey.trim() })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thiết lập được Máy khách')
    } finally {
      setSaving(false)
    }
  }

  async function confirmStandalone(): Promise<void> {
    setSaving(true)
    setError('')
    try {
      await window.api.network.setConfig({ mode: 'standalone', port: 4321 })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thiết lập được chế độ Một mình')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-900 p-6">
      <div className="glass-card w-full max-w-md space-y-4 p-6">
        <h1 className="font-heading text-2xl text-white">Thiết lập kết nối mạng</h1>
        <p className="text-sm text-slate-400">Chọn vai trò của máy này trong hệ thống.</p>
        {error && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}

        {!mode && (
          <div className="grid grid-cols-2 gap-3">
            <button disabled={saving} onClick={confirmStandalone} className="glass flex flex-col items-center gap-2 rounded-xl p-5 hover:bg-white/10 disabled:opacity-60">
              <User className="h-8 w-8 text-brand-300" />
              <span className="font-medium text-white">Một mình</span>
              <span className="text-sm text-slate-400">Không dùng mạng</span>
            </button>
            <button disabled={saving} onClick={() => setMode('server')} className="glass flex flex-col items-center gap-2 rounded-xl p-5 hover:bg-white/10 disabled:opacity-60">
              <Server className="h-8 w-8 text-brand-300" />
              <span className="font-medium text-white">Máy chủ</span>
              <span className="text-sm text-slate-400">Lưu dữ liệu chính</span>
            </button>
            <button disabled={saving} onClick={() => setMode('client')} className="glass col-span-2 flex flex-col items-center gap-2 rounded-xl p-5 hover:bg-white/10 disabled:opacity-60">
              <Laptop className="h-8 w-8 text-brand-300" />
              <span className="font-medium text-white">Máy khách</span>
              <span className="text-sm text-slate-400">Kết nối tới máy chủ</span>
            </button>
          </div>
        )}

        {mode === 'server' && (
          <div className="space-y-3">
            <p className="text-sm text-slate-300">Máy này sẽ lưu toàn bộ dữ liệu và mở cổng cho máy khác kết nối vào.</p>
            <p className="text-sm text-slate-400">Sau khi thiết lập, vào Cài đặt → Kết nối mạng để lấy mã ghép nối dành cho các máy khách được phép dùng dữ liệu.</p>
            <button className="btn-primary w-full" disabled={saving} onClick={confirmServer}>
              {saving ? 'Đang thiết lập...' : 'Xác nhận làm Máy chủ'}
            </button>
            <button className="btn-ghost w-full" disabled={saving} onClick={() => setMode(null)}>
              Quay lại
            </button>
          </div>
        )}

        {mode === 'client' && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); confirmClient() }}>
            <label className="text-sm text-slate-300">Địa chỉ IP của Máy chủ</label>
            <input ref={hostRef} className="input" placeholder="VD: 192.168.1.10" value={host} onChange={(e) => setHost(e.target.value)} />
            <label className="text-sm text-slate-300">Mã ghép nối từ Máy chủ</label>
            <input className="input font-mono" autoComplete="off" spellCheck={false} placeholder="Dán mã 64 ký tự từ Cài đặt Máy chủ" value={pairingKey} onChange={(e) => setPairingKey(e.target.value)} />
            <p className="text-sm text-slate-400">Chỉ chia sẻ mã với máy được phép xem và sửa dữ liệu. Yêu cầu đồng hồ hai máy lệch dưới 2 phút.</p>
            <button className="btn-primary w-full" disabled={saving || !host.trim() || !/^[a-f\d]{64}$/i.test(pairingKey.trim())} type="submit">
              {saving ? 'Đang kết nối...' : 'Xác nhận làm Máy khách'}
            </button>
            <button className="btn-ghost w-full" disabled={saving} type="button" onClick={() => setMode(null)}>
              Quay lại
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
