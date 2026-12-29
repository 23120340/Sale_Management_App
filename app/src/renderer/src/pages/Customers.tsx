import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Search, Users, Glasses, PhoneCall } from 'lucide-react'
import DataTable, { type Column } from '../components/DataTable'
import Modal from '../components/Modal'
import RowActions from '../components/RowActions'
import PhoneInput from '../components/PhoneInput'
import RxEditor, { rxError } from '../components/RxEditor'
import UndeliveredOrders from '../components/UndeliveredOrders'
import Reminders from '../components/Reminders'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/ConfirmDialog'
import { formatDate, formatNumber, localISO } from '../lib/format'
import { powerText } from '../../../shared/lensPower'

type FormState = {
  name: string
  phone: string
  address: string
  birthday: string
  visitDate: string
  note: string
}

type RxRow = {
  id: number; date: string
  sph_od: string | null; cyl_od: string | null; axis_od: string | null; add_od: string | null
  sph_os: string | null; cyl_os: string | null; axis_os: string | null; add_os: string | null
  pd: string | null; lens_type: string | null; note: string | null
}
const RX_EMPTY = { sphOd: '', cylOd: '', axisOd: '', addOd: '', sphOs: '', cylOs: '', axisOs: '', addOs: '', pd: '', lensType: '', note: '' }
const EMPTY: FormState = { name: '', phone: '', address: '', birthday: '', visitDate: '', note: '' }
const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export default function Customers(): JSX.Element {
  const toast = useToast()
  const ask = useConfirm()
  const loadRequest = useRef(0)
  const editingCustomer = useRef<number | null>(null)
  const firstLoad = useRef(true)
  const [searchParams] = useSearchParams()
  const [tab, setTab] = useState<'list' | 'undelivered' | 'reminders'>(searchParams.get('tab') === 'undelivered' ? 'undelivered' : 'list')

  const [rows, setRows] = useState<CustomerRow[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState(searchParams.get('q') ?? '')
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<number | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY)
  const [saving, setSaving] = useState(false)
  const [savingRx, setSavingRx] = useState(false)
  const [rxList, setRxList] = useState<RxRow[]>([])
  const [visits, setVisits] = useState<VisitRow[]>([])
  // Chữ thay cho "Chưa có lần ghé" / "Chưa có lần đo nào" khi còn đang tải hoặc tải lỗi.
  const [unread, setUnread] = useState({ visits: '', rx: '' })
  const [visitForm, setVisitForm] = useState({ date: '', note: '' })
  /** Ngày điền sẵn trong ô "Thêm lần ghé"; khác ngày này nghĩa là người dùng đã tự đổi. */
  const [visitDefault, setVisitDefault] = useState('')
  const [savingVisit, setSavingVisit] = useState(false)
  const [rxForm, setRxForm] = useState({ ...RX_EMPTY })
  const [phonePeers,setPhonePeers]=useState<CustomerRow[]>([])
  useEffect(()=>{
    let active=true
    const digits=form.phone.replace(/\D/g,'')
    const timer=setTimeout(()=>{if(!open || digits.length<4){setPhonePeers([]);return}window.api.customers.list(digits.slice(-9)).then(peers=>{if(active)setPhonePeers(peers.filter(peer=>peer.id!==editId))}).catch(()=>{if(active)setPhonePeers([])})},200)
    return()=>{active=false;clearTimeout(timer)}
  },[form.phone,editId,open])

  async function load(keyword = ''): Promise<void> {
    const request = ++loadRequest.current
    setLoading(true)
    try {
      const result = await window.api.customers.list(keyword)
      if (request === loadRequest.current) { setRows(result); setFailed(false) }
    } catch (error) {
      if (request === loadRequest.current) { setRows([]); setFailed(true); toast.error('Chưa tải được khách hàng', error instanceof Error ? error.message : String(error)) }
    } finally { if (request === loadRequest.current) setLoading(false) }
  }

  // Lần đầu tải ngay (kể cả khi mở kèm từ khóa); các lần sau đợi ngừng gõ.
  useEffect(() => {
    const t = setTimeout(() => { firstLoad.current = false; void load(q) }, firstLoad.current ? 0 : 250)
    return () => clearTimeout(t)
  }, [q])

  const rxTyped = !!editId && Object.values(rxForm).some((value) => value.trim())
  const visitTyped = !!editId && !!visitForm.date && (!!visitForm.note.trim() || visitForm.date !== visitDefault)

  /** Đóng form khi còn số độ / lần ghé chưa lưu thì hỏi lại, tránh mất vì bấm nhầm. */
  async function closeForm(): Promise<void> {
    const unsaved = rxTyped ? 'Số độ' : 'Lần ghé'
    if ((rxTyped || visitTyped) && !(await ask({ title: `${unsaved} chưa lưu`, text: `${unsaved} vừa nhập sẽ mất nếu đóng.`, action: 'Đóng, không lưu', keep: 'Nhập tiếp', danger: true }))) return
    setOpen(false)
  }

  function openCreate(): void {
    editingCustomer.current = null
    setEditId(null)
    setForm({ ...EMPTY, visitDate: localISO() })
    setRxList([])
    setRxForm({ ...RX_EMPTY })
    setVisitForm({ date: '', note: '' })
    setOpen(true)
  }

  function openEdit(r: CustomerRow): void {
    editingCustomer.current = r.id
    setRxList([])
    setEditId(r.id)
    setForm({
      name: r.name,
      phone: r.phone ?? '',
      address: r.address ?? '',
      birthday: r.birthday ?? '',
      visitDate: '',
      note: r.note ?? ''
    })
    setRxForm({ ...RX_EMPTY })
    setVisits([])
    resetVisitForm()
    setUnread({ visits: 'Đang tải...', rx: 'Đang tải...' })
    const settle = (part: 'visits' | 'rx', text = ''): void => { if (editingCustomer.current === r.id) setUnread((u) => ({ ...u, [part]: text })) }
    window.api.visits.byCustomer(r.id).then(result => {
      if (editingCustomer.current === r.id) setVisits(result)
      settle('visits')
    }).catch(error => { settle('visits', 'Chưa tải được'); toast.error('Chưa tải được các lần ghé', String(error)) })
    window.api.prescriptions.byCustomer(r.id).then(result => {
      if (editingCustomer.current === r.id) setRxList(result)
      settle('rx')
    }).catch(error => { settle('rx', 'Chưa tải được'); toast.error('Chưa tải được lịch sử độ kính', String(error)) })
    setOpen(true)
  }

  function resetVisitForm(): void {
    const today = localISO()
    setVisitDefault(today)
    setVisitForm({ date: today, note: '' })
  }

  async function storeVisit(customerId: number): Promise<void> {
    const result = await window.api.visits.create({ customerId, date: visitForm.date, note: visitForm.note })
    if (result?.error) throw new Error(result.error)
    resetVisitForm()
  }

  async function storeRx(customerId: number): Promise<void> {
    const result = await window.api.prescriptions.create({ customerId, ...rxForm })
    if (result?.error) throw new Error(result.error)
    setRxForm({ ...RX_EMPTY })
  }

  async function addVisit(): Promise<void> {
    if (!editId || savingVisit) return
    setSavingVisit(true)
    try {
      await storeVisit(editId)
      setVisits(await window.api.visits.byCustomer(editId))
      toast.success('Đã thêm lần ghé')
      await load(q)
    } catch (error) { toast.error('Chưa thêm được lần ghé', error instanceof Error ? error.message : String(error)) }
    finally { setSavingVisit(false) }
  }

  async function removeVisit(v: VisitRow): Promise<void> {
    if (!editId || v.id == null || savingVisit) return
    if (!(await ask({ title: 'Xóa lần ghé', text: `Xóa lần ghé ngày ${formatDate(v.date)}?`, action: 'Xóa', danger: true }))) return
    setSavingVisit(true)
    try {
      const result = await window.api.visits.remove(v.id)
      if (result?.error || !result?.ok) throw new Error(result?.error || 'Không xóa được lần ghé')
      setVisits(await window.api.visits.byCustomer(editId))
      await load(q)
    } catch (error) { toast.error('Chưa xóa được lần ghé', error instanceof Error ? error.message : String(error)) }
    finally { setSavingVisit(false) }
  }

  async function saveRx(): Promise<void> {
    if (!editId || savingRx) return
    setSavingRx(true)
    try {
      await storeRx(editId)
      setRxList(await window.api.prescriptions.byCustomer(editId))
      toast.success('Đã lưu độ mới')
    } catch (error) { toast.error('Chưa lưu được độ kính', error instanceof Error ? error.message : String(error)) }
    finally { setSavingRx(false) }
  }

  async function save(): Promise<void> {
    if (!form.name.trim() || saving) return
    // Số độ sai thì dừng ngay, chưa lưu gì, để người dùng sửa ô đang báo đỏ.
    const problem = rxTyped ? rxError(rxForm) : ''
    if (problem) { toast.error('Số độ mới chưa đúng', problem); return }
    setSaving(true)
    try {
      if (editId) {
        const result = await window.api.customers.update(editId, form)
        if (result?.error) throw new Error(result.error)
        // Số độ và lần ghé vừa gõ được lưu cùng, không bắt bấm thêm nút riêng.
        // Lưu xong phần nào thì xóa trống phần đó, nên bấm Lưu lại không bị ghi hai lần.
        if (rxTyped) {
          try { await storeRx(editId) } catch (error) { throw new Error(`Thông tin khách đã lưu, số độ mới thì chưa: ${reason(error)}`) }
        }
        if (visitTyped) {
          try { await storeVisit(editId) } catch (error) { throw new Error(`Thông tin khách đã lưu, lần ghé mới thì chưa: ${reason(error)}`) }
        }
        toast.success('Đã cập nhật khách hàng', [form.name, rxTyped && 'thêm số độ mới', visitTyped && 'thêm lần ghé'].filter(Boolean).join(' · '))
        if (result.movedPrescription) toast.notify('Thông số trong ô địa chỉ đã chuyển sang lịch sử độ kính và ghi chú', { type: 'info' })
      } else {
        const result = await window.api.customers.create(form)
        if (result?.error) throw new Error(result.error)
        toast.success('Đã thêm khách hàng', form.name)
        if (result.movedPrescription) toast.notify('Thông số trong ô địa chỉ đã chuyển sang lịch sử độ kính và ghi chú', { type: 'info' })
      }
      setOpen(false)
      await load(q)
    } catch (error) {
      toast.error('Chưa lưu xong khách hàng', reason(error))
    } finally {
      setSaving(false)
    }
  }

  async function remove(r: CustomerRow): Promise<void> {
    if (!(await ask({ title: 'Xóa khách hàng', text: `Xóa “${r.name}”? Khách đã có hóa đơn hoặc số đo sẽ được giữ lại.`, action: 'Xóa', danger: true }))) return
    try {
      const result = await window.api.customers.remove(r.id)
      if (result?.error || !result?.ok) throw new Error(result?.error || 'Không xóa được khách hàng')
      await load(q)
      toast.notify(`Đã xóa "${r.name}"`, { type: 'info' })
    } catch (error) { toast.error('Chưa xóa được khách hàng', error instanceof Error ? error.message : String(error)) }
  }

  // Chỉ hiện cột khi có ít nhất một khách có dữ liệu, tránh cột toàn "—".
  const hasAddress = rows.some((r) => !!r.address?.trim())
  const hasPoints = rows.some((r) => Number(r.points) > 0)
  const columns: Column<CustomerRow>[] = [
    { key: 'name', header: 'Khách hàng', render: (r) => <span className="font-semibold text-white">{r.name}</span> },
    { key: 'phone', header: 'Điện thoại', render: (r) => r.phone || '—' },
    ...(hasAddress ? [{ key: 'address', header: 'Địa chỉ', render: (r: CustomerRow) => r.address || '—' }] : []),
    {
      key: 'lastVisitDate',
      header: 'Lần ghé gần nhất',
      render: (r) => r.lastVisitDate
        ? <span className="whitespace-nowrap">{formatDate(r.lastVisitDate)}<span className="block text-sm text-slate-400">{daysAgo(r.lastVisitDate)} · {formatNumber(r.visitCount ?? 0)} lần</span></span>
        : '—'
    },
    ...(hasPoints ? [{ key: 'points', header: 'Điểm', align: 'right' as const, render: (r: CustomerRow) => formatNumber(r.points) }] : []),
    {
      key: 'note',
      header: 'Ghi chú',
      render: (r) => {
        const shown = displayNote(r.note)
        return shown ? <span className="line-clamp-2 max-w-md text-slate-300" title={r.note ?? ''}>{shown}</span> : '—'
      }
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => <RowActions subject={`khách hàng ${r.name}`} disabled={saving} onEdit={() => openEdit(r)} onRemove={() => remove(r)} />
    }
  ]

  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-xl glass p-1">
        <button
          onClick={() => setTab('list')}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-base font-semibold transition ${
            tab === 'list' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Users className="h-4 w-4" /> Khách hàng
        </button>
        <button
          onClick={() => setTab('undelivered')}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-base font-semibold transition ${
            tab === 'undelivered' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Glasses className="h-4 w-4" /> Đơn kính chưa giao
        </button>
        <button
          onClick={() => setTab('reminders')}
          className={`flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-base font-semibold transition ${
            tab === 'reminders' ? 'bg-brand-500/25 text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <PhoneCall className="h-4 w-4" /> Nhắc khách
        </button>
      </div>

      {tab === 'undelivered' ? (
        <UndeliveredOrders />
      ) : tab === 'reminders' ? (
        <Reminders />
      ) : (
        <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            className="input w-72 pl-9"
            placeholder="Tìm theo tên hoặc SĐT..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <button onClick={openCreate} className="btn-primary">
          <Plus className="h-4 w-4" /> Thêm khách hàng
        </button>
      </div>


      <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.id} empty={q.trim() ? 'Không tìm thấy khách phù hợp' : 'Chưa có khách hàng nào'} onRetry={failed ? () => void load(q) : undefined} />

      <Modal
        open={open}
        busy={saving || savingRx || savingVisit}
        title={editId ? 'Sửa khách hàng' : 'Thêm khách hàng'}
        onClose={() => void closeForm()}
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-ghost" onClick={() => void closeForm()}>
              Hủy
            </button>
            <button className="btn-primary" onClick={save} disabled={saving || !form.name.trim()}>
              {saving ? 'Đang lưu...' : 'Lưu'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="customer-name">Tên khách hàng *</label>
            <input id="customer-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </div>
          <div className="space-y-2">
            <div>
              <label className="label">Điện thoại</label>
              <PhoneInput value={form.phone} onValue={value=>setForm({...form,phone:value})} />
            </div>
            {!!phonePeers.length&&<div className="rounded-xl border border-brand-300/25 p-3 text-sm text-slate-300"><p className="mb-2 text-brand-100">Số này đang được dùng trong các hồ sơ sau. Người khác trong gia đình vẫn có thể tạo hồ sơ riêng.</p>{phonePeers.map(peer=><button type="button" className="block min-h-[44px] w-full text-left text-brand-200" key={peer.id} onClick={()=>openEdit(peer)}>Mở {peer.name} · #{peer.id} · {peer.address||'Chưa có địa chỉ'} · Lần mua {peer.lastPurchaseDate?formatDate(peer.lastPurchaseDate):'chưa có ngày'}</button>)}</div>}
          </div>
          {!editId && (
            <div>
              <label className="label" htmlFor="customer-visit">Ngày ghé</label>
              <input id="customer-visit" className="input" type="date" max={localISO()} value={form.visitDate}
                onChange={(e) => setForm({ ...form, visitDate: e.target.value })} />
            </div>
          )}
          {editId && (
            <div className="space-y-3">
              <p className="label">Các lần ghé</p>
              {visits.length > 0 ? (
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {visits.map((v) => (
                    <div key={v.id ?? `hd-${v.invoiceCode}-${v.date}`} className="flex min-h-[44px] items-center gap-3 rounded-lg glass px-3 py-1.5">
                      <span className="font-semibold text-white">{formatDate(v.date)}</span>
                      <span className="text-slate-400">{daysAgo(v.date)}</span>
                      <span className="min-w-0 flex-1 truncate text-slate-300">{v.invoiceCode ? `Mua · ${v.invoiceCode}` : v.note || ''}</span>
                      {v.id != null && (
                        <button type="button" className="btn-ghost min-h-[44px]" onClick={() => removeVisit(v)} disabled={savingVisit}>Xóa</button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-300">{unread.visits || 'Chưa có lần ghé'}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input className="input w-44" type="date" max={localISO()} aria-label="Ngày ghé" value={visitForm.date}
                  onChange={(e) => setVisitForm({ ...visitForm, date: e.target.value })} />
                <input className="input min-w-0 flex-1" placeholder="Ghi chú (bảo hành, chỉnh kính...)" value={visitForm.note}
                  onChange={(e) => setVisitForm({ ...visitForm, note: e.target.value })} />
                <button type="button" className="btn-primary" onClick={addVisit} disabled={savingVisit || !visitForm.date}>
                  {savingVisit ? 'Đang lưu...' : '+ Thêm lần ghé'}
                </button>
              </div>
            </div>
          )}
          <details open={!!editId} className="space-y-3 rounded-xl border border-white/10 p-3"><summary className="min-h-[44px] cursor-pointer py-2 text-sm text-brand-200">Thêm ngày sinh, địa chỉ, ghi chú</summary>
            <div>
              <label className="label">Ngày sinh</label>
              <input
                className="input"
                type="date"
                value={form.birthday}
                onChange={(e) => setForm({ ...form, birthday: e.target.value })}
              />
            </div>
          <div>
            <label className="label">Địa chỉ</label>
            <input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div>
            <label className="label">Ghi chú</label>
            <textarea className="input min-h-[70px]" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </div>
          </details>
          {editId && (
            <div className="space-y-3 border-t border-white/10 pt-3">
              <p className="label">Độ kính</p>
              {rxList.length > 0 ? (
                <div className="max-h-48 space-y-1 overflow-y-auto text-sm text-slate-200">
                  {rxList.map((rx) => (
                    <div key={rx.id} className="rounded-lg glass px-3 py-2">
                      <span className="font-semibold text-white">{formatDate(rx.date)}</span> — P: {powerText(rx.sph_od) || '—'} {powerText(rx.cyl_od) || '—'} (AX {rx.axis_od || '—'}, ADD {powerText(rx.add_od) || '—'})
                      &nbsp;· T: {powerText(rx.sph_os) || '—'} {powerText(rx.cyl_os) || '—'} (AX {rx.axis_os || '—'}, ADD {powerText(rx.add_os) || '—'}) · PD: {rx.pd || '—'}
                      {rx.note && <p className="mt-1 whitespace-pre-wrap text-amber-100">{rx.note}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-300">{unread.rx || 'Chưa có lần đo nào'}</p>
              )}
              <RxEditor value={rxForm} onChange={setRxForm} />
              <button className="btn-ghost" onClick={saveRx} disabled={savingRx || !!rxError(rxForm)}>{savingRx ? 'Đang lưu...' : '+ Lưu độ mới'}</button>
            </div>
          )}
        </div>
      </Modal>
        </>
      )}
    </div>
  )
}

/** "Hôm nay" / "12 ngày trước" / "Hơn 3 năm trước", tính từ ngày ghé đến hôm nay (theo giờ địa phương). */
function daysAgo(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const [ty, tm, td] = localISO().split('-').map(Number)
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86400000)
  if (!Number.isFinite(days) || days < 0) return ''
  if (days === 0) return 'Hôm nay'
  return days < 365 ? `${days} ngày trước` : `Hơn ${Math.floor(days / 365)} năm trước`
}

/** Ghi chú hiển thị trong bảng: bỏ các khối ghi chú đối soát tự động "[AUDIT …]", "[Hồ sơ gốc …]". Bản đầy đủ vẫn ở form sửa. */
function displayNote(note?: string | null): string {
  return (note ?? '').replace(/\[(?:AUDIT|Hồ sơ gốc)[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()
}
