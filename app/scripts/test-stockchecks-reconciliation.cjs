/* Real SQLite checks for physical counts, source deltas, aliases and type correction. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
const Database=require('better-sqlite3'),root=path.resolve(__dirname,'..'),cache=new Map(),db=new Database(':memory:')
function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;const mod={exports:{}};cache.set(file,mod)
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
 const req=name=>name.startsWith('.')?load(path.resolve(path.dirname(file),name+'.ts')):require(name)
 new Function('require','module','exports',code)(req,mod,mod.exports);return mod.exports}
const lib=name=>load(path.join(root,'src/main/lib',name+'.ts'))
let passed=0
function check(name,fn){fn();passed++;console.log('PASS',name)}
function snapshot(){return JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(({name})=>[name,db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]))}
try{
 db.pragma('foreign_keys=ON');db.exec(fs.readFileSync(path.join(root,'src/main/db/schema.sql'),'utf8'))
 db.exec(`CREATE TABLE activity_log(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at TEXT DEFAULT(datetime('now')),entity_type TEXT,entity_id INTEGER,entity_name TEXT,action TEXT,field TEXT,old_value TEXT,new_value TEXT,note TEXT);
 INSERT INTO categories(id,name,group_name) VALUES(1,'Gọng nhựa','Gọng'),(8,'Tròng kính','Tròng');
 INSERT INTO products(id,name,sku,category_id,cost_price,sale_price) VALUES(1,'Frame','F1',1,10,20),(2,'Lens','L1',8,10,20),(3,'Legacy lens','L2',8,0,20);
 INSERT INTO variants(id,product_id,sku) VALUES(1,1,'F1'),(2,2,'L1'),(3,3,'L2');
 INSERT INTO inventory(variant_id,quantity) VALUES(1,5),(2,5),(3,-6);
 INSERT INTO lens_stock(id,product_id,sph,cyl,quantity) VALUES(1,2,'-1.25','0',3),(2,2,'-2.5','0',2);`)
 const checks=lib('stockChecks'),lens=lib('lens');checks.ensureStockCheckSchema(db)
 const line=(source,sourceId,expectedQuantity,actualQuantity)=>({source,sourceId,expectedQuantity,actualQuantity})
 const request=(clientKey,lines,apply=true)=>({clientKey,lines,apply,note:'Đếm thực tế bởi kiểm thử'})
 check('counting items distinguishes matrix degrees from old aggregate stock and reports negative books',()=>{
  const rows=checks.stockCheckItems(db);assert.equal(rows.length,4);assert(!rows.some(row=>row.source==='inventory'&&row.sourceId===2));assert.equal(rows.find(row=>row.productId===3).quantity,-6)
 })
 check('save comparison records the counted difference without changing any stock',()=>{
  const saved=checks.saveStockCheck(db,request('compare-only-0001',[line('inventory',1,5,6)],false));assert.equal(saved.applied,false)
  assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity,5)
  assert.equal(db.prepare('SELECT difference FROM stock_check_lines WHERE check_id=?').get(saved.id).difference,1)
 })
 const applyRequest=request('apply-count-00001',[line('inventory',1,5,4),line('lens',1,3,0),line('inventory',3,-6,2)])
 check('physical counts can resolve a negative legacy balance and resync lens totals atomically',()=>{
  checks.saveStockCheck(db,applyRequest)
  assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity,4)
  assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=3').get().quantity,2)
  assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=2').get().quantity,2)
  assert.equal(db.prepare('SELECT quantity FROM lens_stock WHERE id=1').get().quantity,0)
  assert.equal(lens.normalizeAllLensStockRows(db),0);assert.equal(db.prepare('SELECT quantity FROM lens_stock WHERE id=1').get().quantity,0)
 })
 check('replaying the same count request is idempotent and a changed payload cannot reuse its key',()=>{
  const before=snapshot(),again=checks.saveStockCheck(db,applyRequest);assert.equal(again.duplicate,true);assert.equal(snapshot(),before)
  assert.throws(()=>checks.saveStockCheck(db,{...applyRequest,note:'Khác nội dung'}),/nội dung khác/);assert.equal(snapshot(),before)
 })
 check('stale counts, duplicate rows, fractions and matrix aggregate writes are rejected without changes',()=>{
  for(const lines of [[line('inventory',1,5,6)],[line('inventory',1,4,6),line('inventory',1,4,6)],[line('inventory',1,4,0.5)],[line('inventory',1,4,-1)],[line('inventory',2,2,5)]]){
   const before=snapshot();assert.throws(()=>checks.saveStockCheck(db,request('invalid-count-'+passed+JSON.stringify(lines).length,lines)));assert.equal(snapshot(),before)
  }
 })
 check('a later invalid price rolls back stock, check records and activity logs together',()=>{
  db.prepare("UPDATE products SET sale_price='bad' WHERE id=2").run();const before=snapshot()
  assert.throws(()=>checks.saveStockCheck(db,request('rollback-count-0001',[line('inventory',1,4,8),line('lens',2,2,4)])));assert.equal(snapshot(),before)
  db.prepare('UPDATE products SET sale_price=20 WHERE id=2').run()
 })
 const {ImportReconciliation}=lib('importReconciliation')
 const origin={sheet:'Công ty 101',row:4},payload=quantity=>({sku:'F1',cost:10,sale:20,quantity})
 function session(strategy='sync',time='2026-10-24T12:00',baseline=false){return new ImportReconciliation(db,'test',strategy,time,baseline)}
 check('source snapshot deltas preserve sales made independently in the application',()=>{
  let review=session(),ticket=review.begin('inventory',['F1'],payload(10),origin)
  assert.equal(review.snapshot(ticket,0,10,false),10);review.finish(ticket,{variantId:1})
  review=session('sync','2026-10-25T10:00');ticket=review.begin('inventory',['F1'],payload(12),origin)
  assert.equal(review.snapshot(ticket,8,12,true),10);review.finish(ticket,{variantId:1})
 })
 check('append skips unchanged source stock and rejects a changed stock snapshot',()=>{
  let review=session('append','2026-10-25T11:00'),ticket=review.begin('inventory',['F1'],payload(12),origin)
  assert.equal(review.snapshot(ticket,9,12,true),9);assert.equal(ticket.report.status,'old')
  review=session('append','2026-10-25T11:00');ticket=review.begin('inventory',['F1'],payload(13),origin)
  assert.equal(review.snapshot(ticket,9,13,true),null);assert.equal(ticket.report.status,'conflict')
  review=session('sync','2026-10-25T11:00');ticket=review.begin('inventory',['empty-cell'],payload(0),origin);assert.equal(review.snapshot(ticket,0,0,false),0);review.finish(ticket,{productId:2})
  review=session('append','2026-10-25T12:00');ticket=review.begin('inventory',['empty-cell'],payload(1),origin);assert.equal(review.snapshot(ticket,0,1,false),null)
 })
 check('unknown baseline requires explicit review; old snapshots and negative projected stock are blocked',()=>{
  let review=session(),ticket=review.begin('inventory',['new'],payload(4),origin)
  assert.equal(review.snapshot(ticket,7,4,true),null)
  review=session('sync','2026-10-24T12:00',true);ticket=review.begin('inventory',['new'],payload(4),origin);assert.equal(review.snapshot(ticket,7,4,true),4)
  review=session('sync','2026-10-24T12:00');ticket=review.begin('inventory',['F1'],payload(12),origin);assert.equal(review.snapshot(ticket,9,12,true),null)
  review=session('sync','2026-10-25T11:00');ticket=review.begin('inventory',['F1'],payload(0),origin);assert.equal(review.snapshot(ticket,1,0,true),null)
 })
 check('changed catalog prices do not silently become stock-only updates',()=>{
  const review=session('sync','2026-10-25T11:00'),ticket=review.begin('inventory',['F1'],{...payload(12),cost:11},origin)
  assert.equal(review.snapshot(ticket,9,12,true),null);assert.equal(ticket.report.status,'conflict')
 })
 check('optical category spelling is corrected only for a unique known type',()=>{
  const {normalizeOpticalType}=load(path.join(root,'src/shared/opticalTypes.ts'))
  for(const text of ['GỌNG NHƯA','gong nhua','Gọng nhự','GỌNG NHỰA'])assert.equal(normalizeOpticalType(text),'Gọng nhựa')
  assert.equal(normalizeOpticalType('SEROVA'),'SEROVA');assert.equal(normalizeOpticalType('G'),'G')
 })
 check('product and stock-power aliases are exact, supplier scoped and separate from clinical input',()=>{
  const aliases=lib('productAliases');db.exec(aliases.PRODUCT_ALIAS_SCHEMA)
  db.prepare('INSERT INTO product_aliases VALUES(?,?,?,?,?)').run('OLD-SKU',14,1,1,JSON.stringify({power_aliases:{'-35|0':{sph:'-3.5',cyl:'0'}}}))
  assert.equal(aliases.productAlias(db,'OLD-SKU',14).productId,1);assert.equal(aliases.productAlias(db,'OLD-SKU',8),null)
  assert.deepEqual(aliases.productPowerAlias(db,1,'-35','0'),{sph:'-3.5',cyl:'0',aliased:true})
  assert.equal(aliases.productPowerAlias(db,2,'-35','0').sph,'-35')
 })
 console.log(`PASS ${passed} physical count/reconciliation cases; isolated SQLite only.`)
}finally{db.close()}
