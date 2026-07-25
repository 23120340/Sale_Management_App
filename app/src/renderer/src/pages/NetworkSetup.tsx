import { useState } from 'react'
import { User, Server, Laptop } from 'lucide-react'

export default function NetworkSetup(): JSX.Element {
  const [mode, setMode] = useState<'server' | 'client' | null>(null)
  const [host, setHost] = useState('')
  const [saving, setSaving] = useState(false)

  async function confirmServer(): Promise<void> {
    setSaving(true)
    await window.api.network.setConfig({ mode: 'server', port: 4321 })
    // App sẽ tự relaunch, không cần làm gì thêm
  }

  async function confirmClient(): Promise<void> {
    if (!host.trim()) return
    setSaving(true)
    await window.api.network.setConfig({ mode: 'client', serverHost: host.trim(), port: 4321 })
  }

  async function confirmStandalone(): Promise<void> {
    setSaving(true)
    window.api.network.setConfig({ mode: 'standalone', port: 4321 })
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-900 p-6">
      <div className="glass-card w-full max-w-md space-y-4 p-6">
        <h1 className="font-heading text-2xl text-white">Thiết lập kết nối mạng</h1>
        <p className="text-sm text-slate-400">Chọn vai trò của máy này trong hệ thống.</p>

        {!mode && (
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => confirmStandalone()} className="glass flex flex-col items-center gap-2 rounded-xl p-5 hover:bg-white/10">
                <User className="h-8 w-8 text-brand-300" />
                <span className="font-medium text-white">Một mình</span>
                <span className="text-xs text-slate-400">Không dùng mạng</span>
            </button>
            <button onClick={() => setMode('server')} className="glass flex flex-col items-center gap-2 rounded-xl p-5 hover:bg-white/10">
              <Server className="h-8 w-8 text-brand-300" />
              <span className="font-medium text-white">Máy chủ</span>
              <span className="text-xs text-slate-400">Lưu dữ liệu chính</span>
            </button>
            <button onClick={() => setMode('client')} className="glass flex flex-col items-center gap-2 rounded-xl p-5 hover:bg-white/10">
              <Laptop className="h-8 w-8 text-brand-300" />
              <span className="font-medium text-white">Máy khách</span>
              <span className="text-xs text-slate-400">Kết nối tới máy chủ</span>
            </button>
          </div>
        )}

        {mode === 'server' && (
          <div className="space-y-3">
            <p className="text-sm text-slate-300">Máy này sẽ lưu toàn bộ dữ liệu và mở cổng cho máy khác kết nối vào.</p>
            <button className="btn-primary w-full" disabled={saving} onClick={confirmServer}>
              {saving ? 'Đang thiết lập...' : 'Xác nhận làm Máy chủ'}
            </button>
            <button className="btn-ghost w-full" onClick={() => setMode(null)}>Quay lại</button>
          </div>
        )}

        {mode === 'client' && (
          <div className="space-y-3">
            <label className="text-sm text-slate-300">Địa chỉ IP của Máy chủ (xem ở màn Cài đặt trên máy chủ)</label>
            <input className="input" placeholder="VD: 192.168.1.10" value={host} onChange={(e) => setHost(e.target.value)} />
            <button className="btn-primary w-full" disabled={saving || !host.trim()} onClick={confirmClient}>
              {saving ? 'Đang kết nối...' : 'Xác nhận làm Máy khách'}
            </button>
            <button className="btn-ghost w-full" onClick={() => setMode(null)}>Quay lại</button>
          </div>
        )}
      </div>
    </div>
  )
}