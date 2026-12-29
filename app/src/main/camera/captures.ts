import { createHash, randomUUID } from 'node:crypto'
import { scanId } from '../scan/store'
import type { ScanJob } from '../../shared/scan'
import { labelSummary, type LabelSummary } from '../../shared/labelSummary'
import { LiveScanner, type LiveScanRequest, type LiveScanReply } from './liveScanner'
import type { FrameReading } from '../../shared/liveScan'

type Handler = (...args: unknown[]) => unknown | Promise<unknown>
type Context = {
  id: string; ownerId: number; alive: () => boolean; draftId: string; twoSides: boolean
  upload: Handler; list: Handler; scopeHandler: Handler; scope: string
}
export interface CameraPhotoRequest { id: string; captureIds: string[]; contextId: string; clientId: string; proofIds?:string[] }
interface Receipt {
  request: CameraPhotoRequest; context: Context; digest: string; jobId?: string
  pending?: Promise<{ id: string; jobId: string }>
  result?: LabelSummary & { id: string; status: 'reading' | 'ready' | 'failed';best?:{name:string;salePrice:number} }
}

/** A phone can submit photos only to the exact sale enabled by its Windows owner. */
export class CameraCaptureInbox {
  private context?: Context
  private generation = 0
  private receipts = new Map<string, Receipt>()
  private scanner:LiveScanner
  constructor(private deps: {
    running: () => boolean
    normalize: (frame: Buffer) => Promise<string>
    handler: (name: string) => Handler | undefined
  }) {
    this.scanner=new LiveScanner({context:async id=>{
      const context=this.context
      if(!context||context.id!==id||!await this.available(context))throw Error('Đơn bán đã đổi hoặc chưa sẵn sàng')
      return {key:context,twoSides:context.twoSides}
    },read:async(image,id,mode)=>{
      const context=this.context,probe=this.deps.handler('scan:probe')
      if(!context||context.id!==id||!probe||!await this.available(context))throw Error('Cần cập nhật máy chủ để quét tự động')
      const normalized=await this.deps.normalize(image)
      if(!await this.available(context))throw Error('Đơn bán đã đổi')
      const result=await probe({draftId:context.draftId,image:normalized,mode}) as FrameReading
      if(!await this.available(context)||probe!==this.deps.handler('scan:probe'))throw Error('Dữ liệu đã đổi')
      return result
    },forget:async(ids,_contextId,finished)=>{
      const handler=this.deps.handler('scan:forgetProbes')
      if(handler)await handler({ids,release:finished===true})
    },commit:(images,request,current)=>this.photos(images,request,current)})
  }

  clear(): void { this.generation++; this.context = undefined; this.receipts.clear();this.scanner.clear() }
  resetScan(clientId:string,contextId:string,id:string,enabled=true):Promise<{id:string;jobId:string}|undefined>{return this.scanner.reset(clientId,contextId,id,enabled)}
  async scan(image:Buffer,request:LiveScanRequest):Promise<LiveScanReply&{result?:unknown}>{
    const reply=await this.scanner.scan(image,request)
    if(reply.receipt){const state=await this.state(request.clientId,reply.receipt.id) as {result:unknown};return {...reply,result:state.result}}
    return reply
  }

  async setContext(value: { ownerId: number; alive: () => boolean; draftId: unknown; twoSides: unknown; enabled: unknown }): Promise<{ contextId: string }> {
    const draftId = scanId(value.draftId)
    if (typeof value.twoSides !== 'boolean' || typeof value.enabled !== 'boolean') throw Error('Cài đặt camera không hợp lệ')
    const stamp = ++this.generation, previous = this.context
    this.context = undefined
    if (!value.enabled) {this.scanner.clear();return { contextId: '' }}
    const upload = this.deps.handler('scan:upload'), list = this.deps.handler('scan:list'), scopeHandler = this.deps.handler('settings:draftScope')
    if (!upload || !list || !scopeHandler) throw Error('Chưa kết nối dữ liệu bán hàng')
    const scope = await scopeHandler()
    if (typeof scope !== 'string' || stamp !== this.generation) throw Error('Đơn bán đã thay đổi. Thử lại.')
    const same = previous && previous.ownerId === value.ownerId && previous.draftId === draftId &&
      previous.twoSides === value.twoSides && previous.upload === upload && previous.list === list && previous.scope === scope
    if(!same)this.scanner.clear()
    this.context = same ? previous : { id: randomUUID(), ownerId: value.ownerId, alive: value.alive,
      draftId, twoSides: value.twoSides, upload, list, scopeHandler, scope }
    return { contextId: this.context.id }
  }

  private async available(context: Context): Promise<boolean> {
    const current = (): boolean => this.deps.running() && this.context === context && context.alive() &&
      this.deps.handler('scan:upload') === context.upload && this.deps.handler('scan:list') === context.list
    if (!current()) return false
    const scope = await context.scopeHandler()
    return current() && scope === context.scope
  }

  async photos(images: Buffer[], request: CameraPhotoRequest,stillCurrent=()=>true): Promise<{ id: string; jobId: string }> {
    const id = scanId(request.id), contextId = scanId(request.contextId)
    if (!request.clientId || ![1, 2].includes(images.length) || request.captureIds.length !== images.length || request.captureIds[0] !== id) throw Error('Lượt chụp không hợp lệ')
    const captureIds = request.captureIds.map(scanId)
    if (new Set(captureIds).size !== captureIds.length) throw Error('Hai mặt phải có mã ảnh riêng')
    const digest = createHash('sha256').update(JSON.stringify(captureIds))
    for (const image of images) digest.update(String(image.length) + ':').update(image)
    const hash = digest.digest('hex')
    let receipt = this.receipts.get(id)
    if (receipt && (receipt.request.clientId !== request.clientId || receipt.request.contextId !== contextId || receipt.digest !== hash)) throw Error('Ảnh gửi lại khác lượt chụp ban đầu')
    if (receipt?.pending) return receipt.pending
    if (receipt?.jobId) return { id, jobId: receipt.jobId }
    const context = this.context
    if (!context || context.id !== contextId) throw Error('Đơn bán đã đổi hoặc đang bận. Chụp lại cho đơn hiện tại.')
    if (images.length !== (context.twoSides ? 2 : 1)) throw Error('Số mặt không khớp cài đặt trên máy tính. Chụp lại tem.')
    if (!receipt) {
      if (this.receipts.size >= 200) throw Error('Đã nhận nhiều tem. Tắt rồi kết nối lại camera để tiếp tục.')
      receipt = { request: { ...request, captureIds }, context, digest: hash }
      this.receipts.set(id, receipt)
    }
    const entry = receipt
    const work = (async (): Promise<{ id: string; jobId: string }> => {
      if (!stillCurrent()||!await this.available(context)) throw Error('Đơn bán đang bận hoặc dữ liệu đã thay đổi. Thử lại trên máy tính.')
      const normalized: string[] = []
      for (const image of images) normalized.push(await this.deps.normalize(image))
      if (!stillCurrent()||!await this.available(context)) throw Error('Đơn bán đã đổi trong khi gửi. Giữ ảnh và kiểm tra lại trên máy tính.')
      const result = await context.upload({ draftId: context.draftId, images: normalized, captureIds,...(request.proofIds?{proofIds:request.proofIds}:{}) }) as { id: string }
      entry.jobId = scanId(result.id)
      return { id, jobId: entry.jobId }
    })()
    entry.pending = work
    try { return await work } finally { entry.pending = undefined }
  }

  async state(clientId: string, id?: string): Promise<unknown> {
    const context = this.context
    let ready = false
    try { ready = !!context && await this.available(context) } catch { /* changing database / maintenance */ }
    const receipt = id ? this.receipts.get(scanId(id)) : undefined
    let result = receipt?.request.clientId === clientId ? receipt.result : undefined
    if (receipt?.request.clientId === clientId && receipt.jobId && !result) {
      try {
        if (await receipt.context.scopeHandler() === receipt.context.scope) {
          const jobs = await receipt.context.list(receipt.context.draftId) as ScanJob[]
          const job = jobs.find(j => j.id === receipt.jobId)
          if (job) {
            const status = ['queued', 'processing', 'awaiting_back'].includes(job.status) ? 'reading' : job.status === 'failed' ? 'failed' : 'ready'
            const best=job.candidates?.find(c=>c.bestMatch)
            result = { id: receipt.request.id, status, ...labelSummary(job.fields),...(best?{best:{name:best.name,salePrice:best.salePrice}}:{}) }
            if (status !== 'reading') receipt.result = result
          }
        }
      } catch { /* retain receipt during temporary disconnects */ }
    }
    return { ready, contextId: ready ? context!.id : '', twoSides: context?.twoSides ?? true, result: result ?? null }
  }
}
