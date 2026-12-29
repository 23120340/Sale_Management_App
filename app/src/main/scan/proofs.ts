import { createHash, randomUUID } from 'node:crypto'
import { normalizeLabelFields, type LabelFields } from '../../shared/scan'

interface Proof { draft:string; scope:string; hash:string; fields:LabelFields; engine:string; expires:number }
/** Server-owned readings, bound to the exact normalized pixels and data scope. */
export class ScanProofs {
  private values=new Map<string,Proof>()
  constructor(private now=Date.now){setInterval(()=>{for(const [id,p] of this.values)if(p.expires<this.now())this.values.delete(id)},30_000).unref()}
  forget(ids:string[]):void{for(const id of ids)this.values.delete(id)}
  get size():number{return this.values.size}
  put(draft:string,scope:string,image:Buffer,fields:LabelFields,engine:string):string {
    for(const [id,p] of this.values)if(p.expires<this.now())this.values.delete(id)
    if(this.values.size>=64)this.values.delete(this.values.keys().next().value!)
    const id=randomUUID();this.values.set(id,{draft,scope,hash:createHash('sha256').update(image).digest('hex'),fields:structuredClone(normalizeLabelFields(fields)),engine,expires:this.now()+10*60_000})
    return id
  }
  get(id:string,draft:string,scope:string,image:Buffer):Proof {
    const p=this.values.get(id)
    if(!p||p.expires<this.now()||p.draft!==draft||p.scope!==scope||p.hash!==createHash('sha256').update(image).digest('hex'))throw Error('Lượt đọc đã đổi hoặc hết hạn. Quét lại tem.')
    return structuredClone(p)
  }
}
