import type Database from 'better-sqlite3'
import { createHash, randomUUID } from 'node:crypto'
import { scanText, productBarcode, labelMaterials, normalizeLabelFields, uniqueLabelValues, labelBrandKey, labelCompanyKey, containsLabelName, type LabelFields, type ScanCandidate, type ScanJob } from '../../shared/scan'
import { validScanQuantities } from '../../shared/scanQuantity'

export const SCAN_SCHEMA = `
CREATE TABLE IF NOT EXISTS scan_jobs (
 id TEXT PRIMARY KEY, draft_id TEXT NOT NULL, capture_id TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (datetime('now')), status TEXT NOT NULL DEFAULT 'queued',
 original_image BLOB, image BLOB, image_hash TEXT NOT NULL, fields_json TEXT, engine TEXT, error TEXT,
 back_original BLOB, back_image BLOB, back_hash TEXT, back_capture_id TEXT UNIQUE,
 expected_sides INTEGER NOT NULL DEFAULT 1,
 selected_variant INTEGER REFERENCES variants(id) ON DELETE SET NULL, selected_snapshot TEXT,
 invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL, invoice_code TEXT,
 UNIQUE(draft_id,capture_id)
);
CREATE INDEX IF NOT EXISTS idx_scan_draft ON scan_jobs(draft_id,created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_scan_capture ON scan_jobs(capture_id);
CREATE TABLE IF NOT EXISTS scan_identifiers (
 code TEXT NOT NULL, variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT (datetime('now')), source_job TEXT NOT NULL,
 PRIMARY KEY(code,variant_id)
);
CREATE TABLE IF NOT EXISTS scan_invoice_links (
 job_id TEXT PRIMARY KEY REFERENCES scan_jobs(id), invoice_item_id INTEGER REFERENCES invoice_items(id) ON DELETE SET NULL,
 invoice_code TEXT NOT NULL, variant_id_snapshot INTEGER NOT NULL, quantity INTEGER NOT NULL DEFAULT 1
);`

export function scanId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value)) throw Error('Mã phiên/ảnh không hợp lệ')
  return value
}
export function scanScope(db: Database.Database): string {
  return (db.prepare("SELECT value FROM settings WHERE key='_draft_scope'").get() as {value:string}).value
}
export function assertScanAvailable(db: Database.Database): void {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='scan_jobs'").get()) throw Error('Cần nâng cấp máy chủ để dùng chụp tem')
}
export interface ScanRow { id:string; draft_id:string; status:string; created_at:string; fields_json:string|null; error:string|null; selected_variant:number|null; selected_snapshot:string|null; invoice_id:number|null; expected_sides:number; side_count:number }
interface CatalogRow extends Omit<ScanCandidate,'reasons'|'exact'|'snapshot'|'bestMatch'> { aliases:string|null; material:string|null; categoryName:string|null; status:string; costPrice:number; supplierId:number|null }
const query = `SELECT v.id variantId,p.id productId,p.name,p.sku,b.name brandName,s.name supplierName,
 c.group_name categoryGroup,c.name categoryName,COALESCE(i.quantity,0) stock,p.sale_price salePrice,p.cost_price costPrice,p.supplier_id supplierId,v.color,v.size,p.material,p.status,
 (SELECT group_concat(a.sku,char(10)) FROM product_aliases a WHERE a.variant_id=v.id) aliases
 FROM variants v JOIN products p ON p.id=v.product_id LEFT JOIN brands b ON b.id=p.brand_id
 LEFT JOIN suppliers s ON s.id=p.supplier_id LEFT JOIN categories c ON c.id=p.category_id
 LEFT JOIN inventory i ON i.variant_id=v.id`
function candidate(row:CatalogRow,reasons:string[],exact=false): ScanCandidate {
  const {aliases:_a,material:_m,categoryName:_n,status:_s,costPrice:_c,supplierId:_i,...publicRow}=row
  // Stock is revalidated at checkout; the snapshot protects identity and catalog sale price.
  const snapshot=createHash('sha256').update(JSON.stringify([row.variantId,row.productId,row.name,row.sku,row.brandName,row.supplierName,row.categoryGroup,row.salePrice,row.color,row.size,row.material,row.status])).digest('hex')
  return {...publicRow,reasons,exact,snapshot,bestMatch:false}
}
export function scanVariant(db:Database.Database,id:number):ScanCandidate {
  if (!Number.isSafeInteger(id)||id<1)throw Error('Sản phẩm không hợp lệ')
  const row=db.prepare(query+' WHERE v.id=?').get(id) as CatalogRow|undefined
  if(!row||row.status==='inactive')throw Error('Sản phẩm đã đổi hoặc ngừng dùng')
  if(row.categoryGroup==='Tròng')throw Error('Tem tròng cần chọn số độ trong luồng bán tròng; chụp tem hiện hỗ trợ gọng/kính mát')
  return candidate(row,['Chủ cửa hàng chọn'])
}
const compact=(s:string):string=>scanText(s).replace(/ /g,'')
/** Chữ trong danh mục lặp lại ở mọi lần dò tem: nhớ kết quả chuẩn hóa thay vì tính lại hàng nghìn dòng mỗi lần. */
function remember<T>(compute:(value:string)=>T):(value:string)=>T{
  const known=new Map<string,T>()
  return value=>{
    const found=known.get(value)
    if(found!==undefined)return found
    if(known.size>=20000)known.clear()
    const result=compute(value);known.set(value,result);return result
  }
}
const catalogMaterials=remember(labelMaterials),catalogBrand=remember(labelBrandKey),catalogCompany=remember(labelCompanyKey),catalogCode=remember(scanText)
/* ---------- Công ty / Hiệu / Chất liệu đọc được trên tem, dò theo danh mục thật của quầy ---------- */
// Từ trên tem (đã bỏ dấu, viết liền) → nhóm chất liệu của danh mục.
/** Nhóm chất liệu có trong một đoạn chữ (tem hoặc tên chất liệu danh mục). */
export function materialGroups(value:string|null|undefined):string[]{
  return labelMaterials(value??'')
}
const GENERIC_SUPPLIERS=new Set(['CONGTYKHAC','HANGTON'])
// Tên nước trùng tên hiệu trong danh mục: trên tem thường là dòng "Xuất xứ", không phải hiệu.
const COUNTRY_WORDS=new Set(['KOREA','CHINA','JAPAN','ITALY','FRANCE','GERMANY','USA','VIETNAM','TAIWAN','HONGKONG','THAILAND','ENGLAND','SINGAPORE','TRUNGQUOC','HANQUOC','NHATBAN'])
/** Chữ in sau "Hiệu:" trên tem (nếu có), ví dụ "Hiệu: DXO" → "DXO". */
function printedBrand(rawText:string):string{
  for(const line of rawText.split(/\n+/)){
    const m=scanText(line).match(/(?:^| )HIEU ([A-Z0-9][A-Z0-9 ]{1,28})$/)
    if(m&&!COUNTRY_WORDS.has(m[1].replace(/ /g,'')))return m[1].trim()
  }
  return ''
}
export interface LabelFacts { companies:string[]; brands:string[]; materials:string[] }
/** Dò tên công ty, thương hiệu có trong danh mục và nhóm chất liệu trên chữ đọc được của tem. */
export function labelFacts(db:Database.Database,fields:LabelFields):LabelFacts{
  fields=normalizeLabelFields(fields)
  const raw=fields.rawText+' '+fields.barcodes.map(b=>b.text).join(' ')+' '+fields.modelCodes.join(' ')
  const text=compact(raw)
  // Tên ngắn (≤3 ký tự) phải đứng riêng một từ để tránh trùng ngẫu nhiên trong chữ rác.
  const found=(name:string):boolean=>containsLabelName(raw,labelBrandKey(name))
  const keepLongest=(names:string[]):string[]=>names.filter(n=>!names.some(o=>o!==n&&compact(o).includes(compact(n))))
  const suppliers=(db.prepare('SELECT name FROM suppliers').all() as {name:string}[]).map(r=>r.name)
    .filter(n=>!GENERIC_SUPPLIERS.has(compact(n))&&!/^\d+$/.test(n.trim())&&labelCompanyKey(n).length>=4&&containsLabelName(raw,labelCompanyKey(n)))
  const fromParser=fields.companies.filter(c=>!suppliers.some(s=>labelCompanyKey(s)===labelCompanyKey(c)))
  const brands=(db.prepare('SELECT DISTINCT name FROM brands').all() as {name:string}[]).map(r=>r.name).filter(n=>!COUNTRY_WORDS.has(compact(n))&&found(n))
  const printed=printedBrand(fields.rawText)
  const catalogBrands=(db.prepare('SELECT DISTINCT name FROM brands').all() as {name:string}[]).map(r=>r.name).filter(n=>!COUNTRY_WORDS.has(compact(n)))
  const letterShape=(value:string):string=>compact(value).replace(/0/g,'O').replace(/1/g,'I')
  const parserBrands=[...fields.brands,...(printed?[printed]:[])].map(b=>{
    const candidates=catalogBrands.filter(name=>letterShape(name)===letterShape(b))
    return candidates.length===1?candidates[0]:b
  }).filter(b=>!COUNTRY_WORDS.has(compact(b)))
  return {companies:uniqueLabelValues(keepLongest([...suppliers,...fromParser]),labelCompanyKey),brands:uniqueLabelValues([...parserBrands,...keepLongest(brands)],labelBrandKey),materials:normalizeLabelFields({...fields,materials:[...materialGroups(raw),...(fields.materials??[])]}).materials??[]}
}
export function matchLabel(db:Database.Database,fields:LabelFields,keyword='',filter:{companyId?:number;labelPrice?:number|null}={}):ScanCandidate[] {
  fields=normalizeLabelFields(fields)
  const rows=(db.prepare(query+" WHERE p.status<>'inactive' AND IFNULL(c.group_name,'')<>'Tròng' ORDER BY p.id DESC").all() as CatalogRow[])
    .filter(row=>(!filter.companyId||row.supplierId===filter.companyId)&&(filter.labelPrice==null||row.salePrice===filter.labelPrice||row.costPrice===filter.labelPrice))
  const codes=[...(fields.trustedModelCodes??fields.modelCodes),...fields.barcodes.filter(productBarcode).map(b=>b.text)].map(scanText)
  const softCodes=fields.modelCodes.map(scanText).filter(code=>!codes.includes(code))
  const mapped=new Set<number>()
  for(const code of codes)for(const r of db.prepare('SELECT variant_id FROM scan_identifiers WHERE code=?').all(code) as {variant_id:number}[])mapped.add(r.variant_id)
  const text=compact(fields.rawText+' '+fields.barcodes.map(b=>b.text).join(' ')), kw=scanText(keyword)
  const facts=labelFacts(db,fields)
  const temCompanies=facts.companies.map(labelCompanyKey)
  const hasCompany=(row:CatalogRow):boolean=>!!row.supplierName&&temCompanies.includes(catalogCompany(row.supplierName))
  const hasPrice=(row:CatalogRow):boolean=>fields.labelPrice!==null&&(row.salePrice===fields.labelPrice||row.costPrice===fields.labelPrice)
  const companyPrice=rows.some(row=>hasCompany(row)&&hasPrice(row))
  const temBrands=facts.brands.map(labelBrandKey)
  const ranked=rows.map(row=>{
    const reasons:string[]=[];let score=0,exact=false
    const companyMatch=hasCompany(row)||!!filter.companyId
    const priceMatch=hasPrice(row)||filter.labelPrice!=null
    const brandMatch=!!row.brandName&&temBrands.includes(catalogBrand(row.brandName))
    if(filter.companyId){score+=25;reasons.push('Công ty bạn chọn')}
    if(filter.labelPrice!=null){score+=80;reasons.push('Giá tem bạn nhập để lọc')}
    const identifiers=[row.sku,...(row.aliases??'').split('\n')].filter((v):v is string=>!!v)
    if(mapped.has(row.variantId)){score+=200;exact=true;reasons.push('Mã tem đã được xác nhận')}
    if(identifiers.some(s=>codes.includes(catalogCode(s)))){score+=150;exact=true;reasons.push('Mã trùng danh mục')}
    const softCode=!exact&&identifiers.some(s=>softCodes.includes(catalogCode(s)))
    if(softCode)reasons.push('Mã chữ cần đối chiếu')
    if(brandMatch){score+=50;reasons.push('Có tên thương hiệu')}
    if(hasCompany(row)){score+=25;reasons.push('Có tên công ty')}
    if(fields.labelPrice!==null && (row.salePrice===fields.labelPrice || row.costPrice===fields.labelPrice)){
      // Price narrows an identified company/brand. It never identifies a product on its own.
      if(score>0){score+=80;reasons.push(row.salePrice===fields.labelPrice?'Giá tem khớp giá bán danh mục':'Giá tem khớp giá vốn (chỉ đối chiếu)')}
    }
    // Thông tin phụ chỉ xếp hạng; không loại sản phẩm thiếu hiệu/chất liệu/mã.
    const explicitMaterials=catalogMaterials(row.material??'')
    const nameMaterials=explicitMaterials.length?explicitMaterials:catalogMaterials(row.name)
    const rowMaterials=nameMaterials.length?nameMaterials:catalogMaterials(row.categoryName??'')
    const shared=rowMaterials.filter(m=>facts.materials.includes(m))
    const materialMatch=facts.materials.length>0&&shared.length===facts.materials.length&&shared.length===rowMaterials.length
    const materialSimilarity=shared.length/Math.max(1,new Set([...facts.materials,...rowMaterials]).size)
    if(facts.materials.length&&rowMaterials.length){
      // A complete set (metal + plastic) is stronger than only one matching material.
      if(materialMatch){if(score>0){score+=40;reasons.push('Chất liệu khớp đầy đủ')}}
      else if(shared.length){if(score>0)score+=15}
      // Missing or conflicting optional material never removes a company/price match.
    }
    if(kw){const haystack=scanText([row.name,row.sku,row.brandName,row.supplierName,row.aliases].join(' '));const linked=db.prepare('SELECT 1 FROM scan_identifiers WHERE code=? AND variant_id=?').get(kw,row.variantId);if(!linked&&!kw.split(' ').every(part=>haystack.includes(part)))score=-1;else{score+=100;reasons.push('Tìm theo nội dung bạn nhập')}}
    if(!kw&&companyPrice&&!exact&&!(hasCompany(row)&&hasPrice(row)))score=-1
    const matchedFields=Number(exact)+Number(companyMatch)+Number(priceMatch)+Number(brandMatch)+Number(materialMatch)
    return {row,reasons,exact,score,matchedFields,materialSimilarity,softCode,anchored:exact||companyMatch&&priceMatch}
  }).filter(r=>r.score>=(kw?100:25)||!kw&&r.softCode&&r.score>=0)
  // Stock and database order may order equal results, but never make one a stronger match.
  const evidenceOrder=(a:typeof ranked[number],b:typeof ranked[number]):number=>Number(b.exact)-Number(a.exact)||b.matchedFields-a.matchedFields||b.materialSimilarity-a.materialSimilarity||b.score-a.score
  ranked.sort((a,b)=>evidenceOrder(a,b)||Number(b.softCode)-Number(a.softCode)||b.row.stock-a.row.stock||a.row.variantId-b.row.variantId)
  const best=ranked[0]?.anchored&&(!ranked[1]||evidenceOrder(ranked[0],ranked[1])!==0)?ranked[0]:undefined
  return ranked.slice(0,10).map(r=>({...candidate(r.row,r.reasons,r.exact&&mapped.size<=1),bestMatch:r===best}))
}
export function createScanJob(db:Database.Database,draft:unknown,capture:unknown,image:Buffer,backOf?:unknown,expectedSides=1):string {
  const draftId=scanId(draft),captureId=scanId(capture)
  const existing=db.prepare('SELECT id,draft_id,image_hash,back_hash,back_capture_id FROM scan_jobs WHERE capture_id=? OR back_capture_id=?').get(captureId,captureId) as {id:string;draft_id:string;image_hash:string;back_hash:string;back_capture_id:string}|undefined
  const hash=createHash('sha256').update(image).digest('hex')
  if(existing){if(existing.draft_id!==draftId)throw Error('Ảnh đã nhận cho đơn khác; không tự gửi vào đơn mới');if((existing.back_capture_id===captureId?existing.back_hash:existing.image_hash)!==hash)throw Error('Ảnh gửi lại khác nội dung ban đầu');return existing.id}
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='document_requests'").get()&&db.prepare('SELECT 1 FROM document_requests WHERE request_key=?').get(draftId))throw Error('Đơn này đã kết thúc. Ghép với đơn mới trước khi gửi ảnh khác')
  if(image.length>8*1024*1024||image.length<16)throw Error('Ảnh phải là JPEG/PNG dưới 8 MB')
  const count=(db.prepare("SELECT count(*) n FROM scan_jobs WHERE status IN ('queued','processing','awaiting_back')").get() as {n:number}).n
  if(count>=20&&!backOf)throw Error('Đang chờ 20 món. Đợi đọc bớt rồi gửi tiếp')
  const bytes=(db.prepare('SELECT COALESCE(SUM(COALESCE(length(original_image),0)+COALESCE(length(image),0)+COALESCE(length(back_original),0)+COALESCE(length(back_image),0)),0) n FROM scan_jobs').get() as {n:number}).n
  if(bytes+image.length>96*1024*1024)throw Error('Đang chờ đọc quá nhiều ảnh. Đợi đọc xong rồi chụp tiếp')
  if(backOf){
    const parent=db.prepare('SELECT id,status,back_hash FROM scan_jobs WHERE capture_id=? AND draft_id=?').get(scanId(backOf),draftId) as {id:string;status:string;back_hash:string|null}|undefined
    if(!parent||parent.status!=='awaiting_back'||parent.back_hash)throw Error('Cần gửi mặt đầu trước, hoặc món đã được xử lý. Không tự ghép ảnh khác.')
    db.prepare("UPDATE scan_jobs SET back_original=?,back_hash=?,back_capture_id=?,status='queued' WHERE id=?").run(image,hash,captureId,parent.id)
    return parent.id
  }
  if(expectedSides!==1&&expectedSides!==2)throw Error('Chọn một hoặc hai mặt tem')
  const id=randomUUID()
  db.prepare('INSERT INTO scan_jobs(id,draft_id,capture_id,original_image,image_hash,expected_sides,status) VALUES(?,?,?,?,?,?,?)').run(id,draftId,captureId,image,hash,expectedSides,expectedSides===2?'awaiting_back':'queued')
  return id
}
interface ScanMatches { stamp:string; jobs:Map<string,{fields:LabelFields;candidates:ScanCandidate[]}> }
const scanMatches=new WeakMap<Database.Database,ScanMatches>()
/** Trang Bán hàng hỏi lại mỗi 1,5 giây; chỉ dò lại cả danh mục khi CSDL thật sự có thay đổi. */
function currentMatches(db:Database.Database):ScanMatches['jobs']{
  const stamp=`${db.pragma('data_version',{simple:true})}/${db.prepare('SELECT total_changes()').pluck().get()}`
  const known=scanMatches.get(db)
  if(known?.stamp===stamp)return known.jobs
  const jobs:ScanMatches['jobs']=new Map();scanMatches.set(db,{stamp,jobs});return jobs
}
export function getScanJobs(db:Database.Database,draft:unknown):ScanJob[] {
  const matches=currentMatches(db)
  return (db.prepare('SELECT id,draft_id,status,created_at,fields_json,error,selected_variant,selected_snapshot,invoice_id,expected_sides,CASE WHEN back_hash IS NULL THEN 1 ELSE 2 END side_count FROM scan_jobs WHERE draft_id=? ORDER BY rowid DESC LIMIT 100').all(scanId(draft)) as ScanRow[]).map(row=>{
    let match=matches.get(row.id)
    if(!match&&row.fields_json){
      const parsed=normalizeLabelFields(JSON.parse(row.fields_json))
      // Công ty / Hiệu / Chất liệu hiện trên thẻ được dò lại theo danh mục hiện tại của quầy.
      const fields:LabelFields={...parsed,...labelFacts(db,parsed)}
      match={fields,candidates:['ready','accepted'].includes(row.status)?matchLabel(db,fields):[]}
      matches.set(row.id,match)
    }
    const fields=match?.fields??null,candidates=match?.candidates??[]
    let confirmationValid=row.status==='committed',confirmationReason=row.status==='committed'?'Đã xác nhận và ghi vào hóa đơn':''
    let selectedCandidate:ScanCandidate|null=null
    if(row.status==='accepted'){
      try{const current=scanVariant(db,row.selected_variant!);selectedCandidate=current;confirmationValid=current.snapshot===row.selected_snapshot&&current.stock>0;confirmationReason=confirmationValid?'Đã xác nhận sản phẩm; dùng giá bán trong app':current.stock<1?'Hàng đã hết tồn; cần kiểm tra trước khi bán':'Danh mục hoặc giá đã thay đổi; xác nhận lại'}
      catch(error){confirmationReason=error instanceof Error?error.message:'Thông tin hàng đã thay đổi; chọn lại'}
    }
    return {id:row.id,draftId:row.draft_id,status:row.status,createdAt:row.created_at,fields,
      candidates,selectedCandidate,error:row.error,selectedVariant:row.selected_variant,selectedSnapshot:row.selected_snapshot,invoiceId:row.invoice_id,sideCount:row.side_count,expectedSides:row.expected_sides,confirmationValid,confirmationReason}
  })
}
export function selectScan(db:Database.Database,data:{id:string;draftId:string;variantId:number;snapshot:string;remember?:boolean;rememberCode?:string}):ScanCandidate {
  if(data.remember!==undefined&&typeof data.remember!=='boolean')throw Error('Lựa chọn nhớ mã không hợp lệ')
  const row=db.prepare('SELECT * FROM scan_jobs WHERE id=? AND draft_id=?').get(scanId(data.id),scanId(data.draftId)) as ScanRow|undefined
  if(!row||!['ready','accepted'].includes(row.status))throw Error('Ảnh chưa sẵn sàng hoặc đã được bán/bỏ')
  const value=scanVariant(db,data.variantId)
  if(value.snapshot!==data.snapshot)throw Error('Thông tin/giá đã đổi. Tải lại và xác nhận sản phẩm')
  if(value.stock<1)throw Error('Sản phẩm đã hết tồn; cần kiểm hàng')
  let codeToRemember:string|null=null
  if(data.remember===true){
    const fields=JSON.parse(row.fields_json!) as LabelFields
    const barcodeCodes=fields.barcodes.filter(productBarcode).map(b=>b.text)
    const codes=barcodeCodes.length?barcodeCodes:fields.trustedModelCodes??fields.modelCodes
    const code=data.rememberCode??(codes.length===1?codes[0]:'')
    if(typeof code!=='string'||!productBarcode({text:code,format:'manual'}))throw Error('Nhập một mã hàng đúng trên tem để ghi nhớ; không dùng URL hoặc địa chỉ')
    codeToRemember=scanText(code)
  }
  db.prepare("UPDATE scan_jobs SET status='accepted',selected_variant=?,selected_snapshot=? WHERE id=?").run(value.variantId,value.snapshot,row.id)
  if(codeToRemember)db.prepare('INSERT OR IGNORE INTO scan_identifiers(code,variant_id,source_job) VALUES(?,?,?)').run(codeToRemember,value.variantId,row.id)
  return value
}

export function validateScanSources(db:Database.Database,item:Record<string,unknown>,draft:unknown,seen:Set<string>):string[] {
  if(item.scanIds==null)return []
  if(!Array.isArray(item.scanIds)||item.scanIds.length>500)throw Error('Nguồn ảnh không hợp lệ')
  const ids=item.scanIds.map(scanId)
  if(ids.length>Number(item.quantity))throw Error('Số lượng nhỏ hơn số món đã chụp; bỏ ảnh khỏi dòng trước')
  if(item.scanQuantities!==undefined&&!validScanQuantities(ids,Number(item.quantity),item.scanQuantities))throw Error('Số lượng từng tem phải là số nguyên từ 1 và khớp tổng số lượng dòng bán')
  for(const id of ids){
    if(seen.has(id))throw Error('Một ảnh chỉ được ghi bán một lần');seen.add(id)
    const row=db.prepare('SELECT status,draft_id,selected_variant,selected_snapshot FROM scan_jobs WHERE id=?').get(id) as ScanRow|undefined
    if(!row||row.status!=='accepted'||row.draft_id!==scanId(draft)||row.selected_variant!==item.variantId)throw Error('Ảnh thuộc đơn khác hoặc đã được dùng; chọn lại từ hàng chờ')
    const current=scanVariant(db,Number(item.variantId))
    if(current.snapshot!==row.selected_snapshot||current.salePrice!==item.unitPrice)throw Error('Giá/danh mục của hàng từ tem đã đổi; xác nhận lại trước khi bán')
  }
  return ids
}
export function commitScanSources(db:Database.Database,ids:string[],invoiceId:number,itemId:number,code:string,quantities:Record<string,number>={}):void {
  for(const id of ids){
    // Bán xong là xóa ảnh tem; giữ kết quả đọc và mã băm làm chứng từ.
    db.prepare("UPDATE scan_jobs SET status='committed',invoice_id=?,invoice_code=?,original_image=NULL,image=NULL,back_original=NULL,back_image=NULL WHERE id=? AND status='accepted'").run(invoiceId,code,id)
    db.prepare('INSERT INTO scan_invoice_links(job_id,invoice_item_id,invoice_code,variant_id_snapshot,quantity) SELECT id,?,?,selected_variant,? FROM scan_jobs WHERE id=?').run(itemId,code,quantities[id]??1,id)
  }
}
