import { createHash } from 'node:crypto'
import { scanId } from '../scan/store'
import { StableLabelScan, type FrameReading, type ScanProgress } from '../../shared/liveScan'
import type { CameraPhotoRequest } from './captures'

export interface LiveScanRequest { scanId:string; contextId:string; clientId:string; frameId:string }
interface ScanContext { key:object; twoSides:boolean }
interface Frame { image:Buffer; id:string; proofId:string;digest:string }
interface Session { id:string; contextId:string; context:ScanContext; detector:StableLabelScan; attempts:number;front?:Frame; back?:Frame; busy:boolean;lastSeen:number;receipt?:{id:string;jobId:string};commitPending?:Promise<{id:string;jobId:string}> }
export type LiveScanReply=ScanProgress&{scanId:string;receipt?:{id:string;jobId:string};fields?:FrameReading['fields']}

/** Probes never create cards. Only the two stable, different sides form one job. */
export class LiveScanner {
  private sessions=new Map<string,Session>()
  private replies=new Map<string,{key:string;digest:string;pending:Promise<LiveScanReply>}>()
  private stoppedReceipts=new Map<string,{receipt:{id:string;jobId:string};expires:number}>()
  constructor(private deps:{
    context:(contextId:string)=>Promise<ScanContext>
    read:(image:Buffer,contextId:string,mode:'front'|'back'|'front-full'|'back-full')=>Promise<FrameReading>
    forget:(ids:string[],contextId:string,finished?:boolean)=>Promise<void>
    commit:(images:Buffer[],request:CameraPhotoRequest,stillCurrent:()=>boolean)=>Promise<{id:string;jobId:string}>
  },private now=Date.now){setInterval(()=>this.prune(),10_000).unref()}
  prune():void{
    for(const [id,r] of this.stoppedReceipts)if(r.expires<this.now())this.stoppedReceipts.delete(id)
    for(const [client,s] of this.sessions)if(!s.busy&&s.lastSeen<this.now()-120_000){this.discard(s);this.sessions.delete(client);for(const [id,r] of this.replies)if(r.key.startsWith(client+':'))this.replies.delete(id)}
  }
  private discard(session:Session):void{
    const ids=[session.front?.proofId,session.back?.proofId].filter((id):id is string=>!!id)
    session.front=undefined;session.back=undefined;session.detector.release()
    void this.deps.forget(ids,session.contextId,true).catch(()=>{})
  }
  clear():void{for(const s of this.sessions.values())this.discard(s);this.sessions.clear();this.replies.clear();this.stoppedReceipts.clear()}
  async reset(clientId:string,contextId:string,id:string,enabled=true):Promise<{id:string;jobId:string}|undefined>{
    scanId(id);scanId(contextId)
    const context=await this.deps.context(contextId)
    if(!enabled){
      const stoppedKey=clientId+':'+contextId+':'+id,stopped=this.stoppedReceipts.get(stoppedKey)
      if(stopped&&stopped.expires>=this.now())return stopped.receipt
      const previous=this.sessions.get(clientId)
      if(previous&&(previous.id!==id||previous.contextId!==contextId))throw Error('Lượt quét đã đổi')
      this.sessions.delete(clientId)
      let receipt=previous?.receipt
      try{
        if(previous?.commitPending){
          try{receipt=await previous.commitPending}catch{
            const frames=[previous.front!,...(previous.context.twoSides?[previous.back!]:[])]
            if(frames.some(f=>!f))throw Error('Chưa xác nhận được món vừa quét. Kiểm tra máy tính trước khi chụp lại.')
            receipt=await this.deps.commit(frames.map(f=>f.image),{id:frames[0].id,captureIds:frames.map(f=>f.id),proofIds:frames.map(f=>f.proofId),contextId,clientId},()=>true)
          }
        }
        if(receipt){if(this.stoppedReceipts.size>=128)this.stoppedReceipts.delete(this.stoppedReceipts.keys().next().value!);this.stoppedReceipts.set(stoppedKey,{receipt,expires:this.now()+120_000})}
        return receipt
      }finally{
        if(previous)this.discard(previous)
        for(const [frame,r] of this.replies)if(r.key.startsWith(clientId+':'))this.replies.delete(frame)
      }
    }
    if(this.sessions.get(clientId)?.id===id)return
    const previous=this.sessions.get(clientId);if(previous)this.discard(previous)
    for(const [frame,r] of this.replies)if(r.key.startsWith(clientId+':'))this.replies.delete(frame)
    if(this.sessions.size>=3&&!this.sessions.has(clientId))throw Error('Đã có nhiều điện thoại đang quét')
    this.sessions.set(clientId,{id,contextId,context,detector:new StableLabelScan(),attempts:0,busy:false,lastSeen:this.now()})
  }
  async scan(image:Buffer,request:LiveScanRequest):Promise<LiveScanReply>{
    const id=scanId(request.frameId),scan=scanId(request.scanId),contextId=scanId(request.contextId)
    if(image.length<16||image.length>8*1024*1024)throw Error('Khung quét phải dưới 8 MB')
    const key=request.clientId+':'+contextId+':'+scan,digest=createHash('sha256').update(image).digest('hex')
    const previous=this.replies.get(id)
    if(previous){if(previous.key!==key||previous.digest!==digest)throw Error('Khung gửi lại khác lượt quét');return previous.pending}
    const session=this.sessions.get(request.clientId)
    if(!session||session.id!==scan||session.contextId!==contextId)throw Error('Lượt quét đã đổi. Bấm Quét lại để tiếp tục.')
    if(session.busy)throw Error('Đang đọc khung trước. Giữ tem trong khung.')
    session.lastSeen=this.now()
    const current=():boolean=>this.sessions.get(request.clientId)===session
    session.busy=true
    const pending=(async():Promise<LiveScanReply>=>{
      const context=await this.deps.context(contextId)
      if(context.key!==session.context.key||!current())throw Error('Đơn hoặc lượt quét đã đổi')
      if(session.detector.phase==='complete'&&!session.front)throw Error('Quét món tiếp theo để bắt đầu lượt mới')
      if(session.detector.phase==='back'&&session.front?.digest===digest){
        session.attempts=0
        return {...session.detector.offer(session.detector.front!.reading,id,context.twoSides),scanId:scan}
      }
      // Start with the face-specific path. A difficult label gets a full recovery
      // path from the third fresh frame until this face is accepted. Switching
      // back too early would break consensus on labels only full OCR can read.
      const face=session.detector.phase as 'front'|'back'
      const mode=++session.attempts>=3?`${face}-full` as 'front-full'|'back-full':face
      const reading=await this.deps.read(image,contextId,mode)
      if(!current()||(await this.deps.context(contextId)).key!==session.context.key){await this.deps.forget([reading.proofId],contextId,true).catch(()=>{});throw Error('Đơn hoặc lượt quét đã đổi')}
      const progress=session.detector.offer(reading,id,context.twoSides)
      if(progress.acceptedSide||progress.waitingForFlip)session.attempts=0
      const frame={image,id,proofId:reading.proofId,digest}
      if(progress.acceptedSide==='front')session.front=frame
      if(progress.acceptedSide==='back')session.back=frame
      if(!progress.acceptedSide)await this.deps.forget([reading.proofId],contextId).catch(()=>{})
      if(progress.phase!=='complete')return {...progress,scanId:scan}
      const frames=[session.front!,...(context.twoSides?[session.back!]:[])]
      if(frames.some(f=>!f))throw Error('Thiếu mặt tem, quét lại từ mặt trước')
      session.commitPending=this.deps.commit(frames.map(f=>f.image),{id:frames[0].id,captureIds:frames.map(f=>f.id),proofIds:frames.map(f=>f.proofId),contextId,clientId:request.clientId},current)
      const receipt=await session.commitPending;session.receipt=receipt;session.commitPending=undefined
      this.discard(session)
      for(const [frame,r] of this.replies)if(r.key===key&&frame!==id)this.replies.delete(frame)
      return {...progress,scanId:scan,receipt}
    })()
    if(this.replies.size>=128)this.replies.delete(this.replies.keys().next().value!)
    this.replies.set(id,{key,digest,pending})
    try{return await pending}catch(e){this.replies.delete(id);throw e}finally{session.busy=false}
  }
}
