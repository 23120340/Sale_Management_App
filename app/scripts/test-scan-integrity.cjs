/* Real SQLite + production handlers; synthetic shop only. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),Database=require('better-sqlite3'),{randomUUID}=require('node:crypto')
const root=path.resolve(__dirname,'..'),handlers=new Map(),cache=new Map();let db
function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;const module={exports:{}};cache.set(file,module)
 const req=name=>{if(name==='electron')return {ipcMain:{handle:(channel,fn)=>handlers.set(channel,fn)}};if(name==='../db')return {rawDb:()=>db};if(name.startsWith('.')){const p=path.resolve(path.dirname(file),name);return load(fs.existsSync(p+'.ts')?p+'.ts':path.join(p,'index.ts'))}return require(name)}
 new Function('require','module','exports','__filename','__dirname',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(req,module,module.exports,file,path.dirname(file));return module.exports}
const store=load(path.join(root,'src/main/scan/store.ts')),shared=load(path.join(root,'src/shared/scan.ts'))
const counts=load(path.join(root,'src/shared/scanQuantity.ts'))
load(path.join(root,'src/main/ipc/sales.ts')).registerSales()
const invoke=(...args)=>handlers.get('sales:create')({},...args)
let passed=0
function check(name,fn){fn();passed++;console.log('PASS '+name)}
function fixture(){if(db)db.close();db=new Database(':memory:');db.pragma('foreign_keys=ON');db.exec(fs.readFileSync(path.join(root,'src/main/db/schema.sql'),'utf8'));db.exec(store.SCAN_SCHEMA)
 db.exec(load(path.join(root,'src/main/lib/productAliases.ts')).PRODUCT_ALIAS_SCHEMA)
 db.exec(`CREATE TABLE activity_log(id INTEGER PRIMARY KEY,created_at TEXT DEFAULT(datetime('now')),entity_type TEXT,entity_id INTEGER,entity_name TEXT,action TEXT,field TEXT,old_value TEXT,new_value TEXT,note TEXT);
 INSERT INTO settings(key,value) VALUES('_draft_scope','test-shop');
 INSERT INTO categories(id,name,group_name) VALUES(1,'Gọng nhựa','Gọng'),(2,'Tròng','Tròng');
 INSERT INTO suppliers(id,name) VALUES(1,'Việt Á'),(2,'Tuyết Hà');
 INSERT INTO brands(id,name,supplier_id) VALUES(1,'RISTAKY',1);
 INSERT INTO products(id,name,sku,brand_id,category_id,supplier_id,cost_price,sale_price,status) VALUES
 (1,'Frame A','88070-C4',1,1,1,200000,480000,'active'),
 (2,'Frame B','OTHER',NULL,1,2,200000,480000,'active'),
 (3,'Frame C','SAME-PRICE',1,1,1,210000,480000,'active'),
 (4,'Frame D','OTHER-PRICE',1,1,1,200000,550000,'active'),
 (5,'Lens','LENS',NULL,2,1,200000,480000,'active');
 INSERT INTO variants(id,product_id) VALUES(1,1),(2,2),(3,3),(4,4),(5,5);
 INSERT INTO inventory(variant_id,quantity) VALUES(1,5),(2,5),(3,5),(4,5),(5,5);`)
}
const image=Buffer.alloc(100,88)
function job(draft=randomUUID(),capture=randomUUID(),two=false){const id=store.createScanJob(db,draft,capture,image,undefined,two?2:1);return {id,draft,capture}}
function ready(j,fields=shared.parseLabelText('Việt Á RISTAKY 480.000 88070-C4')){db.prepare("UPDATE scan_jobs SET status='ready',fields_json=? WHERE id=?").run(JSON.stringify(fields),j.id)}
function choose(j,id=1,remember=false){return store.selectScan(db,{id:j.id,draftId:j.draft,variantId:id,snapshot:store.scanVariant(db,id).snapshot,remember})}
function payload(j,ids=[j.id],quantity=1){return {requestKey:j.draft,items:[{variantId:1,lineType:'Gọng',quantity,unitPrice:480000,scanIds:ids}]}}
function snapshot(){return JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r=>[r.name,db.prepare('SELECT * FROM '+r.name+' ORDER BY rowid').all()]))}
try{
 fixture()
 check('price parser separates SKU/date, separators, company QR and actual product barcode',()=>{
  const f=shared.parseLabelText('Việt Á 480.000 VND 88070-C4 270126',[{text:'https://vietaoptic.com',format:'QRCode'}]);assert.equal(f.labelPrice,480000);assert.equal(f.companies[0],'VIỆT Á');assert.equal(shared.productBarcode(f.barcodes[0]),false)
  assert.equal(shared.productBarcode({text:'88070-C4',format:'Code128'}),true);assert.equal(shared.productBarcode({text:'245 TRAN VAN KIEU CONG TY JIN YING',format:'QRCode'}),false)
  assert.equal(shared.parseLabelText('625,000').labelPrice,625000);assert.equal(shared.parseLabelText('2.250.000').labelPrice,2250000)
  assert.equal(shared.parseLabelText('480. 000 VNĐ').labelPrice,480000)
  assert.equal(shared.parseLabelText('63, 482, Thiên Lôi, Hải Phòng').labelPrice,null)
  assert.equal(shared.parseLabelText('270126 1.67 88070-C4').labelPrice,null);assert.equal(shared.parseLabelText('480.000 625.000').labelPrice,null)
 })
 check('company plus price narrows the catalog without merging same-price products',()=>{
  const values=store.matchLabel(db,shared.parseLabelText('Việt Á 480.000'))
  assert.deepEqual(values.map(v=>v.variantId).sort(),[1,3]);assert(values.every(v=>!v.exact));assert.equal(store.matchLabel(db,shared.parseLabelText('480.000')).length,0)
 })
 check('actual model code resolves a shortlist and price does not override identity',()=>{
  const list=store.matchLabel(db,shared.parseLabelText('Việt Á RISTAKY 480.000 88070-C4'));assert.equal(list[0].variantId,1)
  assert(!list.some(v=>v.variantId===2));assert(!list.some(v=>v.variantId===4))
  db.prepare('UPDATE products SET sale_price=550000 WHERE id=1').run()
  assert.equal(store.matchLabel(db,shared.parseLabelText('Việt Á 480.000 88070-C4'))[0].variantId,1)
  db.prepare('UPDATE products SET sale_price=480000 WHERE id=1').run()
 })
 check('manual company and price filters recover an unreadable label without changing catalog prices',()=>{
  const before=db.prepare('SELECT SUM(sale_price) n FROM products').get().n
  assert.deepEqual(store.matchLabel(db,shared.parseLabelText(''),'',{companyId:1,labelPrice:480000}).map(v=>v.variantId).sort(),[1,3])
  assert.equal(db.prepare('SELECT SUM(sale_price) n FROM products').get().n,before)
 })
 check('capture retries return one job while distinct identical goods remain two jobs',()=>{
  const j=job();assert.equal(store.createScanJob(db,j.draft,j.capture,image),j.id);assert.notEqual(job(j.draft).id,j.id)
  assert.throws(()=>store.createScanJob(db,randomUUID(),j.capture,image));assert.throws(()=>store.createScanJob(db,j.draft,j.capture,Buffer.alloc(100,99)))
 })
 check('two sides wait for the second photo and become one physical-item job',()=>{
  const j=job(undefined,undefined,true);assert.equal(store.getScanJobs(db,j.draft)[0].status,'awaiting_back')
  assert.throws(()=>choose(j));const back=randomUUID();assert.equal(store.createScanJob(db,j.draft,back,image,j.capture),j.id)
  assert.equal(store.createScanJob(db,j.draft,back,image,j.capture),j.id);const rows=store.getScanJobs(db,j.draft);assert.equal(rows.length,1);assert.equal(rows[0].sideCount,2);assert.equal(rows[0].status,'queued')
 })
 check('second side cannot attach to a different draft or an already sold/chosen item',()=>{
  const j=job(undefined,undefined,true);assert.throws(()=>store.createScanJob(db,randomUUID(),randomUUID(),image,j.capture));ready(j);choose(j);assert.throws(()=>store.createScanJob(db,j.draft,randomUUID(),image,j.capture))
 })
 fixture()
 check('selection and remembered identifiers have no stock, invoice or revenue effect',()=>{
  const j=job();ready(j);const before=db.prepare('SELECT SUM(quantity) n FROM inventory').get().n;choose(j,1,true)
  assert.equal(db.prepare('SELECT count(*) n FROM invoices').get().n,0);assert.equal(db.prepare('SELECT SUM(quantity) n FROM inventory').get().n,before)
  assert.equal(db.prepare('SELECT count(*) n FROM scan_identifiers').get().n,1)
 })
 check('a remembered barcode shared by variants remains ambiguous',()=>{
  db.prepare('INSERT OR IGNORE INTO scan_identifiers(code,variant_id,source_job) VALUES(?,?,?)').run('88070 C4',3,'test')
  assert(store.matchLabel(db,shared.parseLabelText('88070-C4')).filter(v=>[1,3].includes(v.variantId)).every(v=>!v.exact))
 })
 check('stale price/identity, inactive product, wrong draft, wrong variant and missing stock fail closed',()=>{
  const j=job();ready(j);choose(j);const p=payload(j).items[0];assert.throws(()=>store.validateScanSources(db,p,randomUUID(),new Set()))
  assert.throws(()=>store.validateScanSources(db,{...p,variantId:2},j.draft,new Set()));assert.throws(()=>store.validateScanSources(db,{...p,unitPrice:1},j.draft,new Set()))
  const old=store.scanVariant(db,1);db.prepare('UPDATE products SET sale_price=500000 WHERE id=1').run();assert.throws(()=>store.selectScan(db,{id:j.id,draftId:j.draft,variantId:1,snapshot:old.snapshot}));assert.throws(()=>store.validateScanSources(db,p,j.draft,new Set()))
  db.prepare("UPDATE products SET status='inactive' WHERE id=1").run();assert.throws(()=>store.scanVariant(db,1));assert.throws(()=>store.scanVariant(db,5))
 })
 fixture()
 check('one job cannot contribute twice, and quantity cannot be smaller than captured goods',()=>{
  const j=job();ready(j);choose(j);assert.throws(()=>store.validateScanSources(db,{...payload(j).items[0],scanIds:[j.id,j.id],quantity:2},j.draft,new Set()))
  const second=job(j.draft);ready(second);choose(second);assert.throws(()=>store.validateScanSources(db,{...payload(j).items[0],scanIds:[j.id,second.id]},j.draft,new Set()))
 })
 fixture()
 check('checkout commits invoice, inventory and both-side provenance in one transaction exactly once',()=>{
  const j=job(undefined,undefined,true);store.createScanJob(db,j.draft,randomUUID(),image,j.capture);ready(j);choose(j)
  const p=payload(j),r=invoke(p);assert(!r.error,JSON.stringify(r));assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity,4)
  assert.equal(db.prepare('SELECT status FROM scan_jobs WHERE id=?').get(j.id).status,'committed');assert.equal(db.prepare('SELECT count(*) n FROM scan_invoice_links').get().n,1)
  assert.deepEqual(invoke(p),r);assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity,4)
  assert(invoke({...p,requestKey:randomUUID()}).error)
 })
 fixture()
 check('a later invalid line rolls back financial writes and scan commitment together',()=>{
  const j=job();ready(j);choose(j);const p=payload(j);p.items.push({variantId:2,lineType:'Gọng',quantity:99,unitPrice:480000})
  const before=snapshot();assert(invoke(p).error);assert.equal(snapshot(),before)
 })
 fixture()
 check('two drafts competing for the last item never oversell or consume the failed photo',()=>{
  db.prepare('UPDATE inventory SET quantity=1 WHERE variant_id=1').run();const first=job(),second=job();ready(first);ready(second);choose(first);choose(second)
  assert(!invoke(payload(first)).error);const before=snapshot();assert(invoke(payload(second)).error);assert.equal(snapshot(),before);assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity,0)
 })
 check('deleting invoice history cannot re-enable an already consumed capture',()=>{
  db.exec('DELETE FROM invoice_items; DELETE FROM invoices');assert.equal(db.prepare("SELECT count(*) n FROM scan_jobs WHERE status='committed'").get().n,1)
  const row=db.prepare("SELECT id,draft_id FROM scan_jobs WHERE status='committed'").get();assert.throws(()=>store.validateScanSources(db,{variantId:1,quantity:1,unitPrice:480000,scanIds:[row.id]},row.draft_id,new Set()))
 })
 check('grouped label quantities preserve old draft totals and never reduce a different label below one',()=>{
  const old={quantity:5,scanIds:['a','b']};assert.deepEqual(counts.quantitiesByScan(old),{a:4,b:1})
  const line={...old,scanQuantities:{a:2,b:3}}
  assert.deepEqual(counts.resizeScanQuantities(line,4),{a:1,b:3})
  assert.deepEqual(counts.resizeScanQuantities(line,2),{a:1,b:1})
  assert.deepEqual(counts.resizeScanQuantities(line,7),{a:4,b:3})
  assert.deepEqual(counts.quantitiesByScan(JSON.parse(JSON.stringify(line))),{a:2,b:3})
 })
 fixture()
 check('selected manual product remains available outside the OCR shortlist and reflects stock and price changes',()=>{
  const j=job();ready(j);choose(j,2)
  let selected=store.getScanJobs(db,j.draft)[0];assert.equal(selected.selectedCandidate.variantId,2);assert(selected.confirmationValid);assert(!selected.candidates.some(c=>c.variantId===2))
  db.prepare('UPDATE products SET sale_price=600000 WHERE id=2').run()
  selected=store.getScanJobs(db,j.draft)[0];assert(!selected.confirmationValid);assert.equal(selected.selectedCandidate.salePrice,600000)
 })
 fixture()
 check('invalid per-label allocations reject the entire sale without changes',()=>{
  const a=job(),b=job(a.draft);ready(a);ready(b);choose(a);choose(b)
  const p=payload(a,[a.id,b.id],3),before=snapshot()
  for(const values of [{[a.id]:3},{[a.id]:1,[b.id]:1},{[a.id]:0,[b.id]:3},{[a.id]:1.5,[b.id]:1.5},{[a.id]:'2',[b.id]:1},{[a.id]:2,[b.id]:1,extra:1}]){
    p.items[0].scanQuantities=values;assert(invoke(p).error);assert.equal(snapshot(),before)
  }
 })
 fixture()
 check('two labels with edited quantities commit exact allocation, stock and revenue once',()=>{
  const a=job(),b=job(a.draft);ready(a);ready(b);choose(a);choose(b)
  const p=payload(a,[a.id,b.id],5);p.items[0].scanQuantities={[a.id]:2,[b.id]:3}
  const r=invoke(p);assert(!r.error,JSON.stringify(r));assert.equal(r.finalTotal,2400000)
  assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity,0)
  assert.equal(db.prepare('SELECT quantity FROM scan_invoice_links WHERE job_id=?').get(a.id).quantity,2)
  assert.equal(db.prepare('SELECT quantity FROM scan_invoice_links WHERE job_id=?').get(b.id).quantity,3)
  const before=snapshot();assert.deepEqual(invoke(p),r);assert.equal(snapshot(),before)
 })
 check('tem facts: company, printed brand and material groups come from the shop catalog; country names are not brands',()=>{
  fixture()
  db.exec(`INSERT INTO suppliers(id,name) VALUES(3,'Hanadi'),(4,'Công ty khác');
  INSERT INTO brands(id,name,supplier_id) VALUES(2,'DXO',3),(3,'KOREA',4),(4,'SXU',3);
  INSERT INTO categories(id,name,group_name) VALUES(3,'Gọng kim loại','Gọng'),(4,'Gọng ốc','Gọng');
  INSERT INTO products(id,name,sku,brand_id,category_id,supplier_id,material,cost_price,sale_price,status) VALUES
  (10,'DXO nhựa','D-N',2,1,3,'Gọng nhựa',300000,665000,'active'),
  (11,'DXO kim loại','D-K',2,3,3,'Gọng kim loại',300000,665000,'active'),
  (12,'DXO nhựa + kim loại','D-NK',2,3,3,'Gọng nhựa + kim loại',300000,665000,'active'),
  (13,'DXO ốc','D-O',2,4,3,'Gọng ốc',300000,665000,'active'),
  (14,'SXU kim loại','S-K',4,3,3,'Gọng kim loại',300000,665000,'active');
  INSERT INTO variants(id,product_id) VALUES(10,10),(11,11),(12,12),(13,13),(14,14);
  INSERT INTO inventory(variant_id,quantity) VALUES(10,5),(11,5),(12,5),(13,5),(14,5);`)
  // Chữ thật đọc được từ tem Hanadi ngày 26/10/2026 (rút gọn).
  const raw='CONG TY CP TM DV HANADI\n\nHiệu: DXO\n\nChất Liêu:Kim Loai/Nhưa\n\nXuat Xử: Trung Quốc KOREA\n\n665,000'
  const fields=shared.parseLabelText(raw)
  const facts=store.labelFacts(db,fields)
  assert.deepEqual(facts.companies,['Hanadi'])
  assert.deepEqual(facts.brands,['DXO'])
  assert.deepEqual(facts.materials,['Kim loại','Nhựa'])
  // Match the whole material set before a partial match, independently of stock.
  db.prepare('UPDATE products SET sku=NULL WHERE id=12').run()
  db.prepare('UPDATE inventory SET quantity=999 WHERE variant_id IN (10,11)').run()
  db.prepare('UPDATE inventory SET quantity=1 WHERE variant_id=12').run()
  fields.modelCodes=['BALANCE02 C1']
  const choices=store.matchLabel(db,fields),names=choices.map(c=>c.name)
  assert.equal(choices[0].name,'DXO nhựa + kim loại');assert.equal(choices[0].sku,null)
  assert.equal(choices[0].bestMatch,true);assert.equal(choices.filter(c=>c.bestMatch).length,1)
  assert.ok(names.indexOf('DXO ốc')===-1||names.indexOf('DXO ốc')>names.indexOf('DXO kim loại'),names.join('|'))
  assert.ok(names.indexOf('SXU kim loại')===-1||names.indexOf('SXU kim loại')>2,names.join('|'))
  // Tem ghi một chất liệu: sản phẩm đúng chất liệu lên đầu.
  const metal=shared.parseLabelText('CONG TY CP TM DV HANADI\nHiệu: DXO\nChất liệu: Kim loại\n665,000')
  assert.equal(store.matchLabel(db,metal)[0].name,'DXO kim loại')
  // Hiệu in trên tem nhưng chưa có trong danh mục vẫn hiện đúng chữ.
  assert.deepEqual(store.labelFacts(db,shared.parseLabelText('Hiệu: NEWBRAND X\n500,000')).brands,['NEWBRAND X'])
 })
 check('equally strong matches never get a unique best badge from stock or row order',()=>{
  fixture()
  db.prepare('UPDATE inventory SET quantity=1 WHERE variant_id=1').run()
  db.prepare('UPDATE inventory SET quantity=900 WHERE variant_id=3').run()
  const choices=store.matchLabel(db,shared.parseLabelText('Việt Á RISTAKY 480.000'))
  assert.deepEqual(choices.map(c=>c.variantId).sort(),[1,3]);assert(choices.every(c=>!c.bestMatch))
  assert.equal(choices[0].variantId,3)
 })
 check('material order and aliases do not change a complete match; a partial set remains selectable',()=>{
  fixture()
  db.prepare("UPDATE products SET material='ACETATE + METAL' WHERE id=1").run()
  db.prepare("UPDATE products SET material='Kim loại' WHERE id=3").run()
  const choices=store.matchLabel(db,shared.parseLabelText('Việt Á RISTAKY 480.000\nChất liệu: Kim loại / Nhựa'))
  assert.equal(choices[0].variantId,1);assert(choices[0].bestMatch)
  assert(choices.some(c=>c.variantId===3));assert(!choices.find(c=>c.variantId===3).bestMatch)
 })
 check('catalog product name or category can supply material when the material column is empty',()=>{
  fixture()
  db.prepare("UPDATE products SET name='Gọng nhựa + kim loại RISTAKY',material=NULL WHERE id=1").run()
  db.prepare("UPDATE products SET material='Kim loại' WHERE id=3").run()
  const fields=shared.parseLabelText('Việt Á RISTAKY 480.000\nChất liệu: Nhựa + Kim loại')
  assert.equal(store.matchLabel(db,fields)[0].variantId,1);assert(store.matchLabel(db,fields)[0].bestMatch)
  db.prepare("UPDATE products SET name='Gọng RISTAKY' WHERE id=1").run()
  db.prepare("UPDATE categories SET name='Gọng nhựa + kim loại' WHERE id=1").run()
  assert.equal(store.matchLabel(db,fields)[0].variantId,1)
  // A known explicit material takes precedence over a contradictory product name.
  db.prepare("UPDATE products SET name='Gọng nhựa + kim loại RISTAKY',material='Gọng ốc' WHERE id=1").run()
  assert.equal(store.matchLabel(db,fields)[0].variantId,3)
 })
 check('an exact product code stays ahead of conflicting brand/material OCR suggestions',()=>{
  fixture()
  db.exec(`INSERT INTO brands(id,name,supplier_id) VALUES(2,'DXO',1);
  UPDATE products SET material='Nhựa' WHERE id=1;
  UPDATE products SET brand_id=2,material='Kim loại' WHERE id=3;`)
  const fields=shared.parseLabelText('Việt Á 480.000\nHiệu: DXO\nChất liệu: Kim loại\n88070-C4')
  const choices=store.matchLabel(db,fields)
  assert.equal(choices[0].variantId,1);assert.equal(choices[0].exact,true);assert(choices[0].bestMatch)
 })
 check('company and price retain products with no SKU, brand or material, including conflicting optional OCR',()=>{
  fixture()
  db.prepare('UPDATE products SET sku=NULL,brand_id=NULL,material=NULL WHERE id=1').run()
  const basic=store.matchLabel(db,shared.parseLabelText('Việt Á 480.000'))
  assert.deepEqual(basic.map(c=>c.variantId).sort(),[1,3])
  const fullRead=shared.parseLabelText('Việt Á 480.000\nHiệu: UNKNOWN\nChất liệu: Kim loại\nABSENT001 C1')
  assert(fullRead.modelCodes.includes('ABSENT001 C1'));assert.deepEqual(fullRead.brands,['UNKNOWN']);assert.deepEqual(fullRead.materials,['Kim loại'])
  const noisy=store.matchLabel(db,fullRead)
  assert.deepEqual(noisy.map(c=>c.variantId).sort(),[1,3])
  assert.equal(noisy.find(c=>c.variantId===1).sku,null)
  const j=job();ready(j,fullRead);choose(j,1)
  const chosen=store.getScanJobs(db,j.draft)[0]
  assert(chosen.confirmationValid)
  assert.deepEqual(chosen.fields.brands,['UNKNOWN']);assert(chosen.fields.modelCodes.includes('ABSENT001 C1'))
  assert.equal(chosen.selectedCandidate.brandName,null);assert.equal(chosen.selectedCandidate.sku,null)
  assert.equal(invoke(payload(j)).finalTotal,480000)
 })
 check('optional facts rank candidates but never discard another company/price match',()=>{
  fixture()
  db.prepare("UPDATE products SET material='Kim loại' WHERE id=3").run()
  db.prepare("UPDATE products SET material='Nhựa',brand_id=NULL WHERE id=1").run()
  const choices=store.matchLabel(db,shared.parseLabelText('Việt Á 480.000\nHiệu: RISTAKY\nChất liệu: Kim loại'))
  assert.equal(choices[0].variantId,3)
  assert.deepEqual(choices.map(c=>c.variantId).sort(),[1,3])
 })
 check('two-digit models and explicit brands are parsed without inventing optional values',()=>{
  const fields=shared.parseLabelText('CONG TY HANADI\nHiệu: DXO\nChất liệu: Kim loại/Nhựa\nbalance02 C1\n665,000')
  assert(fields.modelCodes.includes('BALANCE02 C1'));assert.deepEqual(fields.brands,['DXO'])
  assert.deepEqual(fields.materials,['Kim loại','Nhựa'])
  const empty=shared.parseLabelText('HANADI\n665,000');assert.deepEqual(empty.brands,[]);assert.deepEqual(empty.modelCodes,[]);assert.deepEqual(empty.materials,[])
 })
 check('model color suffix wrapping retains visible characters without repairing ambiguous letters',()=>{
  assert(shared.parseLabelText('ORIHANA\n480. 000 VNĐ 45027\n-C12').modelCodes.includes('45027-C12'))
  assert(!shared.parseLabelText('Mã O0I1\n2026\n12').modelCodes.includes('2026-12'))
  assert(!shared.parseLabelText('45027\nC12').modelCodes.includes('45027-C12'))
 })
 check('side merge preserves verified amounts despite noisy raw text and refuses conflicting prices',()=>{
  const price={...shared.parseLabelText('HANADI\n009,000\n600,000'),labelPrice:665000,priceEvidence:[{value:665000,confidence:81,confirmations:2}]}
  const code=shared.parseLabelText('Hiệu: DXO\nbalance02 C1')
  const joined=shared.mergeLabelSides([price,code]);assert.equal(joined.labelPrice,665000);assert(joined.modelCodes.includes('BALANCE02 C1'))
  assert.equal(joined.priceEvidence[0].confirmations,2)
  assert.equal(shared.mergeLabelSides([price,shared.parseLabelText('625,000')]).labelPrice,null)
 })
 check('material aliases, age descriptions and duplicate composite values share one canonical set',()=>{
  for(const value of ['Gọng nhựa + kim loại','Kim loại/Nhựa','NHUA VA KIM LOAI','Metal + Acetate'])assert.deepEqual(store.materialGroups(value),['Kim loại','Nhựa'])
  for(const value of ['Gọng nhựa trẻ em','Gọng nhựa người lớn','TR-90','plastic'])assert.deepEqual(store.materialGroups(value),['Nhựa'])
  assert.deepEqual(store.materialGroups('GONGNHUATREEM'),['Nhựa'])
  assert.deepEqual(store.materialGroups('Địa chỉ: Phú Nhuận, mã TR90123'),[])
  const f=shared.normalizeLabelFields({...shared.parseLabelText(''),materials:['Gọng nhựa + kim loại','Kim loại','Nhựa','NHỰA + KIM LOẠI']})
  assert.deepEqual(f.materials,['Kim loại','Nhựa'])
 })
 check('RONDO and RONDO EYEWEAR match a plastic children frame without merging catalog categories',()=>{
  fixture();db.exec("INSERT INTO brands(id,name,supplier_id) VALUES(2,'RONDO EYEWEAR',1); INSERT INTO suppliers(id,name) VALUES(3,'An Phú'); UPDATE products SET brand_id=2,name='Gọng nhựa trẻ em RONDO EYEWEAR',material='Gọng nhựa trẻ em' WHERE id=1;")
  const fields=shared.parseLabelText('Việt Á\nHiệu: RONDO\nChất liệu: Nhựa\n480.000\nĐịa chỉ: Tân Phú')
  assert.deepEqual(store.labelFacts(db,fields).companies,['Việt Á'])
  const choices=store.matchLabel(db,fields);assert.equal(choices[0].variantId,1);assert(choices[0].bestMatch)
  assert.equal(db.prepare('SELECT material FROM products WHERE id=1').get().material,'Gọng nhựa trẻ em')
 })
 check('display merges equivalent names and case-only barcode/model copies but keeps different model codes',()=>{
  const {labelSummary}=load(path.join(root,'src/shared/labelSummary.ts'))
  const fields={...shared.parseLabelText(''),companies:['Hanadi','Công ty Hanadi'],brands:['RONDO','rondo eyewear'],materials:['Gọng nhựa trẻ em','Nhựa'],modelCodes:['BALANCE02 C1','BALANCE02 C7'],barcodes:[{text:'balance02 C1',format:'Code128'}]}
  const summary=labelSummary(fields);assert.equal(summary.material,'Nhựa');assert.equal(summary.company,'Hanadi');assert.equal(summary.brand,'RONDO');assert.equal(summary.code,'BALANCE02 C1, BALANCE02 C7')
 })
 check('uncertain OCR model cannot override a known company and price or receive exact identity priority',()=>{
  fixture();db.prepare("UPDATE products SET sku='UNSURE-C7' WHERE id=2").run()
  const fields={...shared.parseLabelText('Việt Á RISTAKY 480.000\nUNSURE-C7'),trustedModelCodes:[]}
  const choices=store.matchLabel(db,fields);assert(choices.length);assert(choices.every(c=>c.supplierName==='Việt Á'));assert(choices.every(c=>!c.exact))
 })
 check('an uncertain code may order equal suggestions but cannot alone create a best-match badge',()=>{
  fixture();db.prepare("UPDATE products SET sku='UNSURE-C7',cost_price=200000 WHERE id=3").run()
  const fields={...shared.parseLabelText('Việt Á RISTAKY 480.000\nUNSURE-C7'),trustedModelCodes:[]}
  const choices=store.matchLabel(db,fields);assert.equal(choices[0].variantId,3);assert(choices.every(c=>!c.bestMatch&&!c.exact))
 })
 check('confirmed OCR models retain exact lookup, while legacy records remain compatible',()=>{
  fixture();const fields={...shared.parseLabelText('88070-C4'),trustedModelCodes:['88070-C4']}
  const choices=store.matchLabel(db,fields);assert.equal(choices[0].variantId,1);assert(choices[0].exact&&choices[0].bestMatch)
  assert(store.matchLabel(db,shared.parseLabelText('88070-C4'))[0].exact)
 })
 check('summary preserves observed identifiers and colors while lookup confidence remains separate',()=>{
  const {labelSummary}=load(path.join(root,'src/shared/labelSummary.ts'))
  const f={...shared.parseLabelText('BALANCE02 C1\nBALANCE02 C7\nUNSURE-C5'),trustedModelCodes:['BALANCE02 C1','BALANCE02 C7']}
  assert.equal(labelSummary(f).code,'BALANCE02 C1, BALANCE02 C7, UNSURE-C5');assert(f.modelCodes.includes('UNSURE-C5'))
  // No confident code: every observed code is still shown (order follows the OCR text).
  assert.deepEqual(labelSummary({...f,trustedModelCodes:[]}).code.split(', ').sort(),['BALANCE02 C1','BALANCE02 C7','UNSURE-C5'])
  const merged=shared.mergeLabelSides([f,{...shared.parseLabelText(''),trustedModelCodes:[]}]);assert.deepEqual(merged.trustedModelCodes,['BALANCE02 C1','BALANCE02 C7'])
 })
 console.log(JSON.stringify({suite:'scan-integrity',passed}))
}finally{db?.close()}
