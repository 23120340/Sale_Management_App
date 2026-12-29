/* Runs under Electron's Node ABI, with real in-memory SQLite and registered IPC handlers.
 * ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe scripts/test-data-integrity.cjs
 * No customer database is opened. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
const Database = require('better-sqlite3')
const root = path.resolve(__dirname, '..')
const handlers = new Map()
let db
const cache = new Map()

function load(file) {
  file = path.resolve(file)
  if (cache.has(file)) return cache.get(file).exports
  const module = { exports: {} }
  cache.set(file, module)
  const testExport = file === path.join(root, 'src/main/db/index.ts') ? '\nexports.__migrateForTest = migrate;\n' : ''
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8') + testExport, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  }).outputText
  const localRequire = (name) => {
    if (name === 'electron') return { app: { getPath: () => path.join(require('node:os').tmpdir(), 'sale-data-integrity-khong-co') }, ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) } }
    if (name === '../db') return { rawDb: () => db }
    if (name.endsWith('?raw')) return { default: fs.readFileSync(path.resolve(path.dirname(file), name.slice(0, -4)), 'utf8') }
    if (name.startsWith('.')) {
      const candidate = path.resolve(path.dirname(file), name)
      const resolved = [candidate + '.ts', path.join(candidate, 'index.ts')].find((p) => fs.existsSync(p))
      if (resolved) return load(resolved)
    }
    return require(name)
  }
  new Function('require', 'module', 'exports', '__filename', '__dirname', source)(localRequire, module, module.exports, file, path.dirname(file))
  return module.exports
}

for (const [name, registration] of [
  ['sales', 'registerSales'], ['variants','registerVariants'], ['stockin', 'registerStockIn'], ['products', 'registerProducts'],
  ['suppliers', 'registerSuppliers'], ['brands', 'registerBrands'], ['categories', 'registerCategories'], ['lens', 'registerLens']
]) load(path.join(root, 'src/main/ipc', name + '.ts'))[registration]()
const lens = load(path.join(root, 'src/main/lib/lens.ts'))
const invoke = (name, ...args) => handlers.get(name)({}, ...args)

function fixture() {
  if (db) db.close()
  db = new Database(':memory:')
  db.pragma('foreign_keys=ON')
  db.exec(fs.readFileSync(path.join(root, 'src/main/db/schema.sql'), 'utf8'))
  db.exec(`CREATE TABLE activity_log(id INTEGER PRIMARY KEY,created_at TEXT DEFAULT(datetime('now')),entity_type TEXT,entity_id INTEGER,
    entity_name TEXT,action TEXT,field TEXT,old_value TEXT,new_value TEXT,note TEXT);
    INSERT INTO categories(id,name,group_name) VALUES(1,'Gọng nhựa','Gọng'),(8,'Tròng kính','Tròng');
    INSERT INTO suppliers(id,name) VALUES(1,'Supplier');
    INSERT INTO brands(id,name,supplier_id) VALUES(1,'Brand',1);
    INSERT INTO customers(id,name,points) VALUES(1,'Customer',0);
    INSERT INTO products(id,name,category_id,brand_id,supplier_id,cost_price,sale_price,lens_type,status) VALUES
      (1,'Frame',1,1,1,100,200,NULL,'active'),(2,'Single lens',8,NULL,NULL,50,100,NULL,'active'),
      (3,'Multi lens',8,NULL,NULL,50,100,'multi','active'),(4,'Inactive frame',1,NULL,NULL,100,200,NULL,'inactive');
    INSERT INTO variants(id,product_id) VALUES(1,1),(2,2),(3,3),(4,4),(23,2);
    INSERT INTO inventory(variant_id,quantity) VALUES(1,5),(2,2),(3,2),(4,3),(23,0);
    INSERT INTO lens_stock(product_id,sph,cyl,quantity) VALUES(2,'-1','0',2);
    INSERT INTO lens_stock(product_id,sph,cyl,add_power,eye,quantity) VALUES(3,'0','','2','L',1),(3,'0','','2','R',1);`)
}
function snapshot() {
  return JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]))
}
let count = 0
function rejectUnchanged(fn, label) {
  const before = snapshot()
  let rejected = false
  try { const result = fn(); rejected = Boolean(result && result.error) } catch (error) { rejected = true; assert.ok(error.message) }
  assert.ok(rejected, `must reject: ${label}`)
  assert.equal(snapshot(), before, `must rollback all writes: ${label}`)
  count++
}
function success(fn, label) {
  const result = fn()
  assert.ok(!result?.error, `${label}: ${result?.error}`)
  count++
  return result
}
const frame = (overrides = {}) => ({ variantId: 1, lineType: 'Gọng', quantity: 1, unitPrice: 200, ...overrides })
const sale = (overrides = {}) => ({ items: [frame()], ...overrides })
const stock = (overrides = {}) => ({ supplierId: 1, items: [{ variantId: 1, quantity: 1, costPrice: 100 }], ...overrides })

fixture()
for (const quantity of [-1, 0, 0.5, NaN, Infinity, '', true]) {
  rejectUnchanged(() => invoke('sales:create', sale({ items: [frame({ quantity })] })), `sale quantity ${String(quantity)}`)
  rejectUnchanged(() => invoke('stockin:create', stock({ items: [{ variantId: 1, quantity, costPrice: 100 }] })), `stockin quantity ${String(quantity)}`)
}
for (const unitPrice of [-1, NaN, Infinity, '', true]) rejectUnchanged(() => invoke('sales:create', sale({ items: [frame({ unitPrice })] })), `sale price ${String(unitPrice)}`)
for (const field of ['discount', 'paid']) {
  for (const value of [-1, NaN, Infinity, true]) rejectUnchanged(() => invoke('sales:create', sale({ [field]: value })), `invalid ${field}`)
}
for (const data of [sale({ discount: 201 }), sale({ paid: 201 }), sale({ customerId: 999 }), sale({ date: '2026-02-30' }),
  sale({ items: [] }), sale({ items: [frame({ variantId: 999 })] }), sale({ items: [frame({ variantId: 4 })] }),
  sale({ items: [frame({ productId: 2 })] }), sale({ items: [frame({ quantity: 6 })] }),
  sale({ customerName: 'Must roll back', items: [frame({ quantity: 3 }), frame({ quantity: 3 })] }),
  sale({ items: [frame({ variantId: 2, lineType: 'Gọng' })] }),
  sale({ items: [frame({ variantId: 2, lineType: 'Tròng' })] }),
  sale({ items: [frame({ variantId: 2, lineType: 'Tròng', sph: '-2', cyl: '0' })] }),
  sale({ items: [frame({ variantId: 3, lineType: 'Tròng', sph: '0', addPower: '2', eye: 'X' })] })]) {
  rejectUnchanged(() => invoke('sales:create', data), 'invalid/oversold/misclassified sale')
}
const invoice = success(() => invoke('sales:create', sale({ customerId: 1, items: [frame({ quantity: 2 })] })), 'valid sale')
assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity, 3)
success(() => invoke('sales:delete', invoice.id), 'sale delete refunds exact quantity')
assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity, 5)
rejectUnchanged(() => invoke('sales:delete', invoice.id), 'double delete cannot refund twice')
const rxInvoice = success(() => invoke('sales:create', sale({ customerId: 1,
  prescription: { sphOd: '-125', cylOd: '0', axisOd: '90', pd: '60', note: 'Keep examination history' } })), 'sale with examination')
const examination = db.prepare('SELECT id FROM prescriptions WHERE invoice_id=?').get(rxInvoice.id)
assert.ok(examination)
success(() => invoke('sales:delete', rxInvoice.id), 'delete invoice preserves examination')
assert.equal(db.prepare('SELECT invoice_id FROM prescriptions WHERE id=?').get(examination.id).invoice_id, null)
const imported = db.prepare("INSERT INTO invoices(source,total,final_total) VALUES('xuat-gong',100,100)").run()
db.prepare('INSERT INTO invoice_items(invoice_id,variant_id,line_type,quantity,unit_price,amount) VALUES(?,?,?,2,50,100)')
  .run(Number(imported.lastInsertRowid), 1, 'Gọng')
const inventoryBeforeImportDelete = db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity
const importedDelete = success(() => invoke('sales:delete', Number(imported.lastInsertRowid)), 'imported invoice delete does not refund')
assert.equal(importedDelete.restockedInventory, false)
assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity, inventoryBeforeImportDelete)
const withMissingInventory = success(() => invoke('sales:create', sale()), 'create before missing inventory check')
db.prepare('DELETE FROM inventory WHERE variant_id=1').run()
rejectUnchanged(() => invoke('sales:delete', withMissingInventory.id), 'cannot erase invoice when refund inventory missing')
db.prepare('INSERT INTO inventory(variant_id,quantity) VALUES(1,4)').run()
success(() => invoke('sales:delete', withMissingInventory.id), 'refund once inventory repaired')
const legacy = success(() => invoke('sales:create', sale()), 'create legacy mode fixture')
db.prepare('UPDATE invoice_items SET stock_source=NULL WHERE invoice_id=?').run(legacy.id)
rejectUnchanged(() => invoke('sales:delete', legacy.id), 'legacy unproven deduction must not manufacture stock')
db.prepare("UPDATE invoice_items SET stock_source='inventory' WHERE invoice_id=?").run(legacy.id)
success(() => invoke('sales:delete', legacy.id), 'known inventory source refunds')
const overflowRefund = success(() => invoke('sales:create', sale()), 'create before overflow refund check')
db.prepare('UPDATE inventory SET quantity=? WHERE variant_id=1').run(Number.MAX_SAFE_INTEGER)
rejectUnchanged(() => invoke('sales:delete', overflowRefund.id), 'refund prevents unsafe integer overflow')
db.prepare('UPDATE inventory SET quantity=4 WHERE variant_id=1').run()
success(() => invoke('sales:delete', overflowRefund.id), 'refund repaired safe quantity')

const lensInvoice = success(() => invoke('sales:create', sale({ items: [frame({ variantId: 2, lineType: 'Tròng', sph: '-1', cyl: '0', quantity: 2 })] })), 'last lens units')
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM lens_stock WHERE product_id=2').get().n, 0)
assert.equal(db.prepare('SELECT stock_source FROM invoice_items WHERE invoice_id=?').get(lensInvoice.id).stock_source, 'lens')
rejectUnchanged(() => invoke('products:update', 2, { name: 'Single lens', categoryId: 8, lensType: 'multi', costPrice: 50, salePrice: 100 }), 'cannot change lens mode after last degree sold')
db.prepare("UPDATE products SET status='inactive' WHERE id=2").run()
success(() => invoke('sales:delete', lensInvoice.id), 'refund last degree after product archived')
assert.equal(db.prepare('SELECT SUM(quantity) AS n FROM inventory i JOIN variants v ON v.id=i.variant_id WHERE v.product_id=2').get().n, 2)
db.prepare("UPDATE products SET status='active' WHERE id=2").run()
lens.resyncTrongInventory(db, 2)
lens.resyncTrongInventory(db, 2)
assert.equal(db.prepare('SELECT SUM(quantity) AS n FROM inventory i JOIN variants v ON v.id=i.variant_id WHERE v.product_id=2').get().n, 2)
count++
const multiInvoice = success(() => invoke('sales:create', sale({ items: ['L', 'R'].map((eye) =>
  frame({ variantId: 3, lineType: 'Tròng', sph: '0', addPower: '2', eye, unitPrice: 50 })) })), 'two multi eyes deduct independently')
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM lens_stock WHERE product_id=3').get().n, 0)
success(() => invoke('sales:delete', multiInvoice.id), 'multi-eye refund restores both keys')
assert.equal(db.prepare('SELECT SUM(quantity) AS n FROM lens_stock WHERE product_id=3').get().n, 2)

for (const costPrice of [-1, NaN, Infinity, '', true]) rejectUnchanged(() => invoke('stockin:create', stock({ items: [{ variantId: 1, quantity: 1, costPrice }] })), 'invalid stock cost')
rejectUnchanged(() => invoke('stockin:create', stock({ supplierId: 999 })), 'unknown supplier')
rejectUnchanged(() => invoke('stockin:create', stock({ items: [{ variantId: 2, quantity: 1, costPrice: 50 }] })), 'lens cannot bypass degree matrix')
success(() => invoke('stockin:create', stock()), 'valid stockin')
assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity, 6)

for (const qty of [-1, 0.5, NaN, Infinity, true]) rejectUnchanged(() => invoke('lens:setStock', { productId: 2, sph: '-1', cyl: '0', qty }), 'invalid absolute lens qty')
rejectUnchanged(() => invoke('lens:addStock', { productId: 2, sph: '-1', cyl: '0', delta: -3 }), 'lens underflow')
rejectUnchanged(() => invoke('lens:addStockBatch', { productId: 2, entries: [{ sph: '-1', cyl: '0', delta: 1 }, { sph: '-1', cyl: '0', delta: -4 }] }), 'whole batch rollback')
for (const payload of [{ productId: 1, sph: '-1', delta: 1 }, { productId: 2, sph: 'garbage', delta: 1 },
  { productId: 3, sph: '0', addPower: '2', eye: 'X', delta: 1 }, { productId: 2, sph: '-1', addPower: '2', eye: 'L', delta: 1 }]) {
  rejectUnchanged(() => invoke('lens:addStock', payload), 'invalid lens key/type')
}
const priorInputs = db.prepare('SELECT COUNT(*) AS n FROM stock_in').get().n
success(() => invoke('lens:addStock', { productId: 2, sph: '-1', cyl: '0', delta: 1 }), 'single lens add records stock-in')
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stock_in').get().n, priorInputs + 1)
success(() => invoke('lens:addStock', { productId: 2, sph: '-125', cyl: '050', delta: 1 }), 'new lens shorthand becomes correct matrix key')
assert.equal(db.prepare("SELECT quantity FROM lens_stock WHERE product_id=2 AND sph='-1.25' AND cyl='-0.5'").get().quantity, 1)
success(() => invoke('lens:addStock', { productId: 2, sph: '-0.028', cyl: '0', delta: 1 }), 'nonquarter precision preserved')
assert.equal(db.prepare("SELECT quantity FROM lens_stock WHERE product_id=2 AND sph='-0.028'").get().quantity, 1)
success(() => invoke('lens:addStock', { productId: 2, sph: '-1', cyl: '0', delta: -1 }), 'lens decrease creates adjustment document')
const adjustment = db.prepare("SELECT id FROM invoices WHERE source='dieu-chinh' ORDER BY id DESC LIMIT 1").get()
assert.ok(adjustment)
rejectUnchanged(() => invoke('sales:delete', adjustment.id), 'cannot erase adjustment audit document')

const productData = { name: 'New frame', categoryId: 1, supplierId: 1, brandId: 1, quantity: 0, costPrice: 50, salePrice: 100 }
for (const data of [{ ...productData, name: '  ' }, { ...productData, categoryId: 999 }, { ...productData, costPrice: NaN },
  { ...productData, quantity: 0.5 }, { ...productData, categoryId: 8, quantity: 1 }, { ...productData, supplierId: 999 }]) {
  rejectUnchanged(() => invoke('products:create', data), 'invalid product')
}
success(() => invoke('products:create', productData), 'valid product')
rejectUnchanged(() => invoke('products:create', { ...productData, name: '  NEW   FRAME ' }), 'normalized duplicate product')
rejectUnchanged(() => invoke('products:update', 1, { name: 'Frame', categoryId: 1, brandId: 1, supplierId: 1, costPrice: Number.MAX_SAFE_INTEGER, salePrice: 200 }), 'price times inventory overflow')
rejectUnchanged(() => invoke('products:update', 2, { name: 'Single lens', categoryId: 1, costPrice: 50, salePrice: 100 }), 'cannot reclassify degree stock')
const deleted = success(() => invoke('products:delete', 1), 'delete with stock/history archives')
assert.equal(deleted.softDeleted, true)
assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity, 6)
success(() => invoke('products:restore', 1), 'restore archived product')

for (const name of ['suppliers', 'brands', 'categories']) {
  rejectUnchanged(() => invoke(name + ':delete', 1), 'cannot delete referenced ' + name)
  rejectUnchanged(() => invoke(name + ':create', { name: ' ' }), 'empty ' + name)
  rejectUnchanged(() => invoke(name + ':update', 999, { name: 'Missing', groupName: 'Gọng' }), 'missing ' + name)
}
rejectUnchanged(() => invoke('suppliers:create', { name: 'supplier' }), 'case-insensitive duplicate supplier')
rejectUnchanged(() => invoke('brands:create', { name: ' BRAND ', supplierId: 1 }), 'duplicate brand')
rejectUnchanged(() => invoke('brands:create', { name: 'GỌNG NHƯA', supplierId: 1 }), 'category misplaced in brand')
rejectUnchanged(() => invoke('categories:create', { name: 'Tròng kính', groupName: 'Tròng' }), 'duplicate category')
rejectUnchanged(() => invoke('categories:update', 8, { name: 'Tròng kính', groupName: 'Gọng' }), 'cannot change in-use category group')
const unused = success(() => invoke('suppliers:create', { name: 'Unused supplier' }), 'new supplier')
success(() => invoke('suppliers:delete', unused.id), 'delete unused supplier')
for (const channel of ['sales:list', 'sales:items']) {
  for (const limit of [-1, 0, 1.5, Infinity, NaN, 100001, true, '0x10']) {
    rejectUnchanged(() => invoke(channel, { limit }), 'bounded query limit ' + channel)
  }
  rejectUnchanged(() => invoke(channel, { from: '2026-02-30' }), 'invalid filter date')
  rejectUnchanged(() => invoke(channel, { from: '2026-10-25', to: '2026-10-24' }), 'reversed filter dates')
  success(() => invoke(channel, { limit: 10 }), 'valid bounded query')
}
// Absolute edits are atomic across eyes and reject stale snapshots before any write.
fixture()
const editedProduct = { name:'Updated frame',sku:null,categoryId:1,brandId:1,supplierId:1,costPrice:100,salePrice:200,
  stockAdjustment:{newQty:4,expectedQty:5} }
rejectUnchanged(() => invoke('products:update',1,{...editedProduct,stockAdjustment:{newQty:4,expectedQty:999}}), 'stale stock rolls back product metadata')
db.exec("CREATE TRIGGER fail_product_stock BEFORE UPDATE ON inventory BEGIN SELECT RAISE(ABORT,'simulated failure'); END;")
rejectUnchanged(() => invoke('products:update',1,editedProduct), 'late inventory failure rolls back metadata and all audit rows')
db.exec('DROP TRIGGER fail_product_stock')
success(() => invoke('products:update',1,editedProduct), 'product metadata and stock commit together')
assert.equal(db.prepare('SELECT name FROM products WHERE id=1').get().name,'Updated frame')
assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity,4)
const emptyProduct = success(() => invoke('products:create',{name:'Unused detailed frame',sku:'EMPTY-UNDO',categoryId:1,costPrice:0,salePrice:20,quantity:0,color:'Blue',size:'M',description:'Keep exact details'}),'unused product for exact undo')
success(() => invoke('products:delete',emptyProduct.id),'unused product archives')
success(() => invoke('products:restore',emptyProduct.id),'unused product exact restore')
assert.equal(db.prepare('SELECT description FROM products WHERE id=?').get(emptyProduct.id).description,'Keep exact details')
assert.deepEqual(db.prepare('SELECT color,size FROM variants WHERE id=?').get(emptyProduct.variantId),{color:'Blue',size:'M'})
rejectUnchanged(() => invoke('lens:setStockBatch', { productId: 3, entries: [
  { sph: '0', addPower: '2', eye: 'L', qty: 3, expectedQty: 1 },
  { sph: '0', addPower: '2', eye: 'R', qty: 4, expectedQty: 99 }
] }), 'stale second eye preserves both eyes and all documents')
rejectUnchanged(() => invoke('lens:setStockBatch', { productId: 3, entries: [
  { sph: '0', addPower: '2', eye: 'L', qty: 3, expectedQty: 1 },
  { sph: '0', addPower: '2', eye: 'R', qty: -1, expectedQty: 1 }
] }), 'invalid second eye preserves both eyes')
rejectUnchanged(() => invoke('lens:setStockBatch', { productId: 3, entries: [
  { sph: '0', addPower: '2', eye: 'L', qty: 3, expectedQty: 1 },
  { sph: '0.00', addPower: '2.00', eye: 'l', qty: 4, expectedQty: 1 }
] }), 'duplicate normalized degree rejected')
db.exec(`CREATE TRIGGER fail_lens_insert BEFORE INSERT ON lens_stock WHEN NEW.eye='R' BEGIN SELECT RAISE(ABORT,'simulated failure'); END;
  CREATE TRIGGER fail_lens_update BEFORE UPDATE ON lens_stock WHEN NEW.eye='R' BEGIN SELECT RAISE(ABORT,'simulated failure'); END;`)
rejectUnchanged(() => invoke('lens:setStockBatch', { productId: 3, entries: [
  { sph: '0', addPower: '2', eye: 'L', qty: 3, expectedQty: 1 },
  { sph: '0', addPower: '2', eye: 'R', qty: 4, expectedQty: 1 }
] }), 'write failure on second eye rolls back first eye, receipts and audit logs')
db.exec('DROP TRIGGER fail_lens_insert; DROP TRIGGER fail_lens_update;')
success(() => invoke('lens:setStockBatch', { productId: 3, entries: [
  { sph: '0', addPower: '2', eye: 'L', qty: 3, expectedQty: 1 },
  { sph: '0', addPower: '2', eye: 'R', qty: 0, expectedQty: 1 }
] }), 'mixed increase/decrease across eyes commits together')
assert.equal(lens.getLensStockQuantity(db, { productId:3,sph:'0',addPower:'2',eye:'L' }),3)
assert.equal(lens.getLensStockQuantity(db, { productId:3,sph:'0',addPower:'2',eye:'R' }),0)
assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=3').get().quantity,3)
assert.deepEqual(db.pragma('foreign_key_check'), [])
assert.deepEqual(db.pragma('integrity_check'), [{ integrity_check: 'ok' }])
// Supplier return classification never implies a customer delivery or reversal.
db.exec("INSERT INTO invoices(id,code,date,source,total,final_total,paid,delivered) VALUES(999,'XT000999','2026-10-24','tra-ncc',43000000,43000000,43000000,0); INSERT INTO invoice_items(invoice_id,variant_id,line_type,quantity,unit_price,amount) VALUES(999,2,'Tròng',86,500000,43000000)")
rejectUnchanged(() => invoke('sales:delete',999), 'confirmed supplier return cannot be deleted as a sale')
rejectUnchanged(() => invoke('sales:setDelivered',999,true), 'supplier return cannot be delivered to a customer')
assert(!invoke('sales:undelivered').some(row => row.id===999));count++
assert(invoke('sales:items',{source:'tra-ncc'}).some(row => row.invoiceId===999 && row.qty===86));count++
// Actual migration on an old in-memory schema, repeated to verify idempotence.
db.exec('ALTER TABLE invoice_items DROP COLUMN stock_source')
const databaseModule = load(path.join(root, 'src/main/db/index.ts'))
databaseModule.__migrateForTest(db)
databaseModule.__migrateForTest(db)
assert.ok(db.pragma('table_info(invoice_items)').some((column) => column.name === 'stock_source'))
assert.equal(db.prepare('SELECT SUM(quantity) AS n FROM inventory i JOIN variants v ON v.id=i.variant_id WHERE v.product_id=2').get().n,
  db.prepare('SELECT SUM(quantity) AS n FROM lens_stock WHERE product_id=2').get().n)
assert.deepEqual(db.pragma('foreign_key_check'), [])
count++
// Enforced below all IPC paths, including raw writes from future import code.
rejectUnchanged(()=>db.prepare('UPDATE inventory SET quantity=-1 WHERE variant_id=1').run(),'SQLite refuses negative aggregate stock')
rejectUnchanged(()=>db.prepare("INSERT INTO lens_stock(product_id,sph,cyl,quantity) VALUES(2,'-99','0',-1)").run(),'SQLite refuses negative lens inserts')
rejectUnchanged(()=>db.prepare("UPDATE lens_stock SET quantity=-1 WHERE product_id=2").run(),'SQLite refuses negative lens updates')
db.prepare('INSERT INTO variants(id,product_id) VALUES(1001,1)').run()
rejectUnchanged(()=>db.prepare('INSERT INTO inventory(variant_id,quantity) VALUES(1001,-1)').run(),'SQLite refuses negative aggregate inserts')
rejectUnchanged(()=>db.prepare('UPDATE inventory SET quantity=NULL WHERE variant_id=1').run(),'SQLite refuses missing quantities')
rejectUnchanged(()=>db.prepare('UPDATE inventory SET quantity=0.5 WHERE variant_id=1').run(),'SQLite refuses fractional stock')
const review=invoke('products:review',1)
rejectUnchanged(()=>invoke('products:update',1,{name:'Reviewed frame',categoryId:1,supplierId:1,brandId:1,costPrice:100,salePrice:200,review:{token:review.token,issueId:'product-cost-above-price',reason:'',evidence:''}}),'review requires reason')
db.prepare("UPDATE products SET description='Changed by another workstation' WHERE id=1").run()
rejectUnchanged(()=>invoke('products:update',1,{name:'Reviewed frame',categoryId:1,supplierId:1,brandId:1,costPrice:100,salePrice:200,review:{token:review.token,issueId:'product-cost-above-price',reason:'Source checked',evidence:'Original ticket'}}),'stale review is rejected atomically')
const fresh=invoke('products:review',1)
success(()=>invoke('products:update',1,{name:'Reviewed frame',categoryId:1,supplierId:1,brandId:1,costPrice:100,salePrice:200,review:{token:fresh.token,issueId:'product-cost-above-price',reason:'Source checked',evidence:'Original ticket'}}),'review with current evidence saves')
assert(db.prepare("SELECT * FROM activity_log WHERE entity_type='product' AND entity_id=1 AND field='audit_review'").get())
const aliasSchema=load(path.join(root,'src/main/lib/productAliases.ts')).PRODUCT_ALIAS_SCHEMA
db.exec(aliasSchema)
db.prepare('INSERT INTO product_aliases VALUES(?,?,?,?,?)').run('LEGACY-FRAME-CODE',1,1,1,'{}')
assert(invoke('variants:pickList',{keyword:'LEGACY-FRAME-CODE'}).some(row=>row.variantId===1));count++
assert.equal(invoke('variants:pickList',{variantId:1}).length,1);count++
const saleRequest={requestKey:'b6b54fc6-597b-4366-8aca-86ba8aad5df4',date:'2026-10-24',items:[{variantId:1,lineType:'Gọng',quantity:1,unitPrice:200}]}
db.prepare('UPDATE inventory SET quantity=5 WHERE variant_id=1').run()
const firstSale=invoke('sales:create',saleRequest);assert(!firstSale.error,firstSale.error)
let committed=snapshot();assert.deepEqual(invoke('sales:create',saleRequest),firstSale);assert.equal(snapshot(),committed);count++
rejectUnchanged(()=>invoke('sales:create',{...saleRequest,items:[{variantId:1,lineType:'Gọng',quantity:1,unitPrice:300}]}),'a committed sale request cannot be reused for changed contents')
success(()=>invoke('sales:delete',firstSale.id),'canceling a previously committed request uses the normal sale reversal')
rejectUnchanged(()=>invoke('sales:create',saleRequest),'a canceled sale is not silently recreated by an old draft')
const stockRequest={requestKey:'b6b54fc6-597b-4366-8aca-86ba8aad5df5',date:'2026-10-24',supplierId:1,items:[{variantId:1,quantity:2,costPrice:100}]}
const firstStock=invoke('stockin:create',stockRequest);assert(!firstStock.error,firstStock.error)
committed=snapshot();assert.deepEqual(invoke('stockin:create',stockRequest),firstStock);assert.equal(snapshot(),committed);count++
rejectUnchanged(()=>invoke('stockin:create',{...stockRequest,items:[{variantId:1,quantity:3,costPrice:100}]}),'a committed stock-in request cannot be reused for a different quantity')
db.close()
console.log(`PASS ${count} mutation integrity cases; real in-memory SQLite, no live database opened.`)
