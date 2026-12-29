import sharp from 'sharp'
import { createWorker, PSM, type Worker as OcrWorker } from 'tesseract.js'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { readFileSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseLabelText, mergeLabelSides, scanText, type LabelFields } from '../../shared/scan'
import { assertVisibleLabelImage } from './imageQuality'
import { productBarcode } from '../../shared/scan'
import { modelRegions, confirmedModel, modelKey, readModel } from './modelRegions'
import { barcodeMask } from './barcodeMask'
sharp.cache(false)

const localRequire = createRequire(__filename)
let ocr: OcrWorker | undefined
let initialization:Promise<void>|undefined
let barcodeReady = false
export type RecognitionMode = 'full' | 'front' | 'back' | 'front-full' | 'back-full'
const imageOptions = { limitInputPixels: 20000000, failOn: 'warning' as const }
type OcrPage = Awaited<ReturnType<OcrWorker['recognize']>>['data']
interface ReadWord { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number }; symbols?:{text:string;confidence?:number;bbox:{x0:number;y0:number;x1:number;y1:number}}[];currencyContext?:boolean }
function words(page: OcrPage): ReadWord[] {
  return page.blocks?.flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words))) ?? []
}
async function readText(image: Buffer, mode = PSM.SPARSE_TEXT, numeric = false): Promise<OcrPage> {
  await ocr!.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: numeric ? '0123456789.,' : '', user_defined_dpi:'300' })
  try { return (await ocr!.recognize(image, {}, { text: true, blocks: true })).data }
  finally { await ocr!.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, tessedit_char_whitelist: '' }) }
}
function readingScore(page: OcrPage): number {
  const useful = words(page).filter(w => w.confidence >= 55 && /[a-zA-ZÀ-ỹ]{3}/.test(w.text))
  const fields = parseLabelText(page.text)
  return page.confidence + Math.min(40, useful.length * 2) + (fields.companies.length ? 30 : 0) + (fields.labelPrice !== null ? 20 : 0)
}
function amountValue(text:string,currencyContext=false):number|null{
  const parsed=parseLabelText(text).labelPrice
  if(parsed!==null)return parsed
  const bare=text.trim().replace(/[ \t]/g,'')
  return currencyContext&&/^\d{5,10}$/.test(bare)&&Number(bare)<=1000000000?Number(bare):null
}
function amountConfidence(page:OcrPage,value:number,currencyContext=false,focused=false):number{
  const amounts=words(page).filter(w=>amountValue(w.text,currencyContext)===value)
  return amounts.length?Math.max(...amounts.map(w=>{
    const digits=w.symbols?.filter(s=>/^\d$/.test(s.text))??[]
    // Only a focused monetary crop may use character confidence. The full-page
    // word score remains unchanged, so a missing leading digit cannot get a
    // high-confidence layout vote from the remaining clear glyphs.
    const symbolScore=focused&&digits.length===String(value).length?Math.min(...digits.map(s=>s.confidence??0)):0
    return Math.max(w.confidence,symbolScore)
  })):page.confidence
}
function priceVote(page:OcrPage,currencyContext=false,focused=false):{value:number;confidence:number}|null {
  const value=amountValue(page.text,currencyContext)
  if(value===null)return null
  const confidence=amountConfidence(page,value,currencyContext,focused)
  return confidence>=55?{value,confidence}:null
}
async function cleanPriceBorder(input:Buffer):Promise<Buffer>{
  const {data,info}=await sharp(input).grayscale().raw().toBuffer({resolveWithObject:true})
  const sorted=Uint8Array.from(data).sort(),dark=Math.min(80,sorted[Math.floor(sorted.length*.65)]*.5)
  let cut=0,bottom=info.height
  while(bottom>info.height*.82){
    let count=0;for(let x=0;x<info.width;x++)if(data[(bottom-1)*info.width+x]<dark)count++
    if(count<info.width*.7)break
    bottom--
  }
  // A dark card/table edge crosses the entire crop, including both margins.
  // Remove only that leading edge; a printed digit has space above/below it.
  for(let x=0;x<Math.floor(info.width*.4);x++){
    let count=0;for(let y=0;y<info.height;y++)if(data[y*info.width+x]<dark)count++
    if(count>info.height*.85&&data[x]<dark&&data[(info.height-1)*info.width+x]<dark)cut=x+1
  }
  return cut||bottom!==info.height?sharp(input).extract({left:cut,top:0,width:info.width-cut,height:bottom}).png({compressionLevel:1}).toBuffer():input
}

async function labelCrop(input: Buffer): Promise<Buffer> {
  const originalMeta=await sharp(input,imageOptions).metadata()
  // The phone normalizer has already oriented most frames. Calling toBuffer()
  // on a JPEG here used Sharp's default JPEG80 and lost tiny model characters.
  const rotated=!originalMeta.orientation||originalMeta.orientation===1?input:
    await sharp(input,imageOptions).rotate().png({compressionLevel:1}).toBuffer()
  const meta=rotated===input?originalMeta:await sharp(rotated,imageOptions).metadata()
  const { data, info } = await sharp(rotated, imageOptions).resize({ width: 320 }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const seen = new Uint8Array(info.width * info.height)
  const luminance=new Uint32Array(256);let neutralCount=0
  for(let i=0;i<seen.length;i++){
    const at=i*info.channels,lo=Math.min(data[at],data[at+1],data[at+2]),hi=Math.max(data[at],data[at+1],data[at+2])
    if(hi-lo<65){luminance[lo]++;neutralCount++}
  }
  let cumulative=0,whiteLevel=160
  for(let value=0;value<256;value++){cumulative+=luminance[value];if(cumulative>=neutralCount*.98){whiteLevel=value;break}}
  const threshold=Math.max(50,Math.min(105,whiteLevel*.65))
  let best: number[] = []
  const white = (i: number): boolean => {
    const a = i * info.channels, r = data[a], g = data[a + 1], b = data[a + 2]
    return Math.min(r, g, b) > threshold && Math.max(r, g, b) - Math.min(r, g, b) < 65
  }
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !white(start)) continue
    const queue = [start]; seen[start] = 1
    for (let at = 0; at < queue.length; at++) {
      const i = queue[at], x = i % info.width
      for (const n of [x > 0 ? i - 1 : -1, x < info.width - 1 ? i + 1 : -1, i - info.width, i + info.width]) {
        if (n >= 0 && n < seen.length && !seen[n] && white(n)) { seen[n] = 1; queue.push(n) }
      }
    }
    if (queue.length > best.length) best = queue
  }
  let pipeline = sharp(rotated, imageOptions)
  let angle = 0
  if (best.length > seen.length * 0.025) {
    let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0
    for (const i of best) { x0 = Math.min(x0, i % info.width); x1 = Math.max(x1, i % info.width); y0 = Math.min(y0, Math.floor(i / info.width)); y1 = Math.max(y1, Math.floor(i / info.width)) }
    const edge=new Map<number,number>()
    for(const i of best){const x=i%info.width,y=Math.floor(i/info.width);if(x>x0+(x1-x0)*.2&&x<x1-(x1-x0)*.2)edge.set(x,Math.max(edge.get(x)??0,y))}
    let sx=0,sy=0,xx=0,xy=0
    for(const [x,y] of edge){sx+=x;sy+=y;xx+=x*x;xy+=x*y}
    const count=edge.size,denominator=count*xx-sx*sx
    angle=denominator>0?Math.atan((count*xy-sx*sy)/denominator)*180/Math.PI:0
    if (Math.abs(angle) > 15) angle = 0
    const scale = meta.width! / info.width, padX = Math.max(10,(x1-x0)*.3),padY=Math.max(10,(y1-y0)*.12)
    const left = Math.max(0, Math.floor((x0 - padX) * scale)), top = Math.max(0, Math.floor((y0 - padY) * scale))
    const right = Math.min(meta.width!, Math.ceil((x1 + padX) * scale)), bottom = Math.min(meta.height!, Math.ceil((y1 + padY) * scale))
    if (right > left && bottom > top) pipeline = pipeline.extract({ left, top, width: right - left, height: bottom - top })
  }
  const {data:cropped,info:cropInfo}=await pipeline.raw().toBuffer({resolveWithObject:true})
  return sharp(cropped,{raw:cropInfo}).rotate(-angle,{background:'#ffffff'}).resize({ width: 1800 }).grayscale().png({compressionLevel:1}).toBuffer()
}

function initializeOcr():Promise<void>{
  if(initialization)return initialization
  if(ocr)return Promise.resolve()
  initialization=(async()=>{
    // Combine bundled files in a private temporary directory. Language-object loading in
    // upstream v7 initializes with the binary as a language name, so use its local-path API.
    const models = mkdtempSync(join(tmpdir(), 'sale-ocr-models-'))
    try {
      for (const code of ['eng', 'vie']) {
        const data = localRequire('@tesseract.js-data/' + code) as { langPath: string }
        writeFileSync(join(models, code + '.traineddata.gz'), readFileSync(data.langPath.replace('4.0.0', '4.0.0_best_int') + '/' + code + '.traineddata.gz'))
      }
      ocr = await createWorker('eng+vie', 1, { langPath: models, cacheMethod: 'none', gzip: true,
        errorHandler: () => {},
        workerPath: localRequire.resolve('tesseract.js/src/worker-script/node/index.js'),
        corePath: dirname(localRequire.resolve('tesseract.js-core/package.json')) })
    } finally {
      for (const code of ['eng', 'vie']) if(existsSync(join(models,code+'.traineddata.gz')))unlinkSync(join(models, code + '.traineddata.gz'))
      rmdirSync(models)
    }
    await ocr.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT })
  })().finally(()=>{initialization=undefined})
  return initialization
}

export async function recognizeLabel(input: Buffer, mode: RecognitionMode = 'full'): Promise<{ fields: LabelFields; image: Buffer; engine: string }> {
  if (input.length > 8 * 1024 * 1024 || input.length < 16) throw Error('Ảnh phải nhỏ hơn 8 MB')
  const meta = await sharp(input, imageOptions).metadata()
  if (!['jpeg', 'png'].includes(meta.format ?? '') || !meta.width || !meta.height) throw Error('Chọn ảnh JPEG hoặc PNG')
  await assertVisibleLabelImage(input)
  const prepared=await Promise.all([labelCrop(input),initializeOcr()])
  let crop = prepared[0]
  if (!barcodeReady) {
    prepareZXingModule({ overrides: { wasmBinary: readFileSync(localRequire.resolve('zxing-wasm/reader/zxing_reader.wasm')) } })
    barcodeReady = true
  }
  const located=await readBarcodes(crop,{tryHarder:true,maxNumberOfSymbols:4})
  const barcodes = [...located,...await readBarcodes(input,{tryHarder:true,maxNumberOfSymbols:4})]
    .filter(b=>b.isValid&&b.text.length<=1024).map(b=>({text:b.text,format:b.format})).filter((b,i,a)=>a.findIndex(v=>v.text===b.text&&v.format===b.format)===i)
  const cropSize=await sharp(crop).metadata(),mask=barcodeMask(cropSize.width!,cropSize.height!,located)
  let textCrop=mask?await sharp(crop).composite([{input:mask}]).png({compressionLevel:1}).toBuffer():crop
  let primary = await readText(textCrop)
  let first = parseLabelText(primary.text)
  const face=mode.startsWith('front')?'front':mode.startsWith('back')?'back':'full',thorough=mode==='full'||mode.endsWith('-full')
  const weak=(primary.confidence<55||words(primary).filter(w=>w.confidence>=60).length<3)&&!first.companies.length&&!first.brands.length&&first.labelPrice===null
  if(weak||mode==='front-full'&&first.labelPrice===null){
    // A hanging strip/reflection can be brighter than an underexposed label.
    // Read the uncropped photo before trying expensive angle guesses on a bad crop.
    const whole=await sharp(input,imageOptions).rotate().resize({width:1800,height:2400,fit:'inside'}).grayscale().normalize().png({compressionLevel:1}).toBuffer()
    const read=await readText(whole)
    if(readingScore(read)>readingScore(primary)+8){crop=whole;textCrop=whole;primary=read;first=parseLabelText(read.text)}
  }
  if ((primary.confidence < 55 || words(primary).filter(w => w.confidence >= 60).length < 3) &&
      !first.companies.length && !first.brands.length && first.labelPrice === null) {
    const original = crop,textOriginal=textCrop
    for (const angle of [90, 270, 180]) {
      const rotated = await sharp(textOriginal).rotate(angle, { background: '#ffffff' }).png({compressionLevel:1}).toBuffer()
      const read = await readText(rotated)
      if (readingScore(read) > readingScore(primary) + 8) { textCrop=rotated;crop=await sharp(original).rotate(angle,{background:'#ffffff'}).png({compressionLevel:1}).toBuffer();primary = read }
    }
  }
  const pages = [primary]
  // During a live scan the front needs a reliable price/identity; the back supplies
  // brand, material and code. Missing price on the back is normal, not a reason
  // to run another whole-page pass on every video frame.
  const primaryFields = parseLabelText(primary.text, barcodes)
  const identity = primaryFields.companies.length || primaryFields.brands.length || primaryFields.modelCodes.length || barcodes.some(productBarcode)
  const needLayout = mode === 'full'
    ? primaryFields.labelPrice === null || !primaryFields.modelCodes.length
    : face === 'front' ? primaryFields.labelPrice === null || !identity || thorough&&!primaryFields.modelCodes.length
    : primary.confidence < 55 || (thorough? !primaryFields.brands.length||!primaryFields.materials?.length||!primaryFields.modelCodes.length:!primaryFields.brands.length&&!primaryFields.materials?.length&&!primaryFields.modelCodes.length&&!barcodes.some(productBarcode))
  if (needLayout) pages.push(await readText(textCrop, PSM.AUTO))
  const full = pages.filter(p => p.confidence >= 35).map(p => parseLabelText(p.text.slice(0, 16000), barcodes))
  const fields = mergeLabelSides(full.length ? full : [parseLabelText(primary.text.slice(0,16000), barcodes)])
  fields.primaryConfidence=primary.confidence
  fields.trustedModelCodes=[]
  const barcodeKeys=barcodes.filter(productBarcode).map(b=>modelKey(b.text))
  for(const code of fields.modelCodes){
    const key=modelKey(code),supporting=pages.filter(page=>page.blocks?.some(block=>block.paragraphs.some(p=>p.lines.some(line=>{
      const exactWord=line.words.some(w=>w.confidence>=75&&readModel(w.text)!==null&&modelKey(w.text)===key)
      const fullLine=line.words.every(w=>w.confidence>=75)&&readModel(line.text)!==null&&modelKey(line.text)===key
      return exactWord||fullLine
    }))))
    if(barcodeKeys.some(b=>b.endsWith(key))||supporting.length>=(barcodeKeys.length?2:1))fields.trustedModelCodes.push(code)
  }
  const votes:{value:number;confidence:number;source:string}[]=[]
  const vote=(page:OcrPage,source:string,currencyContext=false,focused=false):void=>{const v=priceVote(page,currencyContext,focused);if(v)votes.push({...v,source})}
  pages.forEach((page,i)=>vote(page,'layout-'+i))
  fields.rawText = pages.map(p => p.text).join('\n[Đọc bố cục bổ sung]\n').slice(0, 24000)
  const dimensions = await sharp(crop).metadata()
  if(!barcodes.some(productBarcode)){
    const lines=pages.flatMap(p=>p.blocks?.flatMap(b=>b.paragraphs.flatMap(v=>v.lines.map(line=>line.words)))??[])
    for(const region of modelRegions(lines,fields.modelCodes)){
      // Company/price already identify this face. Re-reading an already complete
      // optional model here can introduce a worse alternative and wastes frames.
      if(face==='front'&&fields.labelPrice!==null&&identity&&!region.invalid&&fields.modelCodes.some(c=>modelKey(c)===modelKey(region.seed)))continue
      const b=region.bbox,pad=15,left=Math.max(0,b.x0-pad),top=Math.max(0,b.y0-pad)
      const width=Math.min(dimensions.width!-left,b.x1+pad-left),height=Math.min(dimensions.height!-top,b.y1+pad-top)
      if(width<30||height<15)continue
      const image=await sharp(textCrop).extract({left,top,width,height}).resize({width:900})
        .extend({left:24,right:24,top:24,bottom:24,background:'#ffffff'}).png({compressionLevel:1}).toBuffer()
      const reads=[await readText(image,PSM.SINGLE_LINE)]
      if(!confirmedModel(region,reads))reads.push(await readText(await sharp(image).normalize().threshold(145).png({compressionLevel:1}).toBuffer(),PSM.SINGLE_LINE))
      const confirmed=confirmedModel(region,reads)
      fields.rawText+='\n[Đọc riêng dòng mã]\n'+reads.map(r=>r.text).join('\n')
      if(region.invalid){
        // A regex substring of an unreadable word is not a complete model.
        const fragments=parseLabelText(region.seed).modelCodes.map(modelKey)
        fields.modelCodes=fields.modelCodes.filter(code=>!fragments.includes(modelKey(code)))
        fields.trustedModelCodes=fields.trustedModelCodes.filter(code=>!fragments.includes(modelKey(code)))
      }
      if(confirmed){
        const key=modelKey(confirmed)
        const fragments=parseLabelText(region.seed).modelCodes.map(modelKey)
        fields.modelCodes=fields.modelCodes.filter(code=>!fragments.includes(modelKey(code))||!key.startsWith(modelKey(code))||modelKey(code)===key)
        fields.trustedModelCodes=fields.trustedModelCodes.filter(code=>!fragments.includes(modelKey(code))||!key.startsWith(modelKey(code))||modelKey(code)===key)
        fields.modelCodes=[...new Set([...fields.modelCodes,confirmed])]
        fields.trustedModelCodes=[...new Set([...fields.trustedModelCodes,confirmed])]
      }else fields.warnings.push('Dòng mã chưa đọc thống nhất; đối chiếu tem nếu cần phân biệt mẫu')
    }
  }
  // Barcode strokes can destroy recognition of the nearby brand/material line.
  // Read a separate text column and merge only its optional facts, not a clipped price/model.
  if (primary.text.trim().length > 15 && (!fields.materials?.length || !fields.brands.length) &&
      (face !== 'front' || thorough || !identity || fields.labelPrice === null)) {
    const left = await sharp(textCrop).extract({ left: 0, top: 0, width: Math.floor(dimensions.width! * .52), height: dimensions.height! }).png({compressionLevel:1}).toBuffer()
    const read = await readText(left)
    vote(read,'text-column')
    if (read.confidence >= 50) {
      const extra = parseLabelText(read.text)
      fields.companies = [...new Set([...fields.companies, ...extra.companies])]
      if (!fields.brands.length) fields.brands = extra.brands
      fields.materials = [...new Set([...(fields.materials ?? []), ...(extra.materials ?? [])])]
      fields.rawText += '\n[Đọc riêng vùng chữ]\n' + read.text
    }
  }
  // Tesseract often splits "480. 000 VNĐ" into separate words. Rebuild only
  // visible thousands groups on the same OCR line, retaining their exact boxes.
  const joinedAmounts = pages.flatMap(page => page.blocks?.flatMap(block => block.paragraphs.flatMap(p => p.lines.flatMap(line => {
    const text=line.words.map(w=>w.text).join(' '),result:ReturnType<typeof words>=[]
    for(const match of text.matchAll(/\b\d{1,3}(?:[.,][ \t]*\d{3}|[ \t]+\d{3}){1,2}\b/g)){
      if(parseLabelText(text).labelPrice!==Number(match[0].replace(/[., \t]/g,'')))continue
      let offset=0
      const parts=line.words.filter(w=>{const start=offset;offset+=w.text.length+1;return start<match.index!+match[0].length&&offset-1>match.index!})
      if(parts.length<2)continue
      result.push({text:match[0].replace(/[ \t]/g,''),currencyContext:true,confidence:Math.min(...parts.map(w=>w.confidence)),bbox:{x0:Math.min(...parts.map(w=>w.bbox.x0)),y0:Math.min(...parts.map(w=>w.bbox.y0)),x1:Math.max(...parts.map(w=>w.bbox.x1)),y1:Math.max(...parts.map(w=>w.bbox.y1))},symbols:parts.flatMap(w=>w.symbols)})
    }
    return result
  })))??[])
  const contextualWords=pages.flatMap(page=>page.blocks?.flatMap(block=>block.paragraphs.flatMap(p=>p.lines.flatMap(line=>{
    const value=parseLabelText(line.text).labelPrice
    return line.words.map(w=>({...w,currencyContext:value!==null&&amountValue(w.text,true)===value}))
  })))??[])
  const numericWords = [...joinedAmounts,...contextualWords].filter(w => /\d/.test(w.text) &&
    (parseLabelText(w.text).labelPrice!==null||w.currencyContext===true))
    .sort((a,b) => Number(parseLabelText(b.text).labelPrice !== null)-Number(parseLabelText(a.text).labelPrice !== null) || (b.bbox.y1-b.bbox.y0)-(a.bbox.y1-a.bbox.y0))
    .filter((w,i,all) => all.findIndex(v => Math.abs(v.bbox.x0-w.bbox.x0)<25 && Math.abs(v.bbox.y0-w.bbox.y0)<25)===i).slice(0,4)
  const verified: { value: number; confidence: number; confirmations: number }[] = []
  for (const word of numericWords) {
    // Stop probing model/address numbers once the monetary region has two
    // agreeing reads. Whole-page disagreements are still checked below.
    if (!thorough && verified.length && parseLabelText(word.text).labelPrice===null) continue
    const glyphs=word.symbols?.filter(s=>/^[0-9.,]$/.test(s.text))??[]
    // A superscript currency mark must not enlarge the price crop into nearby QR noise.
    const b=glyphs.length>=3?{x0:Math.min(...glyphs.map(s=>s.bbox.x0)),y0:Math.min(...glyphs.map(s=>s.bbox.y0)),x1:Math.max(...glyphs.map(s=>s.bbox.x1)),y1:Math.max(...glyphs.map(s=>s.bbox.y1))}:word.bbox
    const pad = Math.max(16, Math.min(25,Math.round((b.y1-b.y0)*.12)))
    const left = Math.max(0,b.x0-pad), top = Math.max(0,b.y0-pad)
    const width = Math.min(dimensions.width!-left,b.x1+pad-left), height = Math.min(dimensions.height!-top,b.y1-b.y0+pad*2)
    if(width<20||height<10)continue
    const region = await sharp(textCrop).extract({left,top,width,height}).resize({width:900}).extend({left:20,right:20,top:20,bottom:20,background:'#ffffff'}).png({compressionLevel:1}).toBuffer()
    const a = await readText(region,PSM.SINGLE_LINE,true)
    // Compare a tight crop with a wider left margin, so a missed leading digit
    // can disagree instead of being repeated by two treatments of a clipped ROI.
    const wideLeft=Math.max(0,Math.floor(b.x0-Math.max(pad,(b.y1-b.y0)*.8)))
    const wide=wideLeft===left?region:await sharp(textCrop).extract({left:wideLeft,top,width:Math.min(dimensions.width!-wideLeft,b.x1+pad-wideLeft),height}).resize({width:900}).extend({left:20,right:20,top:20,bottom:20,background:'#ffffff'}).png({compressionLevel:1}).toBuffer()
    const binary = await sharp(wide).normalize().threshold(140).png({compressionLevel:1}).toBuffer()
    const bRead = await readText(binary,PSM.SINGLE_LINE,true)
    const currencyContext=word.currencyContext===true||parseLabelText(word.text).labelPrice!==null
    vote(a,'digits-'+numericWords.indexOf(word)+'-original',currencyContext,true);vote(bRead,'digits-'+numericWords.indexOf(word)+'-binary',currencyContext,true)
    const aPrice = amountValue(a.text,currencyContext), bPrice = amountValue(bRead.text,currencyContext)
    fields.rawText += '\n[Đọc riêng vùng giá]\n' + a.text + '\n' + bRead.text
    const aConfidence=aPrice===null?0:amountConfidence(a,aPrice,currencyContext,true),bConfidence=bPrice===null?0:amountConfidence(bRead,bPrice,currencyContext,true)
    if(aPrice!==null&&aPrice===bPrice&&Math.min(aConfidence,bConfidence)>=65)verified.push({value:aPrice,confidence:Math.min(aConfidence,bConfidence),confirmations:2})
    else {
      const extra=await readText(binary,PSM.SINGLE_LINE)
      vote(extra,'digits-'+numericWords.indexOf(word)+'-binary',currencyContext,true);fields.rawText+='\n'+extra.text
    }
  }
  // QR noise can hide the first digits while the currency suffix remains visible.
  // Isolate that line and compare two brightness treatments, retaining the unit.
  if (!verified.length && fields.labelPrice === null) {
    // These aliases locate a crop only. The amount still has to be read from
    // pixels and agree; an OCR "VNE/VNEL" never supplies missing money digits.
    const currencyWords = pages.flatMap(words).filter(w => /VN(?:D|E|F|EL)$/.test(scanText(w.text).replace(/ /g,'')))
      .filter((w,i,all) => all.findIndex(v => Math.abs(v.bbox.x0-w.bbox.x0)<25 && Math.abs(v.bbox.y0-w.bbox.y0)<25)===i).slice(0,2)
    for (const word of currencyWords) {
      const b=word.bbox, h=b.y1-b.y0, pad=Math.max(10,Math.round(h*.14))
      const nearby=pages.flatMap(words).filter(w=>/\d/.test(w.text)&&w.bbox.x1<=b.x1&&b.x0-w.bbox.x1<Math.max(h,w.bbox.y1-w.bbox.y0)*14&&Math.abs((w.bbox.y0+w.bbox.y1-b.y0-b.y1)/2)<Math.max(h,w.bbox.y1-w.bbox.y0)*.65)
      const left=Math.max(0,Math.floor(Math.min(b.x0-h*(/^VN(?:D|E|F|EL)$/.test(scanText(word.text))?12:6),...nearby.map(w=>w.bbox.x0-pad)))),top=Math.max(0,Math.min(b.y0-pad,...nearby.map(w=>w.bbox.y0-pad)))
      const width=Math.min(dimensions.width!-left,b.x1+pad-left),height=Math.min(dimensions.height!-top,Math.max(b.y1+pad,...nearby.map(w=>w.bbox.y1+pad))-top)
      if(width<20||height<10)continue
      const region=await cleanPriceBorder(await sharp(textCrop).extract({left,top,width,height}).resize({width:900}).png({compressionLevel:1}).toBuffer())
      const border={left:30,right:30,top:30,bottom:30,background:'#ffffff'}
      const a=await readText(await sharp(region).extend(border).png({compressionLevel:1}).toBuffer(),PSM.SINGLE_LINE)
      const bRead=await readText(await sharp(region).linear(2,60).extend(border).png({compressionLevel:1}).toBuffer(),PSM.SINGLE_LINE)
      const aPrice=parseLabelText(a.text).labelPrice,bPrice=parseLabelText(bRead.text).labelPrice
      fields.rawText+='\n[Đọc dòng có đơn vị tiền]\n'+a.text+'\n'+bRead.text
      const reads=[a,bRead]
      vote(a,'currency-'+currencyWords.indexOf(word)+'-original');vote(bRead,'currency-'+currencyWords.indexOf(word)+'-bright')
      if(aPrice===null||aPrice!==bPrice||Math.min(a.confidence,bRead.confidence)<55){
        const extra=await readText(await sharp(region).linear(1.6,80).extend(border).png({compressionLevel:1}).toBuffer(),PSM.SINGLE_LINE)
        reads.push(extra);fields.rawText+='\n'+extra.text
        vote(extra,'currency-'+currencyWords.indexOf(word)+'-extra')
      }
      if(reads.filter(r=>priceVote(r)).length<2){
        // A currency region can have stray QR strokes before the digits. Read
        // the actual pixels again with a numeric alphabet, never add zeros or
        // substitute a catalog price for an unreadable amount.
        for(const [i,version] of [region,await sharp(region).linear(2,60).png({compressionLevel:1}).toBuffer()].entries()){
          const extra=await readText(await sharp(version).extend(border).png({compressionLevel:1}).toBuffer(),PSM.SINGLE_LINE,true)
          reads.push(extra);vote(extra,'currency-'+currencyWords.indexOf(word)+'-numeric-'+i);fields.rawText+='\n'+extra.text
        }
      }
      const values=reads.map(r=>({value:parseLabelText(r.text).labelPrice,confidence:r.confidence})).filter(r=>r.value!==null&&r.confidence>=55)
      for(const value of new Set(values.map(r=>r.value))){const agreeing=values.filter(r=>r.value===value);if(agreeing.length>=2)verified.push({value:value!,confidence:Math.min(...agreeing.map(r=>r.confidence)),confirmations:agreeing.length})}
    }
  }
  // A high-confidence focused reread may correct the full-layout read of the
  // *same* monetary word. Distinct visible price regions still remain a conflict.
  const focused=verified.filter(v=>v.confidence>=90),focusedPrices=[...new Set(focused.map(v=>v.value))]
  if(focusedPrices.length===1&&numericWords.filter(w=>parseLabelText(w.text).labelPrice!==null).length<=1){
    const value=focusedPrices[0],confidence=Math.max(...focused.map(v=>v.confidence))
    if(votes.filter(v=>v.value!==value).every(v=>v.confidence<confidence)){
      for(let i=votes.length-1;i>=0;i--)if(votes[i].value!==value)votes.splice(i,1)
    }
  }
  for(const value of new Set(votes.map(v=>v.value))){
    const agreeing=votes.filter(v=>v.value===value)
    const confirmations=new Set(agreeing.map(v=>v.source)).size
    if(confirmations>=2)verified.push({value,confidence:Math.min(...agreeing.map(v=>v.confidence)),confirmations})
  }
  const prices = [...new Set(verified.map(p=>p.value))]
  if(prices.length){fields.labelPrice=prices.length===1?prices[0]:null;fields.priceEvidence=verified}
  if(prices.length>1)fields.warnings.push('Nhiều vùng giá đọc ra số khác nhau: cần đối chiếu tem')
  if(!prices.length&&new Set(votes.map(v=>v.value)).size>1){fields.labelPrice=null;fields.warnings.push('Các lượt đọc giá chưa thống nhất; giữ tem rõ hơn để đọc lại')}
  if(!prices.length&&votes.length&&votes.every(v=>v.value!==fields.labelPrice)){fields.labelPrice=null;fields.warnings.push('Giá đọc ban đầu khác vùng chữ rõ; cần đọc lại trước khi dùng')}
  fields.priceConfidence=Math.max(0,...votes.filter(v=>v.value===fields.labelPrice).map(v=>v.confidence))
  if(!prices.length&&fields.labelPrice!==null)fields.warnings.push('Giá chưa được xác nhận lại bằng vùng chữ số; đối chiếu tem trước khi chọn')
  fields.rawText = fields.rawText.slice(0,32000)
  fields.warnings = [...new Set(fields.warnings)]
  const image = await sharp(crop).resize({ width: 1280, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()
  return { fields, image, engine: 'tesseract.js-7.0.0+eng-vie-1.0.0/zxing-wasm-3.1.6;precision-v5/' + mode }
}

export async function closeOcr(): Promise<void> { await initialization?.catch(()=>{});await ocr?.terminate(); ocr = undefined }
