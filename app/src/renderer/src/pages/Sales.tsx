import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Trash2, CreditCard, UserPlus, Search, Glasses, Eye, Printer, ShoppingCart, ShoppingBag, Wallet, Layers, Minus, Plus } from 'lucide-react'
import VariantPicker, { type PickedDegree } from '../components/VariantPicker'
import MoneyInput from '../components/MoneyInput'
import Modal from '../components/Modal'
import CardTitle from '../components/CardTitle'
import Receipt from '../components/Receipt'
import { PAYMENTS } from '../lib/payments'
import BulkTrongModal, { type BulkLineSpec } from '../components/BulkTrongModal'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/ConfirmDialog'
import { formatVND, formatNumber, formatDate, localISO } from '../lib/format'
import { useFormDraft } from '../lib/useFormDraft'
import { useDefaultToday } from '../lib/useToday'
import DraftBanner from '../components/DraftBanner'
import PhoneInput from '../components/PhoneInput'
import FitNumber from '../components/FitNumber'
import { focusInvalidField } from '../lib/fieldValidation'
import RxEditor, { rxError } from '../components/RxEditor'
import ScanInbox from '../components/ScanInbox'
import type { ScanCartItem } from '../components/ScanReviewCard'
import type { ScanCandidate } from '../../../shared/scan'
import { quantitiesByScan, resizeScanQuantities } from '../../../shared/scanQuantity'
import { powerText } from '../../../shared/lensPower'

type LineType = 'Gọng' | 'Tròng' | 'Kính mát' | 'Khác'

interface LensDeg {
  sph: string
  cyl: string
  add_power: string
  eye: string
  quantity: number
}
interface CartLine {
  productId: number
  selectedAt: number
  lineId: string
  variantId: number
  name: string
  sku: string | null
  lineType: LineType
  quantity: number
  unitPrice: number
  unitPriceText?:string
  scanIds?:string[]
  scanQuantities?:Record<string,number>
  stock: number
  isTrong?: boolean
  lens?: LensDeg[]
  // đơn tròng
  sph?: string
  cyl?: string
  // đa tròng / hai tròng (mỗi mắt là 1 miếng riêng; đơn giá là giá theo CẶP)
  isMulti?: boolean
  sphL?: string
  addL?: string
  sellL?: boolean
  sphR?: string
  addR?: string
  sellR?: boolean
}

/** Các ô tồn mà dòng này sẽ trừ: gọng trừ theo mặt hàng, tròng trừ theo đúng độ (và mắt). */
function stockNeeds(l: CartLine): { key: string; stock: number }[] {
  if (!l.isTrong) return [{ key: `v${l.variantId}`, stock: l.stock }]
  const lens = l.lens ?? []
  if (!l.isMulti) {
    return [{ key: `p${l.productId}|${l.sph}|${l.cyl}`, stock: lens.find((d) => d.sph === l.sph && d.cyl === l.cyl)?.quantity ?? 0 }]
  }
  const eye = (e: 'L' | 'R', sph?: string, add?: string): { key: string; stock: number } => ({
    key: `p${l.productId}|${e}|${sph}|${add}`,
    stock: lens.find((d) => d.eye === e && d.sph === sph && d.add_power === add)?.quantity ?? 0
  })
  return [...(l.sellL ? [eye('L', l.sphL, l.addL)] : []), ...(l.sellR ? [eye('R', l.sphR, l.addR)] : [])]
}

/** Còn bán được bao nhiêu cho dòng này, sau khi trừ các dòng khác trong giỏ lấy cùng ô tồn. */
function leftFor(line: CartLine, cart: CartLine[]): number {
  const others = cart.filter((l) => l.lineId !== line.lineId)
  return Math.max(0, Math.min(...stockNeeds(line).map((need) =>
    need.stock - others.filter((l) => stockNeeds(l).some((n) => n.key === need.key)).reduce((sum, l) => sum + l.quantity, 0)
  )))
}

/** Dòng tròng chưa chọn đủ độ hoặc chưa chọn mắt. */
function degreeProblem(l: CartLine): string {
  if (!l.isTrong) return ''
  if (!l.lens?.length) return 'Chưa có tồn theo số độ'
  if (!l.isMulti) return l.sph == null || l.cyl == null ? 'Chọn số độ' : ''
  if (!l.sellL && !l.sellR) return 'Chọn ít nhất một mắt'
  return (l.sellL && (l.sphL == null || l.addL == null)) || (l.sellR && (l.sphR == null || l.addR == null)) ? 'Chọn số độ' : ''
}

/** Lý do dòng này chưa thanh toán được; rỗng nghĩa là ổn. */
function lineProblem(l: CartLine, cart: CartLine[]): string {
  const degree = degreeProblem(l)
  if (degree) return degree
  const left = leftFor(l, cart)
  if (l.quantity <= left) return ''
  return left > 0 ? `Chỉ còn ${formatNumber(left)}` : 'Hết hàng'
}

function lineTotal(l: CartLine): number {
  if (l.isMulti) {
    const eyes = (l.sellL ? 1 : 0) + (l.sellR ? 1 : 0)
    return l.quantity * eyes * (l.unitPrice / 2)
  }
  return l.quantity * l.unitPrice
}

/** Khóa nhận diện "cùng độ" để gộp dòng đúng, tránh gộp nhầm giữa các độ khác nhau của cùng 1 sản phẩm. */
function lineDegreeKey(l: Pick<CartLine, 'isMulti' | 'sph' | 'cyl' | 'sphL' | 'addL' | 'sellL' | 'sphR' | 'addR' | 'sellR'>): string {
  if (l.isMulti) return `M|${l.sellL === false ? '-' : `${l.sphL ?? ''}|${l.addL ?? ''}`}|${l.sellR === false ? '-' : `${l.sphR ?? ''}|${l.addR ?? ''}`}`
  return `S|${l.sph ?? ''}|${l.cyl ?? ''}`
}

const RX_EMPTY = {
  sphOd: '', cylOd: '', axisOd: '', addOd: '',
  sphOs: '', cylOs: '', axisOs: '', addOs: '',
  pd: '', lensType: '', note: ''
}

function toRxForm(row: any): typeof RX_EMPTY {
  if (!row) return { ...RX_EMPTY }
  return {
    sphOd: row.sph_od ?? '', cylOd: row.cyl_od ?? '', axisOd: row.axis_od ?? '', addOd: row.add_od ?? '',
    sphOs: row.sph_os ?? '', cylOs: row.cyl_os ?? '', axisOs: row.axis_os ?? '', addOs: row.add_os ?? '',
    pd: row.pd ?? '', lensType: row.lens_type ?? '', note: row.note ?? ''
  }
}

/** Theo NHÓM danh mục, đúng cách lúc lưu hóa đơn kiểm tra; tên danh mục có thể không chứa chữ "tròng". */
function lineTypeOf(group: string | null): LineType {
  return group === 'Tròng' || group === 'Gọng' || group === 'Kính mát' ? group : 'Khác'
}

const samePower = (a?: string, b?: string): boolean => a != null && b != null && parseFloat(a) === parseFloat(b)

/** Trục loạn đi kèm một độ cầu: chỉ tự điền khi có đúng một lựa chọn, hoặc khi có loại không loạn. */
function defaultCyl(lens: LensDeg[], sph?: string): string | undefined {
  const options = lens.filter((d) => d.sph === sph)
  return options.length === 1 ? options[0].cyl : options.find((d) => parseFloat(d.cyl) === 0)?.cyl
}

function TrongDegPicker({ line, onPatch }: { line: CartLine; onPatch: (p: Partial<CartLine>) => void }): JSX.Element | null {
  const lens = line.lens || []
  if (!lens.length) return null

  if (line.isMulti) {
    const renderEye = (eye: 'L' | 'R'): JSX.Element => {
      const name = eye === 'L' ? 'Mắt trái' : 'Mắt phải'
      const curSph = eye === 'L' ? line.sphL : line.sphR
      const curAdd = eye === 'L' ? line.addL : line.addR
      const sell = eye === 'L' ? line.sellL : line.sellR
      const degs = lens.filter((d) => d.eye === eye)
      const sphOpts = [...new Set(degs.map((d) => d.sph))].sort((a, b) => parseFloat(a) - parseFloat(b))
      const addOpts = degs.filter((d) => d.sph === curSph).map((d) => d.add_power).sort((a, b) => parseFloat(a) - parseFloat(b))
      const left = degs.find((d) => d.sph === curSph && d.add_power === curAdd)?.quantity
      const setSph = (ns: string): void => {
        const adds = degs.filter((d) => d.sph === ns)
        const add = adds.length === 1 ? adds[0].add_power : undefined
        onPatch(eye === 'L' ? { sphL: ns, addL: add } : { sphR: ns, addR: add })
      }
      const setAdd = (na: string): void => onPatch(eye === 'L' ? { addL: na } : { addR: na })
      const setSell = (b: boolean): void => onPatch(eye === 'L' ? { sellL: b } : { sellR: b })
      return (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-h-[44px] w-32 cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="h-6 w-6 accent-brand-500" checked={!!sell} aria-invalid={!line.sellL && !line.sellR} onChange={(e) => setSell(e.target.checked)} />
            <span className={eye === 'L' ? 'text-sky-300' : 'text-emerald-300'}>{name}</span>
          </label>
          <select className="input w-40 text-sm" aria-label={`Độ trên ${name}`} value={curSph ?? ''} disabled={!sell} aria-invalid={!!sell && curSph == null} onChange={(e) => setSph(e.target.value)}>
            {curSph == null && <option value="">Độ trên…</option>}
            {sphOpts.map((s) => (
              <option key={s} value={s}>
                Độ trên {powerText(s)}
              </option>
            ))}
          </select>
          <select className="input w-40 text-sm" aria-label={`Độ dưới ${name}`} value={curAdd ?? ''} disabled={!sell || curSph == null} aria-invalid={!!sell && curSph != null && curAdd == null} onChange={(e) => setAdd(e.target.value)}>
            {curAdd == null && <option value="">Độ dưới…</option>}
            {addOpts.map((a) => (
              <option key={a} value={a}>
                Độ dưới {powerText(a)}
              </option>
            ))}
          </select>
          {left != null && <span className="text-sm text-slate-300">Còn {formatNumber(left)}</span>}
        </div>
      )
    }
    return (
      <div className="mt-2 space-y-2 border-t border-white/10 pt-2">
        {renderEye('L')}
        {renderEye('R')}
        <p className="text-sm text-slate-300">Giá tính theo cặp, mỗi mắt nửa giá.</p>
      </div>
    )
  }

  const sphOpts = [...new Set(lens.map((x) => x.sph))].sort((a, b) => parseFloat(a) - parseFloat(b))
  const cylOpts = lens.filter((x) => x.sph === line.sph).sort((a, b) => parseFloat(a.cyl) - parseFloat(b.cyl))
  const left = lens.find((x) => x.sph === line.sph && x.cyl === line.cyl)?.quantity
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-white/10 pt-2">
      <select
        className="input w-44"
        aria-label={`Số độ ${line.name}`}
        value={line.sph ?? ''}
        aria-invalid={line.sph == null}
        onChange={(e) => onPatch({ sph: e.target.value, cyl: defaultCyl(lens, e.target.value) })}
      >
        {line.sph == null && <option value="">Chọn số độ…</option>}
        {sphOpts.map((s) => (
          <option key={s} value={s}>
            {parseFloat(s) > 0 ? 'Viễn' : 'Cận'} {powerText(s)}
          </option>
        ))}
      </select>
      <select className="input w-44" aria-label={`Độ loạn ${line.name}`} value={line.cyl ?? ''} disabled={line.sph == null} aria-invalid={line.sph != null && line.cyl == null} onChange={(e) => onPatch({ cyl: e.target.value })}>
        {line.cyl == null && <option value="">Độ loạn…</option>}
        {cylOpts.map((x) => (
          <option key={x.cyl} value={x.cyl}>
            {parseFloat(x.cyl) !== 0 ? `Loạn ${powerText(x.cyl)}` : 'Không loạn'}
          </option>
        ))}
      </select>
      {left != null && <span className="text-sm text-slate-300">Còn {formatNumber(left)}</span>}
    </div>
  )
}

export default function Sales(): JSX.Element {
  const toast = useToast()
  const ask = useConfirm()
  const [cart, setCart] = useState<CartLine[]>([])
  const cartSequence=useRef(0)
  const entryForm=useRef<HTMLDivElement>(null)
  const [requestKey,setRequestKey]=useState(()=>crypto.randomUUID()),[saleDate,setSaleDate]=useState(()=>localISO())
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, string>>({})
  const [discount, setDiscount] = useState(0)
  const [payment, setPayment] = useState(PAYMENTS[0])
  /** null = trả đủ; có số = khách cọc trước chừng đó. */
  const [deposit, setDeposit] = useState<number | null>(null)
  const [pickKind, setPickKind] = useState<'gong' | 'trong'>('gong')
  const [delivered, setDelivered] = useState(true)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [scanStarted,setScanStarted]=useState(false)
  const saleContext=useRef({requestKey,saving});saleContext.current={requestKey,saving}

  const [custName, setCustName] = useState('')
  const [custPhone, setCustPhone] = useState('')
  const [custId, setCustId] = useState<number | null>(null)
  const [custResults, setCustResults] = useState<CustomerRow[]>([])
  const [custOpen, setCustOpen] = useState(false)
  const custBox = useRef<HTMLDivElement>(null)
  const productBox = useRef<HTMLDivElement>(null)
  const cartBox = useRef<HTMLDivElement>(null)
  const paymentBox = useRef<HTMLDivElement>(null)

  function focusCart(): void {
    const input = cartBox.current?.querySelector('input') ?? productBox.current?.querySelector('input')
    input?.focus()
  }

  const [showRx, setShowRx] = useState(false)
  const [rx, setRx] = useState({ ...RX_EMPTY })
  // Độ do người bán gõ (khác với độ cũ app tự nạp từ hồ sơ khách).
  const [rxTyped, setRxTyped] = useState(false)

  const [receipt, setReceipt] = useState<{ invoice: any; items: any[]; prescription: any } | null>(null)
  const rxRequest=useRef(0),rxEdited=useRef(0)
  const draftValue={cart,discount,payment,deposit,pickKind,delivered,note,custName,custPhone,custId,showRx,rx,rxTyped,quantityDrafts,requestKey,saleDate,scanStarted}
  const rxFilled=Object.values(rx).some(value=>value.trim())
  // Đã gõ độ thì luôn lưu, kể cả khi gập phần này lại. Độ cũ tự nạp mà bị ẩn đi thì không ghi thành lần đo mới.
  const rxKept=rxFilled&&(showRx||rxTyped)
  const dirty=scanStarted||cart.length>0||!!custName||!!custPhone||!!note||rxFilled
  const today=useDefaultToday(!dirty,setSaleDate)
  const draft=useFormDraft('sale',draftValue,dirty,async value=>{
    if(!value || !Array.isArray(value.cart) || value.cart.length>500 || typeof value.custName!=='string' || typeof value.custPhone!=='string' || !value.rx || Object.values(value.rx).some(x=>typeof x!=='string') || typeof value.requestKey!=='string' || !/^[a-f0-9-]{36}$/i.test(value.requestKey) || typeof value.saleDate!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.saleDate))throw Error('Invalid draft')
    if(value.cart.some(line=>!Number.isSafeInteger(line.variantId) || !Number.isSafeInteger(line.productId) || !Number.isSafeInteger(line.quantity) || line.quantity<1))throw Error('Invalid line')
    const refreshed=await reloadStock(value.cart)
    rxRequest.current++;cartSequence.current=Math.max(0,...refreshed.map(x=>x.selectedAt||0))
    setCart(refreshed);setDiscount(value.discount);setPayment(value.payment);setDeposit(typeof value.deposit==='number'?value.deposit:null);setPickKind(value.pickKind);setDelivered(value.delivered);setNote(value.note)
    setCustId(value.custId);setCustName(value.custName);setCustPhone(value.custPhone);setRx(value.rx);setRxTyped(value.rxTyped??true);setShowRx(value.showRx);setQuantityDrafts(value.quantityDrafts||{})
    setRequestKey(value.requestKey);setSaleDate(value.saleDate)
    setScanStarted(!!value.scanStarted)
    toast.notify('Đã khôi phục bản nháp và tải lại tồn. Kiểm tra trước khi thanh toán.',{type:'info'})
  })

  /** Đọc lại tên, tồn và bảng độ hiện tại của các dòng trong giỏ. */
  async function reloadStock(lines:CartLine[]):Promise<CartLine[]> {
    return Promise.all(lines.map(async line=>{
      const [choices,lens]=await Promise.all([
        window.api.variants.pickList({variantId:line.variantId}),
        line.isTrong ? window.api.lens.byProduct(line.productId) : Promise.resolve(undefined)
      ])
      const current=choices.find(x=>x.variantId===line.variantId)
      return {...line,name:current?.name??line.name,sku:current?.sku??line.sku,stock:current?.stock??0,lens,
        lineType:current?lineTypeOf(current.categoryGroup):line.lineType}
    }))
  }

  /** Chỉ cập nhật số tồn vào giỏ đang hiện, không đụng những gì vừa được sửa thêm trong lúc chờ. */
  function applyStock(fresh:CartLine[]):void {
    const byId=new Map(fresh.map(line=>[line.lineId,line]))
    setCart(previous=>previous.map(line=>{const next=byId.get(line.lineId);return next?{...line,stock:next.stock,lens:next.lens,lineType:next.lineType}:line}))
  }

  // Có số điện thoại thì chọn người theo số ở khung bên dưới; danh sách theo tên chỉ mở khi chưa gõ số.
  const phoneTyped=custPhone.replace(/\D/g,'').length>=4
  const nameListOpen=custOpen && !phoneTyped && custResults.length>0
  useEffect(() => {
    let cancelled=false
    const t=setTimeout(async()=>{
      const keyword=phoneTyped ? custPhone.replace(/\D/g,'').slice(-9) : custName.trim()
      try{const matches=custId===null && keyword ? await window.api.customers.list(keyword) : [];if(!cancelled)setCustResults(matches)}
      catch{if(!cancelled)setCustResults([])}
    },200)
    return()=>{cancelled=true;clearTimeout(t)}
  },[custName,custPhone,custId])

  useEffect(() => {
    const onDoc = (e: MouseEvent): void => {
      if (custBox.current && !custBox.current.contains(e.target as Node)) setCustOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  async function selectCustomer(customer:CustomerRow):Promise<void> {
    if(custId!==customer.id && Object.values(rx).some(Boolean) && !await ask({title:'Đổi khách',text:`Số độ đang nhập sẽ được thay bằng hồ sơ của ${customer.name}.`,action:'Đổi khách',keep:'Giữ nguyên'}))return
    const request=++rxRequest.current,edited=rxEdited.current
    setRx({...RX_EMPTY});setShowRx(false)
    setCustId(customer.id);setCustName(customer.name);setCustPhone(customer.phone??'');setCustOpen(false)
    try {
      const latest=await window.api.prescriptions.latest(customer.id)
      if(request===rxRequest.current && edited===rxEdited.current && latest){setRx(toRxForm(latest));setRxTyped(false);setShowRx(true);toast.notify(`Đã lấy độ gần nhất (${formatDate(latest.date)})`,{type:'info'})}
    }catch{if(request===rxRequest.current)toast.error('Chưa tải được độ gần nhất','Bạn có thể nhập thủ công, hồ sơ khách vẫn giữ nguyên')}
  }

  async function addToCart(v: VariantPick, wanted?: PickedDegree): Promise<void> {
    const selectedAt=++cartSequence.current
    let lens: LensDeg[] | undefined
    let sph: string | undefined
    let cyl: string | undefined
    const isTrong = v.categoryGroup === 'Tròng'
    const isMulti = isTrong && v.lensType === 'multi'
    let sphL: string | undefined
    let addL: string | undefined
    let sphR: string | undefined
    let addR: string | undefined
    if (isTrong) {
      try { lens = await window.api.lens.byProduct(v.productId) }
      catch (error) { toast.error('Chưa thêm được vào giỏ', String(error)); return }
      // Không tự chọn hộ độ đầu danh sách: bán nhầm độ là sai cả tồn lẫn kính của khách.
      // Chỉ điền sẵn khi chỉ có một lựa chọn, hoặc đúng độ vừa lọc trong ô tìm.
      if (isMulti || lens.some((d) => d.add_power)) {
        const known = (eye: 'L' | 'R'): { sph?: string; add?: string } => {
          const options = lens!.filter((d) => d.eye === eye && (!wanted?.sph || samePower(d.sph, wanted.sph)))
          if (options.length === 1) return { sph: options[0].sph, add: options[0].add_power }
          return wanted?.sph ? { sph: options[0]?.sph } : {}
        }
        const left = known('L'), right = known('R')
        sphL = left.sph; addL = left.add; sphR = right.sph; addR = right.add
      } else {
        const options = lens.filter((d) => (!wanted?.sph || samePower(d.sph, wanted.sph)) && (!wanted?.cyl || samePower(d.cyl, wanted.cyl)))
        const chosen = options.length === 1 ? options[0] : wanted?.sph ? options.find((d) => parseFloat(d.cyl) === 0) : undefined
        sph = chosen?.sph ?? (wanted?.sph ? options[0]?.sph : undefined)
        cyl = chosen?.cyl
      }
    }
    const resolvedIsMulti = isMulti || (lens?.some((d) => d.add_power) ?? false)
    setCart((prev) => {
      const key = lineDegreeKey({ isMulti: resolvedIsMulti, sph, cyl, sphL, addL, sphR, addR })
      const f = prev.find((l) => l.variantId === v.variantId && lineDegreeKey(l) === key && !l.scanIds?.length)
      if (f) return prev.map((l) => (l.lineId === f.lineId ? { ...l, quantity: l.quantity + 1,selectedAt } : l)).sort((a,b)=>b.selectedAt-a.selectedAt)
      return [
        {
          productId:v.productId,selectedAt,
          lineId: crypto.randomUUID(),
          variantId: v.variantId,
          name: v.name,
          sku: v.sku,
          lineType: lineTypeOf(v.categoryGroup),
          quantity: 1,
          unitPrice: v.salePrice || 0,
          stock: v.stock,
          isTrong,
          lens,
          sph,
          cyl,
          isMulti: resolvedIsMulti,
          sphL,
          addL,
          sellL: true,
          sphR,
          addR,
          sellR: true
        },...prev
      ].sort((a,b)=>b.selectedAt-a.selectedAt)
    })
  }

  function addScanToCart(value:ScanCandidate,id:string,forDraft:string):boolean {
    if(forDraft!==saleContext.current.requestKey||saleContext.current.saving){toast.error('Đơn đã thay đổi','Ảnh thuộc đơn trước, không tự thêm vào đơn mới');return false}
    const old=cart.find(l=>l.scanIds?.includes(id))
    const count=old?quantitiesByScan(old)[id]:1
    const used=cart.filter(l=>l.variantId===value.variantId).reduce((sum,l)=>sum+l.quantity,0)-(old?.variantId===value.variantId?count:0)
    if(used+count>value.stock){toast.error('Không đủ tồn', `Chỉ còn đủ ${Math.max(0,value.stock-used)} sản phẩm cho tem này`);return false}
    setScanStarted(true)
    const selectedAt=++cartSequence.current
    setCart(previous=>{
      const existing=previous.find(l=>l.scanIds?.includes(id))
      if(existing?.variantId===value.variantId)return previous.map(l=>l===existing?{...l,name:value.name,sku:value.sku,lineType:(value.categoryGroup==='Gọng'?'Gọng':value.categoryGroup==='Kính mát'?'Kính mát':'Khác') as LineType,unitPrice:value.salePrice,unitPriceText:undefined,stock:value.stock,selectedAt}:l).sort((a,b)=>b.selectedAt-a.selectedAt)
      const moving=existing?quantitiesByScan(existing)[id]:1
      const next=previous.flatMap(l=>{
        if(!l.scanIds?.includes(id))return [l]
        const counts=quantitiesByScan(l);delete counts[id]
        return l.quantity>moving?[{...l,quantity:l.quantity-moving,scanIds:l.scanIds.filter(v=>v!==id),scanQuantities:counts}]:[]
      })
      const same=next.find(l=>l.variantId===value.variantId&&!!l.scanIds?.length&&l.unitPrice===value.salePrice)
      if(same)return next.map(l=>l===same?{...l,quantity:l.quantity+moving,stock:value.stock,scanIds:[...l.scanIds!,id],scanQuantities:{...quantitiesByScan(l),[id]:moving},selectedAt}:l).sort((a,b)=>b.selectedAt-a.selectedAt)
      return [{lineId:crypto.randomUUID(),productId:value.productId,variantId:value.variantId,name:value.name,sku:value.sku,
        lineType:value.categoryGroup==='Gọng'?'Gọng' as const:value.categoryGroup==='Kính mát'?'Kính mát' as const:'Khác' as const,
        quantity:moving,unitPrice:value.salePrice,stock:value.stock,selectedAt,scanIds:[id],scanQuantities:{[id]:moving}},...next]
    })
    return true
  }

  const scanCartItems:Record<string,ScanCartItem>={}
  for(const line of cart)for(const [id,quantity] of Object.entries(quantitiesByScan(line))){
    scanCartItems[id]={quantity,otherQuantity:cart.filter(l=>l.variantId===line.variantId).reduce((sum,l)=>sum+l.quantity,0)-quantity,
      variantId:line.variantId,name:line.name,sku:line.sku,unitPrice:line.unitPrice,stock:line.stock}
  }
  function setScanQuantity(id:string,quantity:number,stock:number):void {
    if(saving||!Number.isSafeInteger(quantity)||quantity<1)return
    const line=cart.find(l=>l.scanIds?.includes(id));if(!line)return
    const other=scanCartItems[id].otherQuantity
    if(quantity+other>stock){toast.error('Không đủ tồn', `Chỉ còn đủ ${Math.max(0,stock-other)} sản phẩm cho tem này`);return}
    setCart(previous=>previous.map(l=>{
      if(!l.scanIds?.includes(id))return l
      const counts=quantitiesByScan(l),delta=quantity-counts[id]
      return {...l,quantity:l.quantity+delta,stock,scanQuantities:{...counts,[id]:quantity}}
    }))
    setQuantityDrafts(previous=>{const next={...previous};delete next[line.lineId];return next})
  }

  /** Gộp nhiều dòng (từ modal bán số lượng lớn) vào giỏ — cộng dồn nếu trùng đúng cùng độ, thêm dòng mới nếu là độ khác. */
  function addBulkLines(product: VariantPick, lens: LensDeg[], specs: BulkLineSpec[]): void {
    setCart((prev) => {
      const next = [...prev]
      for (const spec of specs) {
        const key = lineDegreeKey(spec)
        const idx = next.findIndex((l) => l.variantId === product.variantId && lineDegreeKey(l) === key)
        if (idx >= 0) {
          next[idx] = { ...next[idx], quantity: next[idx].quantity + spec.quantity,selectedAt:++cartSequence.current }
        } else {
          next.push({
            productId:product.productId,selectedAt:++cartSequence.current,
            lineId: crypto.randomUUID(),
            variantId: product.variantId,
            name: product.name,
            sku: product.sku,
            lineType: 'Tròng',
            quantity: spec.quantity,
            unitPrice: product.salePrice || 0,
            stock: product.stock,
            isTrong: true,
            lens,
            sph: spec.sph,
            cyl: spec.cyl,
            isMulti: spec.isMulti,
            sphL: spec.sphL,
            addL: spec.addL,
            sellL: spec.sellL,
            sphR: spec.sphR,
            addR: spec.addR,
            sellR: spec.sellR
          })
        }
      }
      return next.sort((a,b)=>b.selectedAt-a.selectedAt)
    })
    setBulkOpen(false)
    toast.success('Đã thêm vào giỏ', `${product.name} · ${specs.reduce((s, x) => s + x.quantity, 0)} sản phẩm theo nhiều độ`)
  }

  function patch(lineId: string, p: Partial<CartLine>): void {
    setCart((prev) => prev.map((l) => (l.lineId === lineId ? { ...l, ...p } : l)))
  }

  function removeCartLine(lineId: string): void {
    setCart((prev) => prev.filter((x) => x.lineId !== lineId))
    setQuantityDrafts((prev) => {
      if (!(lineId in prev)) return prev
      const next = { ...prev }
      delete next[lineId]
      return next
    })
  }

  function setLineQuantity(line: CartLine, quantity: number): void {
    const parsed = Math.floor(Number(quantity))
    const q = Math.max(line.scanIds?.length??1,Number.isFinite(parsed) && parsed > 0 ? parsed : 1)
    if(line.scanIds?.length){
      const avail=leftFor(line,cart)
      if(q>avail){toast.error('Không đủ tồn', `Dòng hàng này chỉ còn đủ ${avail} sản phẩm`);return}
    }
    patch(line.lineId, { quantity: q, ...(line.scanIds?.length?{scanQuantities:resizeScanQuantities(line,q)}:{}) })
  }

  function stepQuantity(line: CartLine, delta: number): void {
    setQuantityDrafts((prev) => { const next = { ...prev }; delete next[line.lineId]; return next })
    setLineQuantity(line, line.quantity + delta)
  }

  function commitQuantity(line: CartLine, raw?: string): void {
    const text = raw ?? quantityDrafts[line.lineId] ?? String(line.quantity)
    const parsed = Math.floor(Number(text))
    setLineQuantity(line, Number.isFinite(parsed) && parsed > 0 ? parsed : 1)
    setQuantityDrafts((prev) => {
      if (!(line.lineId in prev)) return prev
      const next = { ...prev }
      delete next[line.lineId]
      return next
    })
  }

  const subtotal = cart.reduce((s, l) => s + lineTotal(l), 0)
  const finalTotal = Math.max(0, subtotal - discount)

  function resetAll(): void {
    draft.clear()
    setRequestKey(crypto.randomUUID());setSaleDate(localISO())
    setScanStarted(false)
    rxRequest.current++
    setCart([])
    setQuantityDrafts({})
    setDiscount(0)
    setNote('')
    setCustName('')
    setCustPhone('')
    setCustId(null)
    setRx({ ...RX_EMPTY })
    setRxTyped(false)
    setShowRx(false)
    setDelivered(true)
    // Cách trả tiền của khách trước không được âm thầm áp cho khách sau.
    setPayment(PAYMENTS[0])
    setDeposit(null)
  }

  async function discard(): Promise<void> {
    if (await ask({ title: 'Bỏ đơn đang nhập', text: 'Bỏ hết nội dung đang nhập? Hóa đơn đã lưu vẫn còn nguyên.', action: 'Bỏ đơn', keep: 'Giữ lại', danger: true })) resetAll()
  }

  async function checkout(): Promise<void> {
    if (cart.length === 0 || saving) return
    let lines = cart
    if (lines.some((l) => !degreeProblem(l) && lineProblem(l, lines))) {
      // Máy khác có thể vừa nhập thêm hàng: đọc lại tồn trước khi báo thiếu.
      setSaving(true)
      try { const fresh = await reloadStock(cart); lines = fresh; flushSync(() => applyStock(fresh)) }
      catch { /* Chưa đọc lại được thì xét theo số tồn đang hiện. */ }
      finally { setSaving(false) }
    }
    const blocked = lines.find((l) => lineProblem(l, lines))
    if (blocked) {
      focusInvalidField(entryForm.current)
      toast.error(lineProblem(blocked, lines), blocked.name)
      return
    }
    if(rxKept && rxError(rx)){setShowRx(true);toast.error('Kiểm tra lại số độ kính',rxError(rx));return}
    if(focusInvalidField(entryForm.current)){toast.error('Kiểm tra ô đang báo lỗi trước khi thanh toán');return}
    if (!custId && !custName.trim() && (custPhone.trim() || rxKept)) {
      custBox.current?.querySelector('input')?.focus()
      toast.error('Nhập tên khách', 'Cần có tên để lưu số điện thoại và độ kính')
      return
    }
    if (deposit !== null && !custId && !custName.trim()) {
      custBox.current?.querySelector('input')?.focus()
      toast.error('Nhập tên khách', 'Cần có tên để thu phần còn thiếu')
      return
    }
    setSaving(true)
    try {
      const res = await window.api.sales.create({
        requestKey,
        customerId: custId,
        customerName: custName,
        customerPhone: custPhone,
        date: saleDate,
        discount,
        paid: deposit ?? finalTotal,
        paymentMethod: payment,
        delivered,
        note,
        prescription: rxKept ? rx : null,
        items: lines.flatMap((l) => {
          if (l.isMulti) {
            const half = l.unitPrice / 2
            const out: Record<string, unknown>[] = []
            if (l.sellL)
              out.push({
                variantId: l.variantId,
                lineType: 'Tròng',
                quantity: l.quantity,
                unitPrice: half,
                sph: l.sphL ?? null,
                addPower: l.addL ?? null,
                eye: 'L'
              })
            if (l.sellR)
              out.push({
                variantId: l.variantId,
                lineType: 'Tròng',
                quantity: l.quantity,
                unitPrice: half,
                sph: l.sphR ?? null,
                addPower: l.addR ?? null,
                eye: 'R'
              })
            return out
          }
          return [
            {
              variantId: l.variantId,
              lineType: l.lineType,
              scanIds:l.scanIds,
              scanQuantities:l.scanIds?.length?quantitiesByScan(l):undefined,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              sph: l.sph ?? null,
              cyl: l.cyl ?? null
            }
          ]
        })
      })
      if ('error' in res) {
        toast.error('Chưa thanh toán được', res.error)
        // Lý do hay gặp nhất là máy khác vừa bán mất: đọc lại tồn để dòng thiếu hàng hiện đỏ ngay trong giỏ.
        void reloadStock(lines).then(applyStock).catch(() => {})
        return
      }
      resetAll()
      // Tiền đã thu, hóa đơn đã lưu. Không mở được bản in thì chỉ báo riêng việc đó, tránh bán lại lần nữa.
      try { setReceipt(await window.api.sales.get(res.id)) }
      catch { toast.notify('Chưa mở được bản in', { type: 'info', detail: `Hóa đơn ${res.code} đã lưu. Mở lại ở trang Xuất kho.` }) }
    } catch (err) {
      toast.error('Chưa thanh toán được', String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div ref={entryForm} className="grid grid-cols-1 gap-5 xl:grid-cols-5">
      <DraftBanner draft={draft} />
      <div className="space-y-4 xl:col-span-3">
        <div ref={productBox} className="glass-card space-y-3 p-4">
          <CardTitle icon={ShoppingCart} onEdit={() => productBox.current?.querySelector('input')?.focus()} editLabel="Sửa lựa chọn sản phẩm trong đơn bán" disabled={saving}>Chọn sản phẩm</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex gap-1 rounded-lg bg-white/5 p-1">
              {(
                [
                  ['gong', 'Gọng / Kính mát'],
                  ['trong', 'Tròng']
                ] as ['gong' | 'trong', string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setPickKind(k)}
                  className={`min-h-[44px] rounded-md px-4 text-base font-semibold transition ${
                    pickKind === k ? 'bg-brand-500/30 text-white' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {pickKind === 'trong' && (
              <button
                type="button"
                onClick={() => setBulkOpen(true)}
                className="btn border border-accent-400/30 bg-accent-500/10 text-accent-300 hover:bg-accent-500/20"
              >
                <Layers aria-hidden="true" className="h-5 w-5" /> Bán nhiều độ
              </button>
            )}
          </div>
          <VariantPicker
            onPick={addToCart}
            kind={pickKind}
            placeholder={pickKind === 'trong' ? 'Tìm tròng theo tên...' : 'Tìm gọng / kính mát...'}
          />
          <ScanInbox draftId={requestKey} disabled={saving||!!draft.pending||draft.restoring} cartItems={scanCartItems} onStarted={()=>setScanStarted(true)} onAdd={addScanToCart} onQuantity={setScanQuantity}/>
        </div>

        <div ref={cartBox} className="glass-card min-h-[320px] p-4">
          <CardTitle icon={ShoppingBag} onEdit={focusCart} editLabel="Sửa giỏ hàng" disabled={saving} right={cart.length > 0 ? <span className="chip">{cart.length} mặt hàng</span> : undefined}>
            Giỏ hàng
          </CardTitle>
          {cart.length === 0 ? (
            <div className="grid h-64 place-items-center text-center text-slate-400">
              <div>
                <Glasses className="mx-auto mb-3 h-10 w-10 opacity-40" />
                Chọn sản phẩm để bắt đầu đơn hàng
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {cart.map((l) => {
                const problem = lineProblem(l, cart)
                return (
                <div key={l.lineId} data-cart-line={l.variantId} className={`rounded-xl glass p-3 ${problem ? 'border-rose-400/50' : ''}`}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-base font-semibold text-white">{l.name}</p>
                      <p className="truncate text-sm text-slate-300">
                        {l.sku || '—'} · Tồn: {formatNumber(l.stock)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Bỏ ${l.name} khỏi giỏ`}
                      onClick={() => removeCartLine(l.lineId)}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-rose-300 hover:bg-rose-500/15"
                    >
                      <Trash2 aria-hidden="true" className="h-5 w-5" />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" aria-label={`Giảm số lượng ${l.name}`} disabled={saving || l.quantity <= (l.scanIds?.length ?? 1)} onClick={() => stepQuantity(l, -1)} className="btn-row w-11 justify-center px-0">
                      <Minus aria-hidden="true" className="h-5 w-5" />
                    </button>
                    <input
                      className="input w-20 text-center font-semibold"
                      type="text"
                      inputMode="numeric"
                      aria-label={`Số lượng trong giỏ ${l.name}`}
                      aria-invalid={(!!problem && !degreeProblem(l)) || (!!l.scanIds?.length && quantityDrafts[l.lineId]!==undefined && (!Number.isSafeInteger(Number(quantityDrafts[l.lineId]))||Number(quantityDrafts[l.lineId])<(l.scanIds?.length??1)||Number(quantityDrafts[l.lineId])!==l.quantity))}
                      value={quantityDrafts[l.lineId] ?? String(l.quantity)}
                      onChange={(e) => {
                        const raw = e.target.value
                        if (!/^\d*$/.test(raw)) return
                        setQuantityDrafts((prev) => ({ ...prev, [l.lineId]: raw }))
                        if (raw === '') return
                        const parsed = Math.floor(Number(raw))
                        setLineQuantity(l, Number.isFinite(parsed) && parsed > 0 ? parsed : 1)
                      }}
                      onBlur={() => commitQuantity(l)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitQuantity(l)
                      }}
                    />
                    <button type="button" aria-label={`Tăng số lượng ${l.name}`} disabled={saving} onClick={() => stepQuantity(l, 1)} className="btn-row w-11 justify-center px-0">
                      <Plus aria-hidden="true" className="h-5 w-5" />
                    </button>
                    <span className="text-slate-300">×</span>
                    <MoneyInput
                      disabled={!!l.scanIds?.length}
                      warnSmall
                      draftText={l.unitPriceText}
                      onDraftText={text=>patch(l.lineId,{unitPriceText:text})}
                      aria-label={`Đơn giá ${l.name}`}
                      className="input w-36 text-right"
                      value={l.unitPrice}
                      onValue={(n) => patch(l.lineId, { unitPrice: n })}
                    />
                    <span className="ml-auto text-base font-semibold text-brand-200">{formatVND(lineTotal(l))}</span>
                  </div>
                  {l.isTrong && <TrongDegPicker line={l} onPatch={(p) => patch(l.lineId, p)} />}
                  {problem && <p role="alert" className="mt-2 text-base font-semibold text-rose-300">{problem}</p>}
                </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <div className="space-y-4 xl:col-span-2">
        {/* Khung kính sau vẽ đè lên khung trước, nên lúc mở danh sách khách phải nâng cả khung này. */}
        <div className={`glass-card p-4 ${nameListOpen ? 'relative z-20' : ''}`}>
          <CardTitle icon={UserPlus} onEdit={() => custBox.current?.querySelector('input')?.focus()} editLabel="Sửa thông tin khách hàng trong đơn bán" disabled={saving}>Khách hàng</CardTitle>
          <div className="relative" ref={custBox}>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input pl-9"
              placeholder="Tên khách (gõ để tìm)..."
              value={custName}
              onFocus={() => setCustOpen(true)}
              onChange={(e) => {
                rxRequest.current++
                if(custId!==null){setRx({...RX_EMPTY});setShowRx(false)}
                setCustName(e.target.value)
                setCustId(null)
                setCustOpen(true)
              }}
            />
            {nameListOpen && (
              <div className="absolute z-50 mt-2 max-h-72 w-full overflow-y-auto rounded-xl border border-white/15 bg-ink-800 p-1.5 shadow-2xl ring-1 ring-black/40">
                {custResults.slice(0, 20).map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => void selectCustomer(c)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg border-b border-white/5 px-3 py-2 text-left text-base last:border-0 hover:bg-brand-500/20 focus-visible:bg-brand-500/20"
                  >
                    <span className="min-w-0 break-words text-white">{c.name}</span>
                    <span className="shrink-0 text-sm text-slate-300">{c.phone || 'Chưa có số'}</span>
                  </button>
                ))}
                {custResults.length > 20 && <p className="px-3 py-2 text-sm text-slate-300">Còn {formatNumber(custResults.length - 20)} khách nữa, gõ thêm tên.</p>}
              </div>
            )}
          </div>
          <PhoneInput className="input mt-2" label="Số điện thoại khách trong đơn bán" placeholder="Số điện thoại" value={custPhone} onValue={value=>{rxRequest.current++;if(custId!==null){setRx({...RX_EMPTY});setShowRx(false)}setCustPhone(value);setCustId(null);setCustOpen(false)}} />
          {phoneTyped && custResults.length>0 && !custId && <div className="mt-2 space-y-2 rounded-xl border border-brand-400/25 p-3 text-base">
            <p className="text-brand-100">Chọn đúng người dùng số điện thoại này</p>
            {custResults.slice(0,5).map(person=><button type="button" key={person.id} className="flex min-h-[48px] w-full flex-wrap items-center justify-between gap-2 rounded-lg bg-white/5 px-3 py-2 text-left hover:bg-brand-500/20" onClick={()=>void selectCustomer(person)}><span>{person.name} · #{person.id}<span className="block text-sm text-slate-300">{person.address || 'Chưa ghi địa chỉ'}</span></span><span className="text-sm text-slate-300">{person.lastPurchaseDate ? `Mua ${formatDate(person.lastPurchaseDate)}` : 'Chưa mua'} · {formatNumber(person.points)} điểm</span></button>)}
            {custResults.length>5&&<p className="text-sm text-slate-300">Còn {formatNumber(custResults.length-5)} người nữa, gõ thêm số.</p>}
            <button type="button" className="btn-ghost w-full" onClick={()=>{rxRequest.current++;setCustId(null);setCustName('');setRx({...RX_EMPTY});setShowRx(false);setCustOpen(false);custBox.current?.querySelector('input')?.focus()}}>Thêm người khác dùng số này</button>
            <p className="text-sm text-slate-400">Mỗi người giữ riêng hồ sơ, số đo và điểm.</p>
          </div>}
          {custId && <p className="mt-1.5 text-sm text-accent-300">✓ Khách đã có trong hệ thống</p>}
          {custId && custPhone && <button type="button" className="btn-ghost mt-2 w-full" onClick={()=>{rxRequest.current++;setCustId(null);setRx({...RX_EMPTY});setShowRx(false);setCustResults([])}}>Đổi người dùng số này</button>}
        </div>

        <div className="glass-card p-4">
          <button
            type="button"
            aria-expanded={showRx}
            onClick={() => setShowRx((s) => !s)}
            className="flex min-h-[44px] w-full items-center justify-between text-slate-200"
          >
            <span className="flex items-center gap-2">
              <Eye className="h-5 w-5 text-brand-300" />
              <span className="font-heading text-2xl tracking-wide text-white">Đơn kính (số độ)</span>
            </span>
            <span className={`chip ${!showRx && rxKept ? 'border-accent-400/40 text-accent-300' : ''}`}>{showRx ? 'Ẩn' : rxKept ? '✓ Đã nhập' : rxFilled ? 'Xem' : 'Thêm'}</span>
          </button>
          {showRx && (
            <div className="mt-3 space-y-3">
              <RxEditor value={rx} onChange={next=>{rxEdited.current++;setRxTyped(true);setRx(next)}} />
            </div>
          )}
        </div>

        <div ref={paymentBox} className="glass-card p-4">
          <CardTitle icon={Wallet} onEdit={() => paymentBox.current?.querySelector<HTMLInputElement>('input[aria-label="Giảm giá đơn bán"]')?.focus()} editLabel="Sửa thông tin thanh toán" disabled={saving}>Thanh toán</CardTitle>
          <div className="space-y-3 text-base">
            <div><label className="label" htmlFor="sale-date">Ngày bán</label><div className="flex gap-2"><input id="sale-date" aria-label="Ngày bán của đơn đang nhập" type="date" className="input min-w-0 flex-1" value={saleDate} aria-invalid={!saleDate} onChange={e=>setSaleDate(e.target.value)}/>{saleDate!==today&&<button type="button" className="btn shrink-0 border border-amber-300/40 bg-amber-500/10 text-amber-100" onClick={()=>setSaleDate(today)}>Về hôm nay</button>}</div></div>
            <div className="flex justify-between text-slate-300">
              <span>Tạm tính</span>
              <span>{formatVND(subtotal)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Giảm giá</span>
              <MoneyInput
                aria-label="Giảm giá đơn bán"
                className="input w-44 text-right"
                problem={discount>subtotal&&cart.length>0?'Lớn hơn tiền hàng':undefined}
                value={discount}
                onValue={(n) => setDiscount(n)}
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Thanh toán</span>
              <select className="input w-44" aria-label="Cách thanh toán" value={payment} onChange={(e) => setPayment(e.target.value)}>
                {PAYMENTS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex shrink-0 gap-1 rounded-lg bg-white/5 p-1">
                {([['Trả đủ', null], ['Đặt cọc', 0]] as [string, number | null][]).map(([label, value]) => {
                  const on = (deposit === null) === (value === null)
                  return (
                    <button key={label} type="button" aria-pressed={on} className={`min-h-[44px] rounded-md px-3 text-base font-semibold transition ${on ? 'bg-brand-500/30 text-white' : 'text-slate-300 hover:text-white'}`}
                      onClick={() => { if (on) return; setDeposit(value); if (value !== null) setDelivered(false) }}>{label}</button>
                  )
                })}
              </div>
              {deposit !== null && (
                <MoneyInput aria-label="Tiền khách cọc" className="input w-44 text-right" value={deposit} onValue={setDeposit}
                  problem={cart.length > 0 && deposit >= finalTotal ? 'Phải ít hơn tổng tiền' : undefined} />
              )}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3 border-t border-white/10 pt-3">
                          <span className="shrink-0 text-slate-300">Tổng cộng</span>
                          <FitNumber size="1.875rem" className="min-w-0 flex-1 text-right">{formatVND(finalTotal)}</FitNumber>
                        </div>
            {deposit !== null && deposit < finalTotal && (
              <div className="flex justify-between text-lg font-semibold text-amber-200"><span>Còn thiếu</span><span>{formatVND(finalTotal - deposit)}</span></div>
            )}
          </div>
          <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-3 text-base text-slate-200">
            <input
              type="checkbox"
              className="h-6 w-6 shrink-0 accent-brand-500"
              checked={delivered}
              onChange={(e) => setDelivered(e.target.checked)}
            />
            Đã giao kính cho khách (bỏ chọn nếu chờ lắp kính)
          </label>
          <button type="button" className="btn-primary mt-3 min-h-[60px] w-full text-lg" onClick={checkout} disabled={saving || cart.length === 0}>
            <CreditCard className="h-5 w-5" /> {saving ? 'Đang xử lý...' : 'Thanh toán'}
          </button>
          <button type="button" className="btn-ghost mt-2 w-full" disabled={saving} onClick={() => void discard()}>Bỏ đơn đang nhập</button>
        </div>
      </div>

      <Modal
        open={!!receipt}
        title="Thanh toán thành công"
        onClose={() => setReceipt(null)}
        footer={
          <>
            <button className="btn-ghost" onClick={() => setReceipt(null)}>
              Đóng
            </button>
            <button className="btn-primary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> In hóa đơn
            </button>
          </>
        }
      >
        {receipt && <Receipt invoice={receipt.invoice} items={receipt.items} prescription={receipt.prescription} />}
      </Modal>

      {bulkOpen && <BulkTrongModal onClose={() => setBulkOpen(false)} onConfirm={addBulkLines} />}
    </div>
  )
}
