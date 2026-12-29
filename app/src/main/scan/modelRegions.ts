import { parseLabelText, scanText, nonModelToken } from '../../shared/scan'

export interface ModelWord { text:string;confidence:number;bbox:{x0:number;y0:number;x1:number;y1:number} }
export interface ModelRegion { words:ModelWord[]; seed:string; bbox:ModelWord['bbox']; invalid:boolean }
export const modelKey=(value:string):string=>scanText(value).replace(/ /g,'')
const generic=(s:string):boolean=>nonModelToken(s)||/\d[.,]\d{3}/.test(s)
const suffix=/^[-_.]?(?:C\d{1,3}|BLK|BLACK|BRN|BROWN|BLU|BLUE|RED|GRN|GREY|GRAY|PINK|CLR|GOLD|SILVER|[A-Z]{1,3}\d{1,3})$/i

/** Read only plausible model lines. Never turn prices, dates or materials into SKU seeds. */
export function modelRegions(lines:ModelWord[][],existing:string[]):ModelRegion[]{
  const regions:ModelRegion[]=[],known=new Set(existing.map(modelKey))
  for(const line of lines)for(let i=0;i<line.length;i++){
    const first=line[i],text=first.text.trim()
    if(generic(text)||!/^[-A-Z0-9§._/]+$/i.test(text)||!/[0-9]/.test(text)||text.length<4)continue
    if(!/[A-Z]/i.test(text)&&!/^\d{3,}[-_]?$/i.test(text))continue
    const parts=[first],next=line[i+1],h=first.bbox.y1-first.bbox.y0
    if(next&&suffix.test(next.text)&&next.bbox.x0>=first.bbox.x1&&next.bbox.x0-first.bbox.x1<=h*1.8&&
        Math.min(first.bbox.y1,next.bbox.y1)-Math.max(first.bbox.y0,next.bbox.y0)>h*.35)parts.push(next)
    if(!/[A-Z]/i.test(text)&&parts.length===1)continue
    const seed=parts.map(w=>w.text).join(' '),invalid=/[^A-Z0-9._/ -]/i.test(seed)
    if(!invalid&&known.has(modelKey(seed))&&parts.every(w=>w.confidence>=75))continue
    // Single digits/letter suffixes have meaning only as part of the prior seed.
    if(parts.length===1&&suffix.test(text))continue
    const bbox={x0:Math.min(...parts.map(w=>w.bbox.x0)),y0:Math.min(...parts.map(w=>w.bbox.y0)),x1:Math.max(...parts.map(w=>w.bbox.x1)),y1:Math.max(...parts.map(w=>w.bbox.y1))}
    if(regions.some(r=>Math.abs(r.bbox.x0-bbox.x0)<25&&Math.abs(r.bbox.y0-bbox.y0)<25))continue
    regions.push({words:parts,seed,bbox,invalid})
  }
  return regions.sort((a,b)=>Number(b.invalid)-Number(a.invalid)||Math.max(...b.words.map(w=>w.confidence))-Math.max(...a.words.map(w=>w.confidence))).slice(0,2)
}

export function readModel(text:string):string|null{
  const clean=text.trim().toUpperCase().replace(/\s+/g,' ')
  if(generic(clean)||!/^[A-Z0-9][A-Z0-9._/ -]{3,63}$/.test(clean))return null
  return parseLabelText(clean).modelCodes.find(code=>modelKey(code)===modelKey(clean))??null
}
/** Agreement compares punctuation only; O/0, S/5 and different colors remain different. */
export function confirmedModel(region:ModelRegion,reads:{text:string;confidence:number}[]):string|null{
  const candidates=reads.map(r=>({...r,code:readModel(r.text)})).filter(r=>r.code&&r.confidence>=65)
  if(new Set(candidates.map(r=>modelKey(r.code!))).size>1)return null
  for(const read of candidates){
    const agrees=candidates.filter(r=>modelKey(r.code!)===modelKey(read.code!))
    const primary=!region.invalid&&region.words.every(w=>w.confidence>=75)&&modelKey(region.seed)===modelKey(read.code!)
    if((primary||agrees.length>=2)&&Math.max(...agrees.map(r=>r.confidence))>=80)return read.code
  }
  return null
}
