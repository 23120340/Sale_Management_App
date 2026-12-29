/* Real SQLite report/settings/activity regression tests. Never opens the live DB. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const ts = require('typescript')
const Database = require('better-sqlite3')
const root = path.resolve(__dirname, '..')
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'sale-report-settings-'))
const handlers = new Map()
const modules = new Map()
const db = new Database(':memory:')
db.pragma('foreign_keys=ON')
db.exec(fs.readFileSync(path.join(root, 'src/main/db/schema.sql'), 'utf8'))
db.exec(`CREATE TABLE activity_log(id INTEGER PRIMARY KEY,created_at TEXT,entity_type TEXT,entity_id INTEGER,
  entity_name TEXT,action TEXT,field TEXT,old_value TEXT,new_value TEXT,note TEXT);
  INSERT INTO categories(id,name,group_name) VALUES(1,'Gọng nhựa','Gọng'),(8,'Tròng kính','Tròng');
  INSERT INTO suppliers(id,name,is_official) VALUES(1,'Company A',1),(2,'Company B',0);
  INSERT INTO products(id,name,category_id,supplier_id,cost_price,sale_price,status) VALUES
  (1,'Frame A',1,1,10,100,'active'),(2,'Lens B',8,2,10,100,'active'),(3,'Frame B',1,2,10,50,'active'),
  (4,'Unsold A',1,1,10,50,'active'),(5,'Inactive A',1,1,10,50,'inactive');
  INSERT INTO variants(id,product_id) VALUES(1,1),(2,2),(3,3),(4,4),(5,5);
  INSERT INTO inventory(variant_id,quantity) VALUES(1,5),(2,5),(3,5),(4,5),(5,5);
  INSERT INTO invoices(id,date,source,total,discount,final_total,supplier_id,status) VALUES
  (1,'2026-10-25','pos',300,60,240,NULL,'completed'),
  (2,'2026-10-25','xuat-trong',100,0,100,1,'completed'),
  (3,'2026-10-25','dieu-chinh',999,0,999,1,'completed'),
  (4,'2026-10-25','danh-ba',999,0,999,1,'completed'),
  (5,'2026-10-25','pos',999,0,999,1,'cancelled'),
  (6,'2026-10-25','xuat-gong',50,0,50,2,'completed'),
  (7,'2026-10-25','pos',200,100,100,1,'completed'),
  (8,'2026-10-25','pos',0,0,30,2,'completed'),
  (9,'2026-10-25','pos',40,0,40,NULL,'completed'),
  (10,'2026-09-01','pos',100,0,100,1,'completed'),
  (11,'2026-10-25','tra-ncc',43000000,0,43000000,1,'completed');
  INSERT INTO invoice_items(invoice_id,variant_id,line_type,quantity,unit_price,amount) VALUES
  (1,1,'Gọng',1,100,100),(1,2,'Tròng',2,100,200),(2,NULL,'Tròng',1,100,100),
  (3,1,'Gọng',1,999,999),(4,1,'Gọng',1,999,999),(5,1,'Gọng',1,999,999),
  (6,NULL,'Gọng',1,50,50),(7,1,'Gọng',1,100,100),(8,NULL,'Tròng',1,0,0),(10,1,'Gọng',1,100,100),
  (11,2,'Tròng',86,500000,43000000);
  INSERT INTO activity_log(id,created_at,entity_type,entity_name,action,field,note) VALUES
  (1,'2026-10-24 20:00:00','invoice','HD001','create',NULL,'Old entry'),
  (2,'2026-10-25 08:00:00','customer','Customer','update','name','Updated name'),
  (3,'2026-10-25 09:00:00','system','Reset','reset',NULL,'System reset');`)

function load(file) {
  file = path.resolve(file)
  if (modules.has(file)) return modules.get(file).exports
  const module = { exports: {} }
  modules.set(file, module)
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  }).outputText
  const localRequire = (name) => {
    if (name === 'electron') return { app: { getPath: () => temporary }, ipcMain: { handle: (name, fn) => handlers.set(name, fn) } }
    if (name === '../db') return { rawDb: () => db }
    if (name.startsWith('.')) {
      const base = path.resolve(path.dirname(file), name)
      const resolved = [base + '.ts', path.join(base, 'index.ts')].find(fs.existsSync)
      if (resolved) return load(resolved)
    }
    return require(name)
  }
  new Function('require', 'module', 'exports', code)(localRequire, module, module.exports)
  return module.exports
}
for (const [name, register] of [['reports','registerReports'], ['dashboard','registerDashboard'], ['activity','registerActivity'], ['settings','registerSettings']]) {
  load(path.join(root, 'src/main/ipc', name + '.ts'))[register]()
}
const call = (channel, ...args) => handlers.get(channel)({}, ...args)
const range = { from: '2026-10-25', to: '2026-10-25' }
let cases = 0
function equal(actual, expected, label) { assert.deepEqual(actual, expected, label); cases++ }
function reject(fn, label) { assert.throws(fn, undefined, label); cases++ }
function summary(options = {}) { return call('reports:summary', { ...range, ...options }) }

try {
  const all = summary()
  equal(all.totals, { revenue: 560, invoices: 6, qty: 7 }, 'net headers preserved including legacy discrepancies')
  equal(all.unallocated, { revenue: 120, invoices: 3 }, 'explicit legacy residual diagnostics with no invented quantity/product')
  equal(all.bySource.reduce((s, r) => s + r.revenue, 0), 560, 'source breakdown reconciles')
  equal(all.byCompany.reduce((s, r) => s + r.revenue, 0), 560, 'company breakdown reconciles including residual')
  equal(all.bySource.some((r) => ['dieu-chinh', 'danh-ba', 'tra-ncc'].includes(r.source)), false, 'adjustments, supplier returns and address-book duplicates excluded')
  equal(all.bestSellers.find((r) => r.id === 1).revenue, 130, 'discount allocated to frame lines')
  equal(all.bestSellers.find((r) => r.id === 2).revenue, 160, 'discount allocated to lens lines')
  equal(all.bestSellers.some((r) => r.id < 0 && r.name.includes('Tròng') && r.revenue === 100), true, 'unknown SKU keeps line type and supplier fallback')
  const gong = summary({ kind: 'gong' })
  const trong = summary({ kind: 'trong' })
  equal(gong.totals.revenue, 300, 'frame portion contains explicitly unallocated residual')
  equal(trong.totals, { revenue: 260, invoices: 3, qty: 4 }, 'lens portion uses line_type fallback and net revenue')
  equal(trong.unallocated, { revenue: 0, invoices: 0 }, 'residual metadata obeys same kind filter')
  equal(gong.totals.revenue + trong.totals.revenue, all.totals.revenue, 'kind partitions exhaustive')
  equal(summary({ companyId: 1 }).totals, { revenue: 280, invoices: 3, qty: 3 }, 'company A filter applies to totals')
  equal(summary({ companyId: 2 }).totals, { revenue: 240, invoices: 3, qty: 4 }, 'company B includes zero-total header residual')
  equal(summary({ companyId: 1, kind: 'gong' }).totals, { revenue: 180, invoices: 2, qty: 2 }, 'combined company-kind scope')
  equal(summary({ companyId: 1, kind: 'gong' }).unallocated, { revenue: 50, invoices: 1 }, 'residual metadata obeys same company scope')
  for (const options of [{}, { kind: 'trong' }, { kind: 'gong' }, { companyId: 1 }, { companyId: 2, kind: 'trong' }]) {
    const report = summary(options)
    equal(report.bySource.reduce((s, r) => s + r.revenue, 0), report.totals.revenue, 'same filtered dataset by source')
    equal(report.byCompany.reduce((s, r) => s + r.revenue, 0), report.totals.revenue, 'same filtered dataset by company')
  }
  equal(summary({ companyId: 1, kind: 'gong' }).worstSellers.map((r) => r.id), [4], 'worst sellers honor company/kind/date and active status')
  const dashboard = call('dashboard:stats', range)
  equal(dashboard.rangeRevenue, all.totals.revenue, 'dashboard and report share eligible sources and cancelled status')
  equal(dashboard.rangeInvoices, 6, 'dashboard invoice count matches net report')
  equal(call('dashboard:stats', { to: '2026-10-25' }).from, '2026-10-19', 'default range based on selected end date')
  for (const channel of ['reports:summary', 'dashboard:stats', 'activity:list']) {
    for (const data of [{ from: '2026-02-30' }, { from: '2026-10-25', to: '2026-10-24' }, { from: NaN }, []]) {
      reject(() => call(channel, data), 'invalid date/filter payload ' + channel)
    }
  }
  for (const limit of [-1, 0, 0.5, NaN, Infinity, true, 101]) reject(() => summary({ limit }), 'bounded report top limit')
  reject(() => summary({ companyId: 999 }), 'unknown company')
  reject(() => summary({ kind: 'garbage' }), 'unknown kind')
  equal(call('activity:list', { ...range, limit: 1 }).map((r) => r.id), [3], 'log dates and bounded limit')
  equal(call('activity:list', { ...range, action: 'update', field: 'name' }).map((r) => r.id), [2], 'log field/action filter')
  for (const limit of [-1, 0, 1.2, NaN, Infinity, 5001, true]) reject(() => call('activity:list', { limit }), 'invalid activity limit')
  reject(() => call('activity:list', { keyword: {} }), 'invalid activity keyword')

  for (const key of ['__proto__', 'constructor', 'arbitrarySecret', 'networkToken']) reject(() => call('settings:set', key, 'value'), 'unknown/prototype setting')
  for (const value of [-1, 0.5, NaN, Infinity, true, '', '0x10', 10000001]) reject(() => call('settings:set', 'lowStockThreshold', value), 'invalid stock threshold')
  call('settings:set', 'lowStockThreshold', '0')
  call('settings:set', 'reorderPoint', 25)
  call('settings:set', 'shopName', ' Shop ')
  equal(db.prepare("SELECT value FROM settings WHERE key='lowStockThreshold'").get().value, '0', 'zero threshold preserved')
  equal(db.prepare("SELECT value FROM settings WHERE key='reorderPoint'").get().value, '25', 'valid numeric threshold')
  reject(() => call('settings:set', 'shopName', {}), 'object not stringified into setting')
  reject(() => call('settings:set', 'shopPhone', 'use note instead'), 'phone field rejects misplaced prose')
  reject(() => call('settings:set', 'shopPhone', '-'), 'phone cannot consist only of punctuation')
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('__proto__', 'malicious')
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('networkToken', 'hidden')
  const settings = call('settings:all')
  equal(Object.getPrototypeOf(settings), null, 'settings dictionary has no prototype')
  equal(Object.hasOwn(settings, '__proto__') || Object.hasOwn(settings, 'networkToken'), false, 'unknown legacy keys not exposed')
  const logo = path.join(temporary, 'shop-logo-123.png')
  fs.writeFileSync(logo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=', 'base64'))
  call('settings:set', 'shopLogoPath', logo)
  equal(call('settings:all').shopLogoPath, logo, 'selected copied logo accepted')
  reject(() => call('settings:set', 'shopLogoPath', path.join(temporary, 'outside.png')), 'arbitrary logo name rejected')
  reject(() => call('settings:set', 'shopLogoPath', path.join(temporary, '..', 'shop-logo-123.png')), 'outside userData logo rejected')
  reject(() => call('settings:set', 'shopLogoPath', 'https://example.com/image.png'), 'remote logo URL rejected')
  call('settings:set', 'shopLogoPath', '')
  const settingsBeforeBatch = db.prepare('SELECT * FROM settings ORDER BY key').all()
  reject(() => call('settings:setMany', { shopName: 'Not committed', lowStockThreshold: -1 }), 'invalid batch leaves all settings unchanged')
  equal(db.prepare('SELECT * FROM settings ORDER BY key').all(), settingsBeforeBatch, 'settings batch validation is atomic')
  db.exec("CREATE TRIGGER fail_setting BEFORE UPDATE ON settings WHEN NEW.key='lowStockThreshold' BEGIN SELECT RAISE(ABORT,'simulated write error'); END;")
  reject(() => call('settings:setMany', { shopName: 'Not committed', lowStockThreshold: 10 }), 'late write failure rolls back earlier setting')
  equal(db.prepare('SELECT * FROM settings ORDER BY key').all(), settingsBeforeBatch, 'settings batch SQL writes are atomic')
  db.exec('DROP TRIGGER fail_setting')
  call('settings:setMany', { shopName:'Atomic shop', lowStockThreshold:'0' })
  equal(call('settings:all').shopName, 'Atomic shop', 'settings batch saves all valid values')
  equal(call('settings:all').shopLogoPath, '', 'logo reset supported')
  fs.unlinkSync(logo)
  equal(db.pragma('foreign_key_check'), [], 'foreign keys intact')
  console.log(`PASS ${cases} report/settings/activity cases; real in-memory SQLite, no live database opened.`)
} finally {
  db.close()
  // Only files created above exist in this freshly-created test directory.
  for (const entry of fs.readdirSync(temporary)) fs.unlinkSync(path.join(temporary, entry))
  fs.rmdirSync(temporary)
}
