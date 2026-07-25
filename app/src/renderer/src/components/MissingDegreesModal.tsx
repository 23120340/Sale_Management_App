import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import Modal from './Modal'

interface Props {
  productId: number
  productName: string
  lensType: string | null
  onClose: () => void
}

type SingleItem = { sph: number; label: string }
type MultiItem = { sph: string; addPower: string; eye: string; label: string }

export default function MissingDegreesModal({ productId, productName, lensType, onClose }: Props): JSX.Element {
  const [loading, setLoading] = useState(true)
  const [kind, setKind] = useState<'single' | 'multi'>('single')
  const [items, setItems] = useState<(SingleItem | MultiItem)[]>([])

  useEffect(() => {
    let alive = true
    setLoading(true)
    window.api.lens.missingDegrees({ productId, lensType }).then((res) => {
      if (!alive) return
      setKind(res.kind)
      setItems(res.items as (SingleItem | MultiItem)[])
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [productId, lensType])

  return (
    <Modal open title={`Số độ đang thiếu — ${productName}`} onClose={onClose} width="max-w-lg">
      <div className="mb-3 flex items-center gap-2 text-amber-200">
        <AlertTriangle className="h-5 w-5" />
        <span className="text-sm">
          {kind === 'single'
            ? 'Các độ trong dải chuẩn (Cận 0→-2.00, Viễn 0→+2.00, bước 0.25) hiện đang hết hàng:'
            : 'Các độ (Cận × ADD × mắt) hiện đang hết hàng:'}
        </span>
      </div>
      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">Đang tải...</p>
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-sm text-emerald-300">Không có độ nào bị thiếu </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((it, i) => (
            <span key={i} className="rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-200">
              {it.label}
            </span>
          ))}
        </div>
      )}
    </Modal>
  )
}