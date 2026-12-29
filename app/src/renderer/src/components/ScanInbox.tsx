import { useEffect, useId, useRef, useState } from 'react'
import { Camera, FolderOpen } from 'lucide-react'
import type { ScanCandidate, ScanJob } from '../../../shared/scan'
import { useToast } from './Toast'
import { useConfirm } from './ConfirmDialog'
import ScanReviewCard, { type ScanCartItem } from './ScanReviewCard'
import LiveCamera from './LiveCamera'

interface Props {
  draftId:string; disabled:boolean; cartItems:Record<string,ScanCartItem>; onStarted:()=>void
  onAdd:(candidate:ScanCandidate,id:string,draftId:string)=>boolean
  onQuantity:(id:string,quantity:number,stock:number)=>void
}
export default function ScanInbox({draftId,disabled,cartItems,onStarted,onAdd,onQuantity}:Props):JSX.Element {
  const toast=useToast(),ask=useConfirm(),[open,setOpen]=useState(false),[jobs,setJobs]=useState<ScanJob[]>([]),[busy,setBusy]=useState(false)
  const [twoSides,setTwoSides]=useState(true),[error,setError]=useState('')
  const [showCancelled,setShowCancelled]=useState(false),cancelledPanelId=useId()
  const activeJobs=jobs.filter(job=>job.status!=='cancelled'),cancelledJobs=jobs.filter(job=>job.status==='cancelled')
  const generation=useRef(0),locked=useRef(false)
  useEffect(()=>{
    generation.current++;setJobs([]);setError('');setShowCancelled(false)
    return()=>{generation.current++}
  },[draftId])
  useEffect(()=>{if(!cancelledJobs.length)setShowCancelled(false)},[cancelledJobs.length])
  useEffect(()=>{
    if(!open||disabled)return
    let cancelled=false
    const refresh=async():Promise<void>=>{
      try{const rows=await window.api.scan.list(draftId);if(!cancelled){setJobs(rows);setError('')}}
      catch(e){if(!cancelled)setError(String(e instanceof Error?e.message:e))}
    }
    void refresh()
    const timer=setInterval(()=>{void refresh()},1500)
    return()=>{cancelled=true;clearInterval(timer)}
  },[open,disabled,draftId])
  async function action(run:()=>Promise<void>):Promise<boolean>{
    if(locked.current||disabled)return false
    locked.current=true;setBusy(true);const stamp=generation.current
    try{await run();if(stamp===generation.current)setJobs(await window.api.scan.list(draftId));return stamp===generation.current}
    catch(e){toast.error('Quét tem',e instanceof Error?e.message:String(e));return false}
    finally{locked.current=false;setBusy(false)}
  }
  const upload=():Promise<boolean>=>action(async()=>{
    const choice=await window.api.scan.chooseImages(twoSides)
    if(!choice)return
    onStarted();await window.api.scan.upload({...choice,draftId});toast.success('Đã nhận ảnh tem',twoSides?'Hai mặt là một món, số lượng 1':'Chờ đọc tem rồi xác nhận hàng')
  })
  async function choose(job:ScanJob,candidate:ScanCandidate,remember:boolean,code:string):Promise<boolean> {
    if(candidate.salePrice===0&&!await ask({title:'Giá bán đang là 0 ₫',text:`${candidate.name} chưa có giá bán. Vẫn thêm vào giỏ?`,action:'Thêm với giá 0 ₫',keep:'Không thêm'}))return false
    return action(async()=>{
      const stamp=generation.current
      const selected=await window.api.scan.select({id:job.id,draftId,variantId:candidate.variantId,snapshot:candidate.snapshot,remember,rememberCode:code})
      if(stamp!==generation.current||!onAdd(selected,job.id,draftId))throw Error('Chưa thêm được vào giỏ. Kiểm tra đơn và tồn kho.')
      toast.success('Đã chọn sản phẩm', 'Điều chỉnh số lượng nếu cần.')
    })
  }
  return <section className="rounded-xl border border-teal-300/25 bg-teal-950/20 p-3" data-scan-inbox>
    <button type="button" className="btn-ghost min-h-11 w-full justify-start gap-2 text-teal-200" onClick={()=>setOpen(!open)} aria-expanded={open}><Camera className="h-5 w-5"/> Quét tem {open?'▴':'▾'}</button>
    {open&&<div className="mt-3 space-y-4">
      {error&&<p role="alert" className="text-amber-300">{error}</p>}
      <label className="flex min-h-11 items-center gap-3 text-lg"><input type="checkbox" className="h-6 w-6" checked={twoSides} disabled={disabled||busy} onChange={e=>setTwoSides(e.target.checked)}/> Tem 2 mặt</label>
      {/* Hai cách nhận ảnh tem: file trên máy, hoặc camera iPhone xem trực tiếp. */}
      <div className="grid gap-3 md:grid-cols-2">
        <button className="btn-ghost min-h-[64px] justify-start text-lg" type="button" disabled={disabled||busy} onClick={()=>{void upload()}}>
          <FolderOpen aria-hidden="true" className="h-6 w-6"/> Ảnh trên máy
        </button>
        <LiveCamera draftId={draftId} disabled={disabled} twoSides={twoSides} onStarted={onStarted}/>
      </div>
      {jobs.length===0&&<p className="text-sm text-slate-400">Chưa có ảnh trong đơn này. Bạn vẫn bán hàng bằng cách tìm sản phẩm bên trên.</p>}
      {activeJobs.map(job=><ScanReviewCard key={job.id} job={job} cartItem={cartItems[job.id]}
        disabled={busy||disabled} action={action} onQuantity={(quantity,stock)=>onQuantity(job.id,quantity,stock)}
        onChoose={(candidate,remember,code)=>choose(job,candidate,remember,code)}/>)}
      {cancelledJobs.length>0&&<div className="rounded-xl border border-white/10 bg-white/5 p-3" data-cancelled-scans>
        <button type="button" className="btn-ghost min-h-11 w-full justify-between" data-cancelled-toggle aria-expanded={showCancelled} aria-controls={cancelledPanelId} onClick={()=>setShowCancelled(!showCancelled)}>
          <span>Tem đã bỏ ({cancelledJobs.length})</span><span aria-hidden="true">{showCancelled?'▴':'▾'}</span>
        </button>
        <div id={cancelledPanelId} hidden={!showCancelled} className="mt-3 space-y-3" data-cancelled-list>
          {showCancelled&&cancelledJobs.map(job=><ScanReviewCard key={job.id} job={job} disabled={busy||disabled} action={action} onQuantity={()=>{}} onChoose={(candidate,remember,code)=>choose(job,candidate,remember,code)}/>)}
        </div>
      </div>}
    </div>}
  </section>
}
