/* Actual isolated SQLite/Excel regression checks; never opens the customer database.
 * ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe scripts/test-import-backup.cjs */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const ts = require('typescript')
const Database = require('better-sqlite3')
const XLSX = require('xlsx')
const root = path.resolve(__dirname, '..')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sale-import-backup-'))
const live = path.join(temp, 'live.db')
const handlers = new Map(), cache = new Map()
let db, selectedPath, savePath, response = 0, failOpen = false, passed = 0
const electron = { app: { getPath: () => temp, getVersion: () => 'test' },
  BrowserWindow: { getAllWindows: () => [] }, shell: { openPath: async () => '' },
  dialog: { showOpenDialog: async () => ({ canceled: !selectedPath, filePaths: selectedPath ? [selectedPath] : [] }),
    showSaveDialog: async () => ({ canceled: !savePath, filePath: savePath }),
    showMessageBox: async () => ({ response }) },
  ipcMain: { handle: (name, fn) => handlers.set(name, fn) } }
function close() { if (db?.open) db.close(); db = undefined }
function open() {
  if (failOpen) { failOpen = false; throw new Error('Injected initialization failure') }
  db = new Database(live); db.pragma('foreign_keys=ON')
}
function load(file) {
  file = path.resolve(file)
  if (cache.has(file)) return cache.get(file).exports
  const mod = { exports: {} }; cache.set(file, mod)
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const req = name => {
    if (name === 'electron') return electron
    if (name === '../db') return { rawDb: () => db, dbFilePath: () => live, closeDatabase: close, initDatabase: open }
    if (name.startsWith('.')) {
      const candidate = path.resolve(path.dirname(file), name)
      const resolved = [candidate + '.ts', path.join(candidate, 'index.ts')].find(fs.existsSync)
      if (resolved) return load(resolved)
    }
    return require(name)
  }
  new Function('require', 'module', 'exports', '__dirname', code)(req, mod, mod.exports, path.dirname(file))
  return mod.exports
}
const lib = name => load(path.join(root, 'src/main/lib', name + '.ts'))
const rawInvoke = (channel,...args) => handlers.get(channel)({},...args)
const invoke = async (channel, ...args) => {
  if(channel==='import:run') {
    const options={strategy:'sync',snapshotAt:'2026-10-24T12:00',confirmBaseline:true,...args[0]}
    const review=await rawInvoke('import:preview',options)
    if(!review.canImport)return {error:review.error || review.rows?.find(row=>row.status==='conflict')?.reason || 'Không có dữ liệu phù hợp'}
    return rawInvoke(channel,{...options,previewToken:review.previewToken})
  }
  return rawInvoke(channel,...args)
}
const schema = fs.readFileSync(path.join(root, 'src/main/db/schema.sql'), 'utf8')
function initialize(file) {
  const d = new Database(file)
  d.pragma('foreign_keys=ON'); d.exec(schema)
  d.exec(`CREATE TABLE activity_log(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at TEXT DEFAULT(datetime('now')),entity_type TEXT,entity_id INTEGER,
    entity_name TEXT,action TEXT,field TEXT,old_value TEXT,new_value TEXT,note TEXT);
    INSERT INTO customers(id,name,phone) VALUES(1,'POS existing','0901234567');
    INSERT INTO invoices(id,code,customer_id,total,final_total,paid,source) VALUES(1,'POS1',1,100,100,100,'pos');
    INSERT INTO prescriptions(id,customer_id,invoice_id,note) VALUES(1,1,1,'Existing POS prescription');
    INSERT INTO invoice_items(id,invoice_id,prescription_id,quantity,unit_price,amount) VALUES(1,1,1,1,100,100);
    INSERT INTO activity_log(entity_type,entity_id,action,note) VALUES('invoice',1,'create','Existing audit');`)
  d.close()
}
function snapshot() {
  return JSON.stringify(db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()
    .map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()]))
}
async function check(name, fn) { await fn(); passed++; console.log('PASS', name) }
function workbook(name, rows, mutate) {
  const wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(rows)
  if (mutate) mutate(ws)
  XLSX.utils.book_append_sheet(wb, ws, 'Danh bạ')
  const file = path.join(temp, name)
  XLSX.writeFile(wb, file, { compression: true })
  return file
}
async function select(file) { selectedPath = file; const result = await invoke('import:openFile'); assert.equal(result.sheets[0].name, 'Danh bạ'); return result }
const header = ['Tên khách hàng', 'SĐT', 'Ngày', 'Số độ', 'Thành tiền']
const row = ['Customer A', '0912345678', '24/10/2026', 'P-125-050X80 T-250 PD62', '1,5 triệu']

async function main() {
  initialize(live); open()
  load(path.join(root, 'src/main/ipc/import.ts')).registerImportLocal()
  load(path.join(root, 'src/main/ipc/import.ts')).registerImportDb()
  load(path.join(root, 'src/main/ipc/system.ts')).registerSystemLocal()
  load(path.join(root, 'src/main/ipc/system.ts')).registerSystemDb()
  const v = lib('importValidation'), zip = lib('workbookInput'), maintenance = lib('databaseMaintenance')
  const backup = lib('backup'), files = lib('databaseFiles')
  await check('strict numeric/date/phone/header parsing preserves magnitude and rejects ambiguous input', () => {
    assert.equal(v.importMoney('1.000'), 1000); assert.equal(v.importMoney('1,5 triệu'), 1500000)
    assert.equal(v.importMoney('500K'), 500000); assert.equal(v.parseImportNumber('1,5'), 1.5)
    for (const value of ['abc100', '1+2', '1.2345.00', NaN, Infinity]) assert.throws(() => v.importMoney(value))
    assert.throws(() => v.importMoney('1,5')); assert.throws(() => v.importQuantity(1.5))
    assert.equal(v.importDate('03/04/2026'), '2026-04-03'); assert.equal(v.importDate('2024-02-29'), '2024-02-29')
    for (const value of ['31/02/2026', '2026-02-30', '10/11/26', 45000]) assert.throws(() => v.importDate(value))
    assert.equal(v.importPhone('+84 912 345 678'), '0912345678'); assert.throws(() => v.importPhone('912345678'))
    assert.equal(v.pickImportValue({ 'Nam/Nữ': 'Nam', 'Đổi màu': 'Có', 'Mã': 'SKU1' }, ['ma']), 'SKU1')
    assert.equal(v.pickImportValue({ 'Nam/Nữ': 'Nam', 'Đổi màu': 'Có' }, ['ma']), null)
    assert.throws(() => v.pickImportValue({ 'Tên khách': 'A', 'Tên khách hàng': 'B' }, ['ten khach']))
    assert(v.importHeaderMatches('Tên khách hàng', ['ten khach'])); assert(v.importHeaderMatches('Điện thoại', ['sdt']))
  })
  const valid = workbook('valid.xlsx', [header, row, ['Customer B', '0912345678', '2026-10-24', 'T-1-050X94', 600000]])
  await check('compressed workbook bounds reject forged ZIP expanded sizes before parsing', () => {
    const buffer = fs.readFileSync(valid); zip.validateWorkbookBuffer(buffer, '.xlsx')
    const forged = Buffer.from(buffer), central = forged.indexOf(Buffer.from('504b0102', 'hex'))
    assert(central > 0); forged.writeUInt32LE(129 * 1024 * 1024, central + 24)
    assert.throws(() => zip.validateWorkbookBuffer(forged, '.xlsx'))
    const lie = Buffer.from(buffer); lie.writeUInt32LE(1, central + 24)
    assert.throws(() => zip.validateWorkbookBuffer(lie, '.xlsx'))
    const localLie = Buffer.from(buffer), local = localLie.readUInt32LE(central + 42)
    localLie.writeUInt32LE(1024 * 1024 * 1024, local + 22)
    assert.throws(() => zip.validateWorkbookBuffer(localLie, '.xlsx'), /local header/)
    assert.throws(() => zip.validateWorkbookBuffer(Buffer.from('not excel'), '.xls'))
  })
  await check('online SQLite snapshot includes committed WAL pages and refuses live-file overwrite', async () => {
    db.pragma('journal_mode=WAL'); db.pragma('wal_autocheckpoint=0')
    db.prepare('INSERT INTO customers(name,phone) VALUES(?,?)').run('WAL customer', '0987654321')
    const saved = await backup.createDatabaseBackup('test-wal')
    files.validateDatabaseFile(saved.path)
    const copy = new Database(saved.path, { readonly: true }); assert(copy.prepare("SELECT id FROM customers WHERE name='WAL customer'").get()); copy.close()
    await assert.rejects(() => backup.createDatabaseBackup('bad', live), /đang sử dụng/)
    const second = await backup.createDatabaseBackup('test-wal'); assert.notEqual(saved.path, second.path)
  })
  await check('maintenance gate rejects concurrent operations, waits for completion, and releases after failure', async () => {
    let release, waited = false
    const pending = maintenance.withDatabaseMaintenance(() => new Promise(resolve => { release = resolve }))
    const idle = maintenance.waitForDatabaseMaintenance().then(() => { waited = true })
    assert(maintenance.isDatabaseMaintenanceActive()); await assert.rejects(() => maintenance.withDatabaseMaintenance(async () => 1))
    assert(!waited); release(); await pending; await idle; assert(waited); assert(!maintenance.isDatabaseMaintenanceActive())
    await assert.rejects(() => maintenance.withDatabaseMaintenance(async () => { throw new Error('test') })); assert(!maintenance.isDatabaseMaintenanceActive())
  })
  await check('import requires native file selection and rejects destructive clear-first without any DB write', async () => {
    const before = snapshot()
    assert((await invoke('import:run', { path: valid, mode: 'customers', sheetName: 'Danh bạ' })).error)
    await select(valid)
    assert((await invoke('import:run', { path: valid, mode: 'customers', sheetName: 'Danh bạ', clearFirst: true })).error)
    assert.equal(snapshot(), before)
  })
  await check('customer import stores full labeled Rx, preserves POS history, and separates names sharing a phone', async () => {
    const result = await invoke('import:run', { path: valid, mode: 'customers', sheetName: 'Danh bạ' })
    assert(!result.error, result.error); assert.equal(result.imported, 2); assert(result.backupPath)
    assert.equal(db.prepare("SELECT count(*) n FROM customers WHERE phone='0912345678'").get().n, 2)
    assert.equal(db.prepare('SELECT note FROM prescriptions WHERE id=1').get().note, 'Existing POS prescription')
    const rx = db.prepare("SELECT p.* FROM prescriptions p JOIN customers c ON c.id=p.customer_id WHERE c.name='Customer A'").get()
    assert.equal(rx.sph_od, '-1.25'); assert.equal(rx.cyl_od, '-0.5'); assert.equal(rx.axis_od, '80'); assert.equal(rx.sph_os, '-2.5'); assert.equal(rx.pd, '62')
    assert(rx.note.includes('P-125-050X80 T-250 PD62')); assert(rx.note.includes('SHA256'))
    assert.equal(db.prepare("SELECT final_total FROM invoices WHERE source='danh-ba' ORDER BY id LIMIT 1").get().final_total, 1500000)
    assert(db.prepare('SELECT count(*) n FROM import_row_sources').get().n >= 3)
    assert.equal(db.pragma('foreign_key_check').length, 0)
  })
  await check('logical workbook idempotency prevents renamed/reformatted exact data repeats', async () => {
    const before = snapshot(), copy = workbook('formatted-copy.xlsx', [header, row, ['Customer B', '0912345678', '2026-10-24', 'T-1-050X94', 600000]], ws => { ws['!cols'] = [{ wch: 40 }] })
    await select(copy)
    const result = await invoke('import:run', { path: copy, mode: 'customers', sheetName: 'Danh bạ' })
    assert.equal(result.duplicate, true); assert.equal(snapshot(), before)
  })
  await check('extended workbook appends only new dated rows and preview is read-only; changed old rows are blocked',async()=>{
    const extended=workbook('extended.xlsx',[header,row,['Customer B','0912345678','2026-10-24','T-1-050X94',600000],['Customer later','0967890123','2026-10-25','P-125 T-250',250000]])
    await select(extended)
    const options={path:extended,mode:'customers',sheetName:'Danh bạ',strategy:'append'}
    const before=snapshot(),count=db.prepare('SELECT count(*) n FROM invoices').get().n
    const review=await rawInvoke('import:preview',options)
    assert(review.canImport,JSON.stringify(review));assert.equal(review.summary.old,2);assert.equal(review.summary.new,1);assert.equal(snapshot(),before)
    assert((await rawInvoke('import:run',options)).error.includes('xem trước'))
    const result=await rawInvoke('import:run',{...options,previewToken:review.previewToken});assert(!result.error,result.error)
    assert.equal(db.prepare('SELECT count(*) n FROM invoices').get().n,count+1)
    const changed=workbook('changed-old.xlsx',[header,[...row.slice(0,4),1600000]])
    await select(changed);const stable=snapshot(),conflict=await rawInvoke('import:preview',{path:changed,mode:'customers',sheetName:'Danh bạ',strategy:'append'})
    assert.equal(conflict.canImport,false);assert.equal(conflict.summary.conflict,1);assert.equal(snapshot(),stable)
  })
  await check('preview tokens are bound to current database and import options',async()=>{
    const file=workbook('token-bound.xlsx',[header,['Token customer','0978901234','2026-10-24','',100]])
    await select(file);const options={path:file,mode:'customers',sheetName:'Danh bạ',strategy:'sync'}
    let review=await rawInvoke('import:preview',options);assert(review.canImport,JSON.stringify(review))
    const before=snapshot();assert((await rawInvoke('import:run',{...options,strategy:'append',previewToken:review.previewToken})).error);assert.equal(snapshot(),before)
    db.prepare("UPDATE customers SET points=points+1 WHERE id=1").run()
    const changed=snapshot();assert((await rawInvoke('import:run',{...options,previewToken:review.previewToken})).error.includes('vừa thay đổi'));assert.equal(snapshot(),changed)
  })
  await check('editing an old date is blocked, while a cumulative file with an actual later repeat remains valid',async()=>{
    let file=workbook('edited-date.xlsx',[header,['Customer A','0912345678','2026-10-25',row[3],row[4]]]);await select(file)
    let before=snapshot(),review=await rawInvoke('import:preview',{path:file,mode:'customers',sheetName:'Danh bạ',strategy:'append'})
    assert(!review.canImport);assert.equal(review.summary.conflict,1);assert.equal(snapshot(),before)
    file=workbook('actual-later-repeat.xlsx',[header,['Customer A','0912345678','2026-10-25',row[3],row[4]],row]);await select(file)
    const options={path:file,mode:'customers',sheetName:'Danh bạ',strategy:'append'}
    review=await rawInvoke('import:preview',options);assert(review.canImport,JSON.stringify(review));assert.equal(review.summary.old,1);assert.equal(review.summary.new,1)
    const result=await rawInvoke('import:run',{...options,previewToken:review.previewToken});assert(!result.error,result.error)
  })
  await check('legacy rows without source-ledger history cannot be duplicated by a changed date',async()=>{
    const customer=Number(db.prepare("INSERT INTO customers(name,phone) VALUES('Legacy dated customer','0991234567')").run().lastInsertRowid)
    db.prepare("INSERT INTO invoices(code,date,customer_id,total,final_total,paid,source,note) VALUES('LEGACY-DATE','2026-10-23',?,100,100,100,'danh-ba','Legacy model')").run(customer)
    const file=workbook('legacy-shifted-day.xlsx',[['Tên khách hàng','SĐT','Ngày','Tên sản phẩm','Thành tiền'],['Legacy dated customer','0991234567','2026-10-24','Legacy model',100]])
    await select(file);const before=snapshot(),review=await rawInvoke('import:preview',{path:file,mode:'customers',sheetName:'Danh bạ',strategy:'append'})
    assert(!review.canImport);assert.equal(review.summary.conflict,1);assert.equal(snapshot(),before)
  })
  await check('contact-only workbook aliases do not create invented zero-value sales', async () => {
    const contacts = workbook('contacts.xlsx', [['Tên khách hàng', 'Điện thoại'], ['Contact only', '0945678901']])
    await select(contacts); const before = db.prepare('SELECT count(*) n FROM invoices').get().n
    const result = await invoke('import:run', { path: contacts, mode: 'customers', sheetName: 'Danh bạ' })
    assert(!result.error, result.error); assert.equal(db.prepare('SELECT count(*) n FROM invoices').get().n, before)
    assert(db.prepare("SELECT id FROM customers WHERE name='Contact only'").get())
  })
  await check('Excel date cells preserve the calendar date through import', async () => {
    const dated = workbook('date-cell.xlsx', [header, ['Excel date customer', '0956789012', new Date(Date.UTC(2026, 9, 24)), '', 100]])
    await select(dated)
    const result = await invoke('import:run', { path: dated, mode: 'customers', sheetName: 'Danh bạ' })
    assert(!result.error, result.error)
    assert.equal(db.prepare("SELECT i.date FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE c.name='Excel date customer'").get().date, '2026-10-24')
  })
  await check('a bad later row rolls back the entire import, trace, customer, Rx and invoice writes', async () => {
    const bad = workbook('bad-row.xlsx', [header, ['Valid new', '0923456789', '2026-10-24', 'P-1 T-2', 100], ['Invalid date', '0934567890', '31/02/2026', '', 200]])
    await select(bad); const before = snapshot()
    const result = await invoke('import:run', { path: bad, mode: 'customers', sheetName: 'Danh bạ' })
    assert(result.error?.includes('dòng 3'), result.error); assert(!result.backupPath); assert.equal(snapshot(), before)
  })
  await check('changed file, invalid mode, unsupported sheets and oversized worksheet leave DB unchanged', async () => {
    const changed = workbook('changed.xlsx', [header, row]); await select(changed); fs.appendFileSync(changed, 'changed')
    const before = snapshot(); assert((await invoke('import:run', { path: changed, mode: 'customers', sheetName: 'Danh bạ' })).error)
    assert((await invoke('import:run', { path: valid, mode: 'unknown' })).error)
    await select(valid); assert((await invoke('import:run', { path: valid, mode: 'inventory' })).error)
    const huge = workbook('huge-range.xlsx', [header, row], ws => { ws['E100001']={t:'s',v:'Too far'};ws['!ref'] = 'A1:E100001' })
    await assert.rejects(() => select(huge), /100.000/); assert.equal(snapshot(), before)
  })
  await check('invalid schema and triggers are rejected before closing the live database', async () => {
    const invalid = path.join(temp, 'invalid.db'), d = new Database(invalid); d.exec('CREATE TABLE customers(id INTEGER PRIMARY KEY,name TEXT)'); d.close()
    const before = snapshot(); selectedPath = invalid
    const result = await invoke('system:restoreData'); assert.equal(result.ok, false); assert(db.open); assert.equal(snapshot(), before)
    const hostile = path.join(temp, 'trigger.db'); initialize(hostile); const h = new Database(hostile)
    h.exec('CREATE TRIGGER surprise AFTER INSERT ON customers BEGIN DELETE FROM invoices; END'); h.close()
    assert.throws(() => files.validateDatabaseFile(hostile), /trigger/)
  })
  await check('generic inventory adjustment cannot bypass lens degrees or guess a variant/missing stock row', async () => {
    db.exec(`INSERT INTO categories(id,name,group_name) VALUES(1,'Frame','Gọng'),(8,'Lens','Tròng');
      INSERT INTO products(id,name,category_id,sale_price) VALUES(1,'Single frame',1,100),(2,'Lens',8,100),(3,'Many variants',1,100),(4,'Missing inventory',1,100);
      INSERT INTO variants(id,product_id) VALUES(1,1),(2,2),(3,3),(4,4),(5,3);
      INSERT INTO inventory(variant_id,quantity) VALUES(1,5),(2,2),(3,3),(5,1);`)
    for (const args of [{ productId: 1, newQty: -1 }, { productId: 2, newQty: 10 }, { productId: 3, newQty: 10 }, { productId: 4, newQty: 10 }]) {
      const before = snapshot(), result = await invoke('inventory:adjust', args)
      assert.equal(result.ok, false); assert(result.error); assert.equal(snapshot(), before)
    }
    const result = await invoke('inventory:adjust', { productId: 1, newQty: 3 })
    assert.equal(result.ok, true); assert.equal(result.delta, 2)
    assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=1').get().quantity, 3)
  })
  await check('lens matrix uses explicit product ID, keeps zero stock, normalizes power and resyncs variants once', async () => {
    db.exec(`INSERT INTO products(id,name,sku,category_id,sale_price) VALUES(6,'Long named lens product beyond Excel sheet title limit','MatrixSku',8,1000);
      INSERT INTO variants(id,product_id) VALUES(6,6),(7,6);
      INSERT INTO inventory(variant_id,quantity) VALUES(6,8),(7,99);
      INSERT INTO lens_stock(product_id,sph,cyl,quantity) VALUES(6,'-1.25','0',5),(6,'-2.5','0',3);`)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Tên tròng', 'Tồn cuối', 'Giá bán']]), 'Tổng hợp tròng')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Độ', 'Số lượng'], [-125, 2], [-250, 0]]), '#6')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Ngày', 'Tên tròng', 'Số lượng', 'Thành tiền'], ['2026-10-24', 'Unlinked historical lens', 1, 1000]]), 'Xuất tròng')
    const file = path.join(temp, 'lens-matrix.xlsx'); XLSX.writeFile(wb, file, { compression: true })
    selectedPath = file; await invoke('import:openFile')
    const result = await invoke('import:run', { path: file, mode: 'trong' })
    assert(!result.error, result.error)
    assert.equal(db.prepare("SELECT quantity FROM lens_stock WHERE product_id=6 AND sph='-1.25'").get().quantity, 2)
    assert(!db.prepare("SELECT quantity FROM lens_stock WHERE product_id=6 AND sph='-2.5'").get())
    assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=6').get().quantity, 2)
    assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=7').get().quantity, 0)
  })
  await check('frame inventory import scopes brands to supplier and rejects ambiguous variants/stock overflow atomically', async () => {
    db.exec("INSERT INTO suppliers(id,name) VALUES(9,'Other supplier'); INSERT INTO brands(id,name,supplier_id) VALUES(9,'FrameBrand',9)")
    async function importFrame(name, quantity) {
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
        ['Mã', 'Tên', 'Thương hiệu', 'Chất liệu', 'Số lượng', 'Giá nhập', 'Giá bán'],
        ['FRAME-SKU', 'Frame model', 'FrameBrand', 'Gọng nhựa', quantity, 100, 200]
      ]), 'Công ty 101')
      const file = path.join(temp, name); XLSX.writeFile(wb, file, { compression: true })
      selectedPath = file; await invoke('import:openFile')
      return invoke('import:run', { path: file, mode: 'inventory' })
    }
    const result = await importFrame('frame-inventory.xlsx', 2); assert(!result.error, result.error)
    const product = db.prepare("SELECT * FROM products WHERE sku='FRAME-SKU'").get()
    assert.notEqual(product.brand_id, 9)
    assert.equal(db.prepare('SELECT supplier_id FROM brands WHERE id=?').get(product.brand_id).supplier_id, product.supplier_id)
    const variant = db.prepare('SELECT id FROM variants WHERE product_id=?').get(product.id).id
    assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=?').get(variant).quantity, 2)
    const extra = Number(db.prepare('INSERT INTO variants(product_id) VALUES(?)').run(product.id).lastInsertRowid)
    let before = snapshot(); assert((await importFrame('ambiguous-frame.xlsx', 3)).error); assert.equal(snapshot(), before)
    db.prepare('DELETE FROM variants WHERE id=?').run(extra)
    db.prepare('UPDATE inventory SET quantity=? WHERE variant_id=?').run(Number.MAX_SAFE_INTEGER, variant)
    before = snapshot(); assert((await importFrame('overflow-frame.xlsx', 1)).error); assert.equal(snapshot(), before)
    db.prepare('UPDATE inventory SET quantity=2 WHERE variant_id=?').run(variant)
  })
  await check('merged SKU aliases are summed once; changed snapshots use deltas and append is blocked',async()=>{
    const aliasLib=lib('productAliases');db.exec(aliasLib.PRODUCT_ALIAS_SCHEMA)
    const p=db.prepare("SELECT * FROM products WHERE sku='FRAME-SKU'").get(),v=db.prepare('SELECT id FROM variants WHERE product_id=?').get(p.id).id
    db.prepare('INSERT INTO product_aliases VALUES(?,?,?,?,?)').run('OLD-FRAME',p.supplier_id,p.id,v,JSON.stringify({oldSku:'OLD-FRAME'}))
    const rows=[['Mã','Tên','Thương hiệu','Chất liệu','Số lượng','Giá nhập','Giá bán'],['FRAME-SKU','Frame model','FrameBrand','Gọng nhựa',2,100,200],['OLD-FRAME','Frame model','FrameBrand','GỌNG NHƯA',3,0,200]]
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'Công ty 101')
    const file=path.join(temp,'alias-frame.xlsx');XLSX.writeFile(wb,file,{compression:true});selectedPath=file;await invoke('import:openFile')
    const options={path:file,mode:'inventory',strategy:'sync',snapshotAt:'2026-10-24T13:00',confirmBaseline:true}
    let review=await rawInvoke('import:preview',options);assert(review.canImport,JSON.stringify(review));assert.equal(review.rows.length,1);assert.equal(review.rows[0].after,5)
    let result=await rawInvoke('import:run',{...options,previewToken:review.previewToken});assert(!result.error,result.error);assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=?').get(v).quantity,5)
    db.prepare('UPDATE inventory SET quantity=4 WHERE variant_id=?').run(v) // one local sale after the source checkpoint
    rows[2][4]=4;wb.Sheets['Công ty 101']=XLSX.utils.aoa_to_sheet(rows);XLSX.writeFile(wb,file,{compression:true});selectedPath=file;await invoke('import:openFile')
    const next={...options,snapshotAt:'2026-10-24T14:00',confirmBaseline:false}
    const before=snapshot();review=await rawInvoke('import:preview',{...next,strategy:'append'});assert(!review.canImport);assert.equal(snapshot(),before)
    review=await rawInvoke('import:preview',next);assert(review.canImport,JSON.stringify(review));assert.equal(review.rows[0].after,5)
    result=await rawInvoke('import:run',{...next,previewToken:review.previewToken});assert(!result.error,result.error);assert.equal(db.prepare('SELECT quantity FROM inventory WHERE variant_id=?').get(v).quantity,5)
    assert.equal(db.prepare("SELECT count(*) n FROM products WHERE sku='OLD-FRAME'").get().n,0)
  })
  await check('formatting outside the data range does not reject an otherwise bounded worksheet',async()=>{
    const file=workbook('style-only-wide.xlsx',[header,['Style customer','0989012345','2026-10-24','',100]],ws=>{ws['!ref']='A1:XFC10'})
    selectedPath=file;const chosen=await invoke('import:openFile');assert(chosen);assert(chosen.sheets[0].rows<=10)
  })
  await check('a return row is held for review instead of being silently imported as positive sales',async()=>{
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Tên tròng','Tồn cuối','Giá bán']]),'Tổng hợp tròng')
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Ngày','Tên tròng','Số lượng','Thành tiền','Ghi chú'],['2026-10-24','Unlinked historical lens',1,1000,'Trả hàng']]),'Xuất tròng')
    const file=path.join(temp,'return-row.xlsx');XLSX.writeFile(wb,file,{compression:true});selectedPath=file;await invoke('import:openFile')
    const before=snapshot(),review=await rawInvoke('import:preview',{path:file,mode:'trong',strategy:'sync',snapshotAt:'2026-10-24T12:00'})
    assert(!review.canImport);assert.equal(review.summary.conflict,1);assert(review.rows[0].reason.includes('trả'));assert.equal(snapshot(),before)
  })
  await check('confirmed supplier return with a legacy date offset reimports as old, without changing stock, cash or invoice',async()=>{
    db.exec(lib('invoiceSourceEvidence').INVOICE_SOURCE_EVIDENCE_SCHEMA)
    db.exec("INSERT INTO invoices(id,code,date,source,total,final_total,paid,note) VALUES(999,'XT000999','2026-10-23','tra-ncc',43000000,43000000,43000000,'Confirmed historical lens'); INSERT INTO invoice_items(invoice_id,line_type,quantity,unit_price,amount) VALUES(999,'Tròng',86,500000,43000000)")
    db.prepare('INSERT INTO invoice_source_evidence VALUES(?,?,?,?,?,?,?,?,?,?)').run(999,'2026-10-24','Trả hàng','Confirmed historical lens',86,43000000,'test-source-sha','Xuất tròng',2,'User confirmed supplier return')
    const header=['Ngày','Tên tròng','Số lượng','Thành tiền','Ghi chú'],row=['2026-10-24','Confirmed historical lens',86,43000000,'Trả hàng']
    const file=path.join(temp,'confirmed-return.xlsx'),wb=XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Tên tròng','Tồn cuối','Giá bán']]),'Tổng hợp tròng')
    XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([header,row]),'Xuất tròng');XLSX.writeFile(wb,file,{compression:true})
    selectedPath=file;await invoke('import:openFile')
    const options={path:file,mode:'trong',strategy:'sync',snapshotAt:'2026-10-24T12:00'}
    const before=snapshot(),review=await rawInvoke('import:preview',options)
    assert.equal(snapshot(),before);assert.equal(review.summary.old,1);assert.equal(review.summary.conflict,0);assert(review.rows[0].reason.includes('nhà cung cấp'))
    const invariant=()=>JSON.stringify(['invoices','invoice_items','inventory','lens_stock','supplier_debts','invoice_source_evidence'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()))
    const original=invariant(),result=await invoke('import:run',options);assert(!result.error,result.error);assert.equal(invariant(),original)
    const repeat=await rawInvoke('import:preview',options);assert.equal(repeat.summary.old,1);assert.equal(repeat.summary.conflict,0)
    wb.Sheets['Xuất tròng']=XLSX.utils.aoa_to_sheet([header,row,row]);XLSX.writeFile(wb,file,{compression:true});selectedPath=file;await invoke('import:openFile')
    const duplicate=await rawInvoke('import:preview',options);assert(!duplicate.canImport);assert.equal(duplicate.summary.conflict,1);assert.equal(invariant(),original)
    for(const changed of [[...row.slice(0,3),44000000,'Trả hàng'],[...row.slice(0,4),''],['2026-10-22',...row.slice(1)]]) {
      wb.Sheets['Xuất tròng']=XLSX.utils.aoa_to_sheet([header,changed]);XLSX.writeFile(wb,file,{compression:true});selectedPath=file;await invoke('import:openFile')
      const review=await rawInvoke('import:preview',options);assert(!review.canImport);assert(review.summary.conflict>0);assert.equal(invariant(),original)
    }
  })
  await check('cell corrections keep original source immutable, bind preview and retain original/edited evidence atomically',async()=>{
    const file=workbook('editable-source.xlsx',[header,['Corrected fixture','bad-phone','2026-10-24','P-125 T-250','bad-money']]),originalFile=fs.readFileSync(file)
    await select(file)
    const options={path:file,mode:'customers',sheetName:'Danh bạ',strategy:'sync'},before=snapshot()
    let preview=await rawInvoke('import:preview',options);assert(!preview.canImport);assert.equal(snapshot(),before)
    assert(preview.grid.some(row=>row.row===2&&row.cells.some(cell=>cell.address==='B2'&&cell.raw==='bad-phone')))
    const corrected={...options,edits:[{sheet:'Danh bạ',address:'B2',value:'0991234567'},{sheet:'Danh bạ',address:'E2',value:'1 triệu'}]}
    preview=await rawInvoke('import:preview',corrected);assert(preview.canImport,JSON.stringify(preview));assert.equal(snapshot(),before)
    const invalid=await rawInvoke('import:run',{...corrected,edits:[...corrected.edits.slice(0,1),{sheet:'Danh bạ',address:'E2',value:2000}],previewToken:preview.previewToken});assert(invalid.error);assert.equal(snapshot(),before)
    const saved=await rawInvoke('import:run',{...corrected,previewToken:preview.previewToken});assert(!saved.error,saved.error)
    assert.equal(db.prepare("SELECT count(*) n FROM customers WHERE name='Corrected fixture' AND phone='0991234567'").get().n,1)
    assert.equal(db.prepare('SELECT count(*) n FROM import_cell_corrections').get().n,2)
    assert(db.prepare("SELECT 1 FROM import_cell_corrections WHERE address='B2' AND original_json=? AND value_json=?").get(JSON.stringify('bad-phone'),JSON.stringify('0991234567')))
    assert(db.prepare("SELECT 1 FROM import_row_sources WHERE raw_json LIKE '%bad-phone%'").get());assert.deepEqual(fs.readFileSync(file),originalFile)
    const after=snapshot(),repeat=await invoke('import:run',corrected);assert(!repeat.error,repeat.error);assert.equal(snapshot(),after)
    const headerEdit=await rawInvoke('import:preview',{...corrected,edits:[{sheet:'Danh bạ',address:'A1',value:'Bad header'}]});assert(!headerEdit.canImport);assert.equal(snapshot(),after)
  })
  await check('restore allows only the four exact app stock guards; forged triggers remain rejected',()=>{
    const file=path.join(temp,'guarded-backup.db');initialize(file)
    const guarded=new Database(file),integrity=lib('stockIntegrity');integrity.ensureStockIntegrity(guarded);guarded.close()
    files.validateDatabaseFile(file)
    const tampered=new Database(file),name=Object.keys(integrity.STOCK_GUARDS)[0]
    tampered.exec('DROP TRIGGER '+name);tampered.exec('CREATE TRIGGER '+name+" BEFORE INSERT ON inventory BEGIN SELECT 1; END");tampered.close()
    assert.throws(()=>files.validateDatabaseFile(file),/trigger/)
  })
  await check('restore initialization failure reopens the independent pre-restore recovery snapshot', async () => {
    const source = path.join(temp, 'restore-source.db'); initialize(source)
    const s = new Database(source); s.exec("UPDATE customers SET name='Restored customer' WHERE id=1"); s.close()
    const staged = live + '.test-stage'; await files.stageDatabaseSnapshot(source, staged)
    const recovery = await backup.createDatabaseBackup('test-recovery'), before = snapshot()
    failOpen = true
    await assert.rejects(() => files.replaceDatabaseWithRollback(live, staged, recovery.path, { close, open }), /đã mở lại/)
    assert(db.open); assert.equal(snapshot(), before); files.validateDatabaseFile(live)
  })
  await check('valid restore swaps only after staging and then reopens the replacement', async () => {
    const source = path.join(temp, 'good-restore.db'); initialize(source)
    const s = new Database(source); s.exec("UPDATE customers SET name='Restored customer' WHERE id=1"); s.close()
    selectedPath = source; response = 1
    const result = await invoke('system:restoreData'); assert.equal(result.ok, true, result.error); assert(result.backupPath)
    assert.equal(db.prepare('SELECT name FROM customers WHERE id=1').get().name, 'Restored customer')
  })
  await check('reset requires native confirmation, preserves logs, and saves a recoverable backup', async () => {
    db.exec(lib('invoiceSourceEvidence').INVOICE_SOURCE_EVIDENCE_SCHEMA)
    db.prepare('INSERT INTO invoice_source_evidence VALUES(?,?,?,?,?,?,?,?,?,?)').run(1,'2026-10-24','Trả hàng','Reset evidence fixture',1,100,'test-sha','Xuất tròng',2,'Test-only linked evidence')
    response = 0; const before = snapshot(); assert.equal((await invoke('data:reset')).ok, false); assert.equal(snapshot(), before)
    response = 1; const result = await invoke('data:reset'); assert.equal(result.ok, true, result.error); files.validateDatabaseFile(result.backupPath)
    assert.equal(db.prepare('SELECT count(*) n FROM customers').get().n, 0)
    assert.equal(db.prepare('SELECT count(*) n FROM invoice_source_evidence').get().n,0)
    assert.equal(db.prepare("SELECT count(*) n FROM activity_log WHERE note='Existing audit'").get().n, 1)
    assert(db.prepare("SELECT id FROM activity_log WHERE action='reset'").get()); assert.equal(db.pragma('foreign_key_check').length, 0)
    assert(Number(db.prepare("INSERT INTO customers(name) VALUES('After reset')").run().lastInsertRowid) > 1)
  })
  await check('XLSX export keeps formula-like text as string cells without formula execution', async () => {
    savePath = path.join(temp, 'export.xlsx')
    const result = await invoke('export:toExcel', { sheets: [{ name: 'Export', rows: [{ text: '=HYPERLINK("https://example.invalid")', number: 5 }] }] })
    assert.equal(result.ok, true)
    const wb = XLSX.readFile(savePath), cell = wb.Sheets[wb.SheetNames[0]].A2
    assert.equal(cell.t, 's'); assert.equal(cell.f, undefined); assert(cell.v.startsWith('='))
    assert.equal((await invoke('export:toExcel', { sheets: null })).ok, false)
  })
  console.log(`Import/backup regression checks passed: ${passed}. Fixtures: ${temp}`)
}
main().catch(error => { console.error(error); process.exitCode = 1 }).finally(close)
