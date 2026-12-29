import { labelBrandKey, labelCompanyKey, normalizeLabelFields, parseLabelText, productBarcode, scanText, type LabelFields, type ScanCandidate } from './scan'

export interface FrameReading { proofId:string; fields:LabelFields; engine:string; candidates:ScanCandidate[] }
export interface ScanProgress { phase:'front'|'back'|'complete'; hint:string; acceptedSide?:'front'|'back';waitingForFlip?:boolean }
const codes=(f:LabelFields):string[]=>{
  const barcode=f.barcodes.filter(productBarcode).map(b=>b.text)
  return [...new Set((barcode.length?barcode:f.trustedModelCodes??f.modelCodes).map(scanText))].sort()
}
const rawWords=(f:LabelFields):Set<string>=>new Set(scanText(f.rawText.split('[Đọc')[0]).split(' ').filter(w=>w.length>=3))

/** Two different requests must agree. A repeated front cannot become the back. */
export class StableLabelScan {
  phase:ScanProgress['phase']='front'
  front?:{reading:FrameReading;frameId:string}
  back?:{reading:FrameReading;frameId:string}
  private signature=''
  private count=0
  private lastId=''
  release():void{this.front=undefined;this.back=undefined;this.signature='';this.count=0}
  private stable(signature:string,frameId:string,required=2):boolean {
    if(frameId===this.lastId)return false
    this.lastId=frameId;this.count=this.signature===signature?this.count+1:1;this.signature=signature
    return this.count>=required
  }
  offer(reading:FrameReading,frameId:string,twoSides=true):ScanProgress {
    if(this.phase==='complete')return {phase:'complete',hint:'Đã quét xong. Quét món tiếp theo khi sẵn sàng.'}
    const f=normalizeLabelFields(reading.fields),companies=f.companies.map(labelCompanyKey).sort()
    if(this.phase==='front'){
      const priceVerified=f.labelPrice!==null&&f.priceEvidence?.some(p=>p.value===f.labelPrice&&p.confirmations>=2)
      const visible=[...rawWords(f)].filter(w=>/^[A-Z]{3,}$/.test(w)).sort()
      const textIdentity=(f.primaryConfidence??0)>=65&&visible.length>=4?'text:'+visible.join('|'):''
      const identity=companies.join('|')||codes(f).join('|')||f.brands.map(labelBrandKey).sort().join('|')||textIdentity
      if(!identity){this.count=0;return {phase:'front',hint:'Đưa rõ tên công ty, hiệu hoặc mã trên mặt giá vào khung.'}}
      if(f.labelPrice===null||!priceVerified&&(f.priceConfidence??0)<70){this.count=0;return {phase:'front',hint:'Giữ rõ vùng giá trong khung, tránh lóa.'}}
      if(!this.stable(identity+':'+f.labelPrice,frameId,priceVerified?2:3))return {phase:'front',hint:'Đã đọc được mặt trước. Giữ yên thêm một chút…'}
      this.front={reading:{...reading,fields:f},frameId};this.phase=twoSides?'back':'complete';this.count=0;this.signature=''
      return {phase:this.phase,acceptedSide:'front',hint:twoSides?'Đã đọc mặt trước. Lật tem để quét mặt sau.':'Đã quét xong. Xác nhận sản phẩm trên máy tính.'}
    }
    const front=this.front!.reading.fields
    if(f.primaryConfidence!==undefined&&f.primaryConfidence<55&&!companies.length&&!codes(f).length&&!f.brands.length){
      this.count=0;return {phase:'back',hint:'Mặt sau còn mờ. Giữ yên và đưa rõ phần chữ vào khung.'}
    }
    if(companies.length&&front.companies.length&&!companies.some(c=>front.companies.map(labelCompanyKey).includes(c))){this.count=0;return {phase:'back',hint:'Công ty khác mặt trước. Đưa mặt sau của đúng tem vào khung.'}}
    if(f.labelPrice!==null&&f.labelPrice!==front.labelPrice){this.count=0;return {phase:'back',hint:'Giá hai mặt chưa khớp. Giữ tem rõ hơn để đọc lại.'}}
    const frontFacts=new Set([...codes(front),...front.brands.map(labelBrandKey),...(front.materials??[])])
    const identifiers=[...codes(f),...f.brands.map(labelBrandKey),...(f.materials??[])]
    const a=rawWords(front),b=rawWords(f),shared=[...a].filter(w=>b.has(w)).length
    const similarity=shared/Math.max(1,new Set([...a,...b]).size)
    const primaryFacts=(fields:LabelFields):string[]=>{
      const primary=parseLabelText(fields.rawText.split('[Đọc')[0],fields.barcodes)
      return [...codes(primary),...primary.brands.map(labelBrandKey),...(primary.materials??[])]
    }
    const oldPrimary=new Set(primaryFacts(front))
    // Switching OCR passes can discover an optional fact on the SAME face.
    // Similar primary text needs a new primary fact, not just a new crop result.
    if(similarity>=.85&&!primaryFacts(f).some(v=>!oldPrimary.has(v))){this.count=0;return {phase:'back',hint:'Lật tem sang mặt sau; app vẫn đang thấy mặt trước.',waitingForFlip:true}}
    const different=identifiers.some(v=>!frontFacts.has(v))||b.size>=6&&similarity<.65
    if(!different){this.count=0;const waiting=b.size>=3&&similarity>=.65;return {phase:'back',hint:waiting?'Lật tem sang mặt sau; app vẫn đang thấy mặt trước.':'Giữ rõ mặt sau trong khung để đọc thêm thông tin.',waitingForFlip:waiting}}
    const signature=codes(f).length?'code:'+codes(f).join('|'):'facts:'+companies.join('|')+':'+f.brands.map(labelBrandKey).sort().join('|')+':'+(f.materials??[]).join('|')+':'+(identifiers.length?'':scanText(f.rawText).split(' ').slice(0,12).join(' '))
    if(!this.stable(signature,frameId))return {phase:'back',hint:'Đã đọc được mặt sau. Giữ yên thêm một chút…'}
    this.back={reading:{...reading,fields:f},frameId};this.phase='complete'
    return {phase:'complete',acceptedSide:'back',hint:'Đã quét xong. Xác nhận sản phẩm trên máy tính.'}
  }
}
