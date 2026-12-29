import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Download, QrCode, Smartphone, VideoOff } from 'lucide-react'
import { useToast } from './Toast'

interface Props {
  draftId: string
  disabled: boolean
  twoSides: boolean
  onStarted: () => void
}

/** Camera iPhone (Safari → go2rtc). Chụp trên iPhone; máy tính chỉ xem hình và nhận ảnh để đọc tem. */
export default function LiveCamera({ draftId, disabled, twoSides, onStarted }: Props): JSX.Element {
  const toast = useToast()
  const [info, setInfo] = useState<CameraInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [showSetup, setShowSetup] = useState(false)
  const [phoneQr, setPhoneQr] = useState<{ url: string; qr: string; expiresAt: number; fingerprint: string } | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const peer = useRef<RTCPeerConnection | null>(null)
  const wasLive=useRef(false)
  const on = !!info?.running

  const closePeer = useCallback((): void => {
    peer.current?.close()
    peer.current = null
    setPlaying(false)
    if (video.current) video.current.srcObject = null
  }, [])

  // Nối WebRTC tới go2rtc. Trao đổi SDP đi qua main process; hình chỉ chạy trong máy này.
  const connect = useCallback(async (): Promise<void> => {
    if (peer.current) return
    const pc = new RTCPeerConnection({ iceServers: [] })
    peer.current = pc
    pc.addTransceiver('video', { direction: 'recvonly' })
    pc.ontrack = (e) => {
      if (video.current) video.current.srcObject = e.streams[0] ?? new MediaStream([e.track])
    }
    pc.onconnectionstatechange = () => {
      if (['failed', 'disconnected', 'closed'].includes(pc.connectionState) && peer.current === pc) closePeer()
    }
    try {
      await pc.setLocalDescription(await pc.createOffer())
      const answer = await window.api.camera.offer(pc.localDescription?.sdp ?? '')
      if (peer.current !== pc) return
      await pc.setRemoteDescription({ type: 'answer', sdp: answer })
    } catch {
      if (peer.current === pc) closePeer()
    }
  }, [closePeer])

  // Khi đang bật: hỏi trạng thái 2 giây/lần, có hình thì tự nối, mất hình thì tự ngắt.
  useEffect(() => {
    if (!on) return
    let cancelled = false
    const tick = async (): Promise<void> => {
      try {
        const next = await window.api.camera.status()
        if (cancelled) return
        setInfo(next)
        if (next.live && !peer.current) { if(!wasLive.current){setShowSetup(false);setPhoneQr(null)};void connect() }
        if (!next.live && peer.current) closePeer()
        wasLive.current=next.live
      } catch { /* thử lại ở lượt sau */ }
    }
    void tick()
    const timer = setInterval(() => void tick(), 2000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [on, connect, closePeer])

  // Rời trang Bán hàng thì tắt camera để không giữ cổng mạng.
  useEffect(() => () => {
    peer.current?.close()
    void window.api.camera.stop().catch(() => {})
  }, [])

  // Bind capture to this exact draft; checkout/restoring a draft temporarily disables it.
  useEffect(() => {
    if (on) void window.api.camera.setContext({draftId,twoSides,enabled:!disabled}).catch(error=>{
      toast.error('Camera',error instanceof Error?error.message:String(error))
    })
  }, [on, draftId, twoSides, disabled])

  async function start(): Promise<void> {
    setBusy(true)
    try {
      onStarted()
      const next = await window.api.camera.start()
      wasLive.current=next.live
      setInfo(next)
      setShowSetup(true)
      try{setPhoneQr(await window.api.camera.pairPhone())}
      catch(e){toast.error('Chưa tạo được mã QR',e instanceof Error?e.message:String(e))}
    } catch (e) {
      toast.error('Chưa bật được camera', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function pairPhone(): Promise<void> {
    setBusy(true)
    try {
      setPhoneQr(await window.api.camera.pairPhone())
    } catch (e) {
      toast.error('Chưa tạo được mã QR', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function stop(): Promise<void> {
    setPhoneQr(null)
    closePeer()
    await window.api.camera.stop().catch(() => {})
    setInfo(null)
  }

  async function exportCertificate(): Promise<void> {
    try {
      const result = await window.api.camera.exportCertificate()
      if (result.ok) toast.success('Đã lưu chứng chỉ', 'Gửi file này sang iPhone rồi cài')
    } catch (e) {
      toast.error('Chưa xuất được chứng chỉ', e instanceof Error ? e.message : String(e))
    }
  }

  if (!on) {
    return (
      <button type="button" className="btn-ghost min-h-[64px] w-full justify-start text-lg" disabled={disabled || busy} onClick={() => void start()}>
        <Smartphone aria-hidden="true" className="h-6 w-6" /> {busy ? 'Đang bật…' : 'Camera iPhone'}
      </button>
    )
  }

  return (
    <div className="space-y-3 rounded-xl border border-white/15 bg-black/20 p-3 md:col-span-2" data-live-camera>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className={`text-lg font-semibold ${info?.live && playing ? 'text-emerald-200' : 'text-amber-200'}`}>
          {info?.live ? (playing ? '● Đã nối iPhone' : 'Đang nối…') : 'Chờ iPhone…'}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" onClick={() => setShowSetup(!showSetup)} aria-expanded={showSetup}>
            <QrCode aria-hidden="true" className="h-5 w-5" /> Kết nối iPhone
          </button>
          <button type="button" className="btn-ghost" onClick={() => void stop()}>
            <VideoOff aria-hidden="true" className="h-5 w-5" /> Tắt
          </button>
        </div>
      </div>
      {info?.error && <p role="alert" className="text-base text-rose-200">{info.error}</p>}

      {showSetup && info && (
        <div className="space-y-3 rounded-lg bg-white/5 p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" className="btn-ghost min-h-[56px] text-base" disabled={busy} onClick={() => void exportCertificate()}>
              <Download aria-hidden="true" className="h-5 w-5" /> 1. Chứng chỉ <span className="font-normal text-slate-300">(lần đầu)</span>
            </button>
            <button type="button" className="btn-primary min-h-[56px] text-base" disabled={busy} onClick={() => void pairPhone()}>
              <QrCode aria-hidden="true" className="h-5 w-5" /> 2. Mã QR
            </button>
          </div>
          {phoneQr && (
            <div className="flex flex-col items-center gap-2 text-center">
              <img src={phoneQr.qr} alt="Mã QR kết nối iPhone" className="h-56 w-56 rounded bg-white" />
              <p className="text-lg">Quét bằng iPhone, bấm <b>Bắt đầu</b></p>
              <p className="break-all text-xs text-slate-400">{phoneQr.fingerprint}</p>
            </div>
          )}
        </div>
      )}

      <div className="relative overflow-hidden rounded-lg bg-black">
        <video
          ref={video}
          muted
          autoPlay
          playsInline
          onPlaying={() => setPlaying(true)}
          className="mx-auto aspect-video max-h-[240px] w-full object-contain"
          aria-label="Hình trực tiếp từ camera iPhone"
        />
        {!playing && (
          <div className="absolute inset-0 grid place-items-center text-slate-400">
            <Camera aria-hidden="true" className="h-10 w-10" />
          </div>
        )}
      </div>
      <p className="text-sm text-slate-300">Đưa mặt có giá vào khung trên điện thoại. App báo đọc xong mặt trước thì lật tem sang mặt sau; kết quả sẽ xuất hiện trong đơn.</p>
    </div>
  )
}
