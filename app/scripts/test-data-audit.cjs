/* Read-only DataAudit checks with a real isolated SQLite database; no live data. */
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const Database = require('better-sqlite3')
const root = path.resolve(__dirname, '..'), db = new Database(':memory:'), handlers = new Map(), cache = new Map()
function load(file) {
  file = path.resolve(file)
  if (cache.has(file)) return cache.get(file).exports
  const mod = { exports: {} }; cache.set(file, mod)
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const req = name => {
    if (name === 'electron') return { ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) } }
    if (name === '../db') return { rawDb: () => db }
    if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'))
    return require(name)
  }
  new Function('require', 'module', 'exports', code)(req, mod, mod.exports)
  return mod.exports
}
function snapshot() {
  return JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()
    .map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]))
}
try {
  db.exec(fs.readFileSync(path.join(root, 'src/main/db/schema.sql'), 'utf8'))
  db.pragma('foreign_keys=OFF') // Deliberately build legacy corruption for the read-only audit.
  if (!db.pragma('table_info(invoice_items)').some(column => column.name === 'stock_source')) db.exec('ALTER TABLE invoice_items ADD COLUMN stock_source TEXT')
  db.exec(`INSERT INTO categories(id,name,group_name) VALUES(1,'Frame','Gọng'),(2,'Lens','Tròng');
    INSERT INTO products(id,name,category_id,sale_price) VALUES(1,'Frame',1,'not_money'),(2,'Lens',2,100);
    INSERT INTO variants(id,product_id,extra_price) VALUES(1,1,-5),(2,2,0);
    INSERT INTO inventory(variant_id,quantity) VALUES(1,0.5),(2,0);
    INSERT INTO lens_stock(product_id,sph,cyl,quantity) VALUES(2,'-1','0',0.25);
    INSERT INTO customers(id,name,phone,address,birthday) VALUES
      (1,'Same Person','0912345678',NULL,NULL),(2,' SAME   PERSON ','+84912345678',NULL,NULL),
      (3,'Different family member','0912345678',NULL,NULL),(4,'Address wrong','0923456789','P-125 T-250 PD62',NULL),
      (5,'Future birthday',NULL,NULL,'2099-01-01'),(6,'Wrong phone','21',NULL,NULL),(7,'   ',NULL,NULL,NULL);
    INSERT INTO invoices(id,code,date,customer_id,total,discount,final_total,paid,source) VALUES
      (1,'DUP','',1,100,0,100,100,'pos'),(2,'dup ','2026-02-30',3,100,150,0,100,'pos'),(3,'FUTURE','2099-01-01',4,10,0,10,0,'pos');
    INSERT INTO prescriptions(id,customer_id,invoice_id,date,note) VALUES(1,2,1,NULL,'Mismatch'),(2,1,1,NULL,'Correct owner');
    INSERT INTO invoice_items(id,invoice_id,variant_id,prescription_id,quantity,unit_price,amount,stock_source) VALUES
      (1,1,1,1,1,100,100,NULL),(2,2,1,2,0.5,3,20,'inventory');
    INSERT INTO stock_in(id,date,total) VALUES(1,'',20);
    INSERT INTO stock_in_items(id,stock_in_id,variant_id,quantity,cost_price,amount) VALUES(1,1,1,1.5,3,20);
    INSERT INTO supplier_debts(stock_in_id,payable,paid,remaining) VALUES(1,100,40,99);`)
  db.prepare('INSERT INTO customers(name,phone,address) VALUES(?,?,?)').run('Legacy binary fields', Buffer.from('xx'), Buffer.from('P-125 T-250 PD62'))
  db.prepare("INSERT INTO invoice_items(invoice_id,variant_id,quantity,unit_price,amount,stock_source) VALUES(3,1,1,?,?,'inventory')").run(Infinity, 'bad amount')
  const duplicate = db.prepare("INSERT INTO customers(name,phone) VALUES('Large duplicate group','0999999999')")
  db.transaction(() => { for (let i = 0; i < 85; i++) duplicate.run() })()
  db.prepare("INSERT INTO prescriptions(customer_id,date,note) VALUES(999999,'','Orphan source')").run()
  load(path.join(root, 'src/main/ipc/dataAudit.ts')).registerDataAudit()
  const before = snapshot(), result = handlers.get('dataAudit:run')({}), issues = new Map(result.issues.map(issue => [issue.id, issue]))
  assert.equal(snapshot(), before, 'audit must not mutate any table, ID sequence, or source record')
  for (const id of ['customer-duplicate-identity', 'customer-shared-phone', 'customer-phone-format', 'customer-address-prescription', 'customer-blank-name',
    'invalid-business-date', 'missing-business-date', 'future-business-date', 'foreign-key-violations',
    'prescription-invoice-customer-mismatch', 'invoice-line-prescription-mismatch', 'invalid-money-values',
    'invalid-quantity-values', 'line-amount-mismatch', 'invoice-payment-balance', 'supplier-debt-balance', 'duplicate-invoice-code', 'legacy-refund-stock-source']) {
    assert(issues.has(id), `missing audit issue ${id}`)
  }
  assert.equal(issues.get('customer-duplicate-identity').count, 87, 'count all customer records, not only examples/groups')
  assert.equal(issues.get('customer-duplicate-identity').rows.length, 80)
  assert.equal(issues.get('customer-shared-phone').count, 3)
  assert.equal(issues.get('duplicate-invoice-code').count, 2)
  assert.equal(issues.get('legacy-refund-stock-source').count, 1)
  assert.equal(issues.get('prescription-invoice-customer-mismatch').count, 1)
  assert.equal(issues.get('invoice-line-prescription-mismatch').count, 2)
  assert(issues.get('invalid-money-values').rows.some(row => row.source === 'invoice_items'))
  assert(issues.get('future-business-date').rows.some(row => row.source === 'customers.birthday'))
  db.exec('ALTER TABLE invoice_items DROP COLUMN stock_source')
  const legacyBefore = snapshot(), legacy = handlers.get('dataAudit:run')({})
  assert.equal(snapshot(), legacyBefore)
  assert.equal(legacy.issues.find(issue => issue.id === 'legacy-refund-stock-source').count, 3)
  const paged=handlers.get('dataAudit:run')({}, {issueId:'customer-duplicate-identity',offset:80})
  const tail=paged.issues.find(issue=>issue.id==='customer-duplicate-identity')
  assert.equal(tail.count,87);assert.equal(tail.rows.length,7)
  assert(!tail.rows.some(row=>issues.get('customer-duplicate-identity').rows.some(first=>first.customerId===row.customerId)))
  assert.throws(()=>handlers.get('dataAudit:run')({}, {issueId:'customer-duplicate-identity',offset:-1}))
  const full=handlers.get('dataAudit:run')({}, {all:true})
  assert.equal(full.issues.find(issue=>issue.id==='customer-duplicate-identity').rows.length,87,'an export must hold every row, not the first page')
  assert(full.issues.every(issue=>issue.rows.length===issue.count));assert.equal(full.issueCount,legacy.issueCount)
  assert.throws(()=>handlers.get('dataAudit:run')({}, {all:'yes'}))
  const product=Number(db.prepare("INSERT INTO products(name,cost_price,sale_price) VALUES('Review product',100,50)").run().lastInsertRowid)
  const review=handlers.get('dataAudit:run')({})
  assert(review.issues.find(issue=>issue.id==='product-missing-category').rows.some(row=>row.productId===product))
  assert(review.issues.find(issue=>issue.id==='product-cost-above-price').rows.some(row=>row.productId===product))
  console.log('DataAudit regression checks passed: 20 categories, read-only snapshots, full counts/pagination, catalog review and legacy fallback.')
} finally { db.close() }
