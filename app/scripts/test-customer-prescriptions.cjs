/* Isolated handler regression tests. Run through scripts/test-security.mjs. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const Database = require('better-sqlite3')
const root = path.resolve(__dirname, '..')
const handlers = new Map(), cache = new Map()
let db, count = 0
function load(file) {
  file = path.resolve(file)
  if (cache.has(file)) return cache.get(file).exports
  const module = { exports: {} }; cache.set(file, module)
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const localRequire = name => {
    if (name === 'electron') return { ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) } }
    if (name === '../db') return { rawDb: () => db }
    if (name.startsWith('.')) {
      const candidate = path.resolve(path.dirname(file), name)
      for (const resolved of [candidate+'.ts',path.join(candidate,'index.ts')]) if (fs.existsSync(resolved)) return load(resolved)
    }
    return require(name)
  }
  new Function('require','module','exports','__filename','__dirname',code)(localRequire,module,module.exports,file,path.dirname(file))
  return module.exports
}
const power = load(path.join(root,'src/shared/lensPower.ts'))
const rx = load(path.join(root,'src/main/lib/prescriptions.ts'))
const identity = load(path.join(root,'src/main/lib/customerData.ts'))
const check = (fn, label) => { fn(); count++; }
for (const [raw,expected] of [['-125','-1.25'],['-050','-0.5'],['+250','+2.5'],['− 1,25','-1.25'],['-028','-0.28'],['-35','-35'],['0','0'],['-0','0']]) {
  check(() => assert.equal(power.normalizePowerInput(raw),expected), raw)
}
for (const input of ['1e3','0x10','1.2.5','NaN','Infinity',{},true,NaN,'999999999999999999','0.0000001']) check(() => assert.throws(() => power.normalizePowerInput(input)))
check(() => assert.equal(power.normalizePowerInput('-0.000001'),'-0.000001'))
check(() => assert.equal(power.formatPowerInput('-0.125'),'-0.125'))
check(() => assert.equal(power.formatPowerInput('-125'),'-1.25'))
check(() => assert.equal(power.formatPowerInput('+125'),'1.25'))
check(() => assert.equal(rx.hasPrescription({ customerId: 1, date: '2026-10-25', measuredBy: 'A', lensType: 'single' }),false))
check(() => assert.equal(rx.hasPrescription({ sphOd:'0' }),true))
check(() => assert.deepEqual([rx.normalizePrescriptionInput({sphOd:'-125',cylOd:'+050',axisOd:'160',pd:'60'}).sphOd,
  rx.normalizePrescriptionInput({cylOd:'+050'}).cylOd],['-1.25','+0.5']))
for (const input of [{axisOd:'181'},{axisOs:'1.5'},{pd:'6000'},{pd:'31/'},{sphOd:'1e3'}]) check(() => assert.throws(() => rx.normalizePrescriptionInput(input)))
for (const [raw,expected] of [
  ['PHẢI -125 -050 TRÁI -00 - 1',{sphOd:'-1.25',cylOd:'-0.5',sphOs:'0',cylOs:'-1'}],
  ['P+075 -125X80',{sphOd:'+0.75',cylOd:'-1.25',axisOd:'80',sphOs:null}],
  ['T-1-050x94',{sphOd:null,sphOs:'-1',cylOs:'-0.5',axisOs:'94'}],
  ['P-125-050X160 T-200 PD60',{sphOd:'-1.25',cylOd:'-0.5',axisOd:'160',sphOs:'-2',pd:'60'}],
  ['P KO ĐỘ T-125',{sphOd:'0',sphOs:'-1.25'}],
  ['CẬN 3 CHO 2 MẮT',{sphOd:'-3',sphOs:'-3'}],
  ['HAI MẮT CẬN 050 PD60',{sphOd:'-0.5',sphOs:'-0.5',pd:'60'}],
  ['PHẢI -075 TRÁI VIỄN 050',{sphOd:'-0.75',sphOs:'+0.5'}],
  ['P+125 ASX160',{sphOd:'+1.25',axisOd:null}],
  ['P-125 T125',{sphOd:'-1.25',sphOs:null}],
  ['T-100X94',{sphOs:null,cylOs:null,axisOs:'94'}],
  ['P-125 P-250',{sphOd:null}],
  ['P+150/175',{sphOd:'+1.5',cylOd:null,addOd:null}],
  ['MẮT -3 VÀ -2',{sphOd:null,sphOs:null}],
  ['ASX160 UV400 600K',{sphOd:null,sphOs:null,axisOd:null}],
  ['PD60 PD61 PD60',{pd:null}]
]) check(() => { const parsed=rx.parsePrescription(raw); assert.equal(parsed.note,raw); for(const [key,value] of Object.entries(expected)) assert.equal(parsed[key],value,`${raw} / ${key}`) })
check(() => assert.equal(rx.normalizePrescriptionInput({note:'P-125 T-200 PD60'}).sphOd,'-1.25'))
check(() => assert.equal(identity.normalizePhone('+84 912 345 678'),'0912345678'))
check(() => assert.equal(identity.normalizePhone('0912345678 / 0987654321'),'0912345678 / 0987654321'))
check(() => assert.throws(() => identity.normalizePhone('0912345678 abc')))
load(path.join(root,'src/main/ipc/customers.ts')).registerCustomers()
load(path.join(root,'src/main/ipc/sales.ts')).registerSales()
db = new Database(':memory:'); db.pragma('foreign_keys=ON')
db.exec(fs.readFileSync(path.join(root,'src/main/db/schema.sql'),'utf8'))
db.exec(`CREATE TABLE activity_log(id INTEGER PRIMARY KEY,created_at TEXT DEFAULT(datetime('now')),entity_type TEXT,entity_id INTEGER,entity_name TEXT,action TEXT,field TEXT,old_value TEXT,new_value TEXT,note TEXT);
 INSERT INTO categories(id,name,group_name) VALUES(1,'Gọng','Gọng');
 INSERT INTO products(id,name,category_id,sale_price) VALUES(1,'Frame',1,100);
 INSERT INTO variants(id,product_id) VALUES(1,1);
 INSERT INTO inventory(variant_id,quantity) VALUES(1,10);`)
const invoke = (channel,...args) => handlers.get(channel)({},...args)
const snapshot = () => JSON.stringify(['customers','prescriptions','invoices','invoice_items','inventory','activity_log'].map(t=>[t,db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()]))
const rejected = (fn) => { const before=snapshot(); const result=fn(); assert.ok(result?.error); assert.equal(snapshot(),before); count++; return result }
const created=invoke('customers:create',{name:'  CÔ   MAI  ',phone:'+84 912 345 678',note:'Giữ ghi chú'})
check(() => { assert.equal(created.name,'CÔ MAI'); assert.equal(created.phone,'0912345678') })
rejected(() => invoke('customers:create',{name:'CÔ MAI',phone:'0912345678'}))
check(() => assert.ok(invoke('customers:create',{name:'CHÚ NAM',phone:'0912345678'}).id))
rejected(() => invoke('customers:create',{name:' ',phone:'0912345678'}))
rejected(() => invoke('customers:create',{name:'A',phone:'<script>'}))
check(() => assert.equal(invoke('customers:list','%').length,0))
const raw='P-125-050X80 T-200 PD60'
const moved=invoke('customers:create',{name:'B',address:raw,note:'Ghi chú trước'})
check(() => {
  assert.ok(moved.movedPrescription); assert.equal(moved.address,null); assert.ok(moved.note.includes(raw)); assert.ok(moved.note.includes('Ghi chú trước'))
  const saved=db.prepare('SELECT * FROM prescriptions WHERE customer_id=?').get(moved.id)
  assert.equal(saved.sph_od,'-1.25'); assert.equal(saved.cyl_od,'-0.5'); assert.equal(saved.date,null); assert.ok(saved.note.includes(raw))
})
rejected(() => invoke('customers:delete',moved.id))
rejected(() => invoke('prescriptions:create',{customerId:created.id}))
rejected(() => invoke('prescriptions:create',{customerId:999,sphOd:'-125'}))
rejected(() => invoke('prescriptions:create',{customerId:created.id,axisOd:'181'}))
const measured=invoke('prescriptions:create',{customerId:created.id,sphOd:'-125',cylOd:'+050',axisOd:'80',pd:'60'})
check(() => { assert.equal(measured.sph_od,'-1.25'); assert.equal(measured.cyl_od,'+0.5'); assert.equal(measured.axis_od,'80') })
const sale=invoke('sales:create',{customerName:' CÔ  MAI ',customerPhone:'+84 912345678',prescription:{sphOd:'-125',cylOd:'+050'},items:[{variantId:1,lineType:'Gọng',quantity:1,unitPrice:100}]})
check(() => { assert.ok(!sale.error,sale.error); assert.equal(db.prepare('SELECT customer_id FROM invoices WHERE id=?').get(sale.id).customer_id,created.id); assert.equal(db.prepare('SELECT count(*) n FROM customers WHERE phone=?').get('0912345678').n,2) })
const linked=db.prepare('SELECT * FROM prescriptions WHERE invoice_id=?').get(sale.id)
check(() => assert.equal(linked.sph_od,'-1.25'))
rejected(() => invoke('prescriptions:delete',linked.id))
const orphan=invoke('prescriptions:create',{customerId:created.id,sphOd:'-050'})
db.prepare('UPDATE invoice_items SET prescription_id=? WHERE invoice_id=?').run(orphan.id,sale.id)
rejected(() => invoke('prescriptions:delete',orphan.id))
db.exec(`CREATE TRIGGER test_audit_failure BEFORE INSERT ON activity_log BEGIN SELECT RAISE(ABORT,'audit failure'); END;`)
rejected(() => invoke('prescriptions:create',{customerId:created.id,sphOd:'-250'}))
rejected(() => invoke('customers:update',created.id,{name:'Changed',phone:'0912345678'}))
db.exec('DROP TRIGGER test_audit_failure')
check(() => assert.equal(db.pragma('integrity_check',{simple:true}),'ok'))
check(() => assert.deepEqual(db.pragma('foreign_key_check'),[]))
db.close()
console.log(`PASS ${count} customer/prescription security and normalization cases`)
