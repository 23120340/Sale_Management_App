/* App-level regressions: failed startup, LAN client, backup while selling, search, logs, Excel export.
 * Runs the production main-process modules against synthetic data in a temp folder; loopback network only. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const ts = require('typescript')
const Database = require('better-sqlite3')
const XLSX = require('xlsx')

const root = path.resolve(__dirname, '..')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sale-app-resilience-'))
const compiled = new Map()
const SERVER = path.join(root, 'src/main/network/server.ts')
let passed = 0

async function check(name, fn) {
  await fn()
  passed++
  console.log('PASS', name)
}

/** Lỗi cố ý tạo ra trong bài kiểm không cần in ra màn hình. */
async function quietly(fn) {
  const print = console.error
  console.error = () => undefined
  try { await fn() } finally { console.error = print }
}

function compile(file) {
  if (!compiled.has(file)) {
    compiled.set(file, ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
    }).outputText)
  }
  return compiled.get(file)
}

/** One independent main process: own module state and data folder, no window. */
function createApp(name, overrides = {}) {
  const userData = path.join(temp, name)
  fs.mkdirSync(userData, { recursive: true })
  const handlers = new Map(), modules = new Map(), dialog = {}, windows = [], calls = { quit: 0 }
  let bridge
  const electron = {
    app: { getPath: () => userData, getVersion: () => '0.0.0', isPackaged: false, on: () => undefined, quit: () => { calls.quit++ } },
    BrowserWindow: { getAllWindows: () => windows },
    shell: {}, dialog,
    ipcMain: {
      handle: (channel, fn) => { assert(!handlers.has(channel), `duplicate handler ${channel}`); handlers.set(channel, fn) },
      removeHandler: (channel) => handlers.delete(channel)
    },
    contextBridge: { exposeInMainWorld: (_name, api) => { bridge = api } },
    // Electron gói lỗi như thế này khi chuyển sang cửa sổ.
    ipcRenderer: { on: () => undefined, invoke: (channel, ...args) => call(channel, ...args).catch((error) => { throw new Error(`Error invoking remote method '${channel}': ${error}`) }) }
  }
  function load(target, original = false) {
    const file = path.resolve(root, target)
    if (!original && overrides[file]) return (overrides[file].instance ??= overrides[file](load))
    if (modules.has(file)) return modules.get(file).exports
    const module = { exports: {} }
    modules.set(file, module)
    const localRequire = (id) => {
      if (id === 'electron') return electron
      if (overrides[id]) return overrides[id]
      const asset = /^(.*)\?(raw|asset)$/.exec(id)
      if (asset) {
        const source = path.resolve(path.dirname(file), asset[1])
        return { __esModule: true, default: asset[2] === 'raw' ? fs.readFileSync(source, 'utf8') : source }
      }
      if (!id.startsWith('.')) return require(id)
      const base = path.resolve(path.dirname(file), id)
      return load(fs.existsSync(base + '.ts') ? base + '.ts' : path.join(base, 'index.ts'))
    }
    new Function('require', 'module', 'exports', '__filename', '__dirname', compile(file))(localRequire, module, module.exports, file, path.dirname(file))
    return module.exports
  }
  const frame = { url: 'file:///app/index.html#/sales' }
  const contents = { id: 1, mainFrame: frame, isDestroyed: () => false, once: () => {} }
  load('src/main/network/sender.ts').trustRenderer(contents, 'file:///app/index.html')
  async function call(channel, ...args) {
    const handler = handlers.get(channel)
    assert(handler, `no handler for ${channel}`)
    return handler({ sender: contents, senderFrame: frame }, ...args)
  }
  return {
    userData, handlers, dialog, windows, calls, load, call,
    /** window.api đúng như giao diện nhận được. */
    screen: () => { load('src/preload/index.ts'); return bridge },
    config: load('src/main/network/config.ts'),
    lifecycle: load('src/main/network/lifecycle.ts'),
    db: () => load('src/main/db/index.ts').rawDb()
  }
}

/** The production RPC server, bound to loopback so Windows Firewall never asks. */
const loopbackServer = () => (load) => {
  const real = load(SERVER, true)
  let server = null
  return {
    ...real,
    startNetworkServer: (port, key, handlers) => new Promise((resolve, reject) => {
      const starting = real.createRpcServer(key, handlers)
      starting.once('error', reject)
      starting.listen(port, '127.0.0.1', () => { server = starting; resolve() })
    }),
    stopNetworkServer: () => new Promise((resolve) => {
      if (!server) return resolve()
      const closing = server
      server = null
      closing.close(() => resolve())
      closing.closeAllConnections()
    })
  }
}

async function freePort() {
  const probe = net.createServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  return port
}

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
const names = (rows) => rows.map((row) => row.name).sort()

async function main() {
  await check('every screen action is forwarded, server-only, or handled on this machine', () => {
    const app = createApp('channels')
    const { REMOTE_CHANNELS, CLIENT_LOCAL_ONLY_CHANNELS } = app.load('src/main/network/channels.ts')
    const ipc = app.load('src/main/ipc/index.ts')
    app.load('src/main/ipc/network.ts').registerNetworkConfigIpc()
    ipc.registerImportLocal(); ipc.registerSystemLocal(); ipc.registerScanLocal(); ipc.registerCameraLocal()
    const local = new Set(app.handlers.keys()), serverOnly = new Set(CLIENT_LOCAL_ONLY_CHANNELS)
    const used = [...fs.readFileSync(path.join(root, 'src/preload/index.ts'), 'utf8').matchAll(/\binvoke\('([^']+)'/g)].map((match) => match[1])
    assert(used.length > 70, 'preload channels were found')
    assert.deepEqual(used.filter((channel) => !REMOTE_CHANNELS.has(channel) && !serverOnly.has(channel) && !local.has(channel)), [])
    // Registering a forwarded channel twice would make a client machine fail to start.
    assert.deepEqual([...REMOTE_CHANNELS, ...serverOnly].filter((channel) => local.has(channel)), [])
    assert.deepEqual([...serverOnly].filter((channel) => REMOTE_CHANNELS.has(channel)), [])
    const { initDatabase, closeDatabase } = app.load('src/main/db/index.ts')
    initDatabase()
    ipc.registerIpc()
    closeDatabase()
    assert.deepEqual([...REMOTE_CHANNELS, ...serverOnly].filter((channel) => !app.handlers.has(channel)), [])
  })

  const port = await freePort()
  const shop = createApp('server', { [SERVER]: loopbackServer() })
  shop.config.saveNetworkConfig(shop.config.prepareNetworkConfig({ mode: 'server', port }))
  const key = shop.config.loadNetworkConfig().pairingKey
  const { startupErrorText } = shop.load('src/main/lib/startupError.ts')

  await check('a busy port explains itself, keeps the pairing key and can be retried', async () => {
    const blocker = net.createServer()
    await new Promise((resolve) => blocker.listen(port, '127.0.0.1', resolve))
    const error = await shop.lifecycle.initDataLayer().then(() => null, (reason) => reason)
    assert.equal(error?.code, 'EADDRINUSE')
    assert.match(startupErrorText(error), /Cổng mạng của Máy chủ đang bị chương trình khác dùng/)
    await shop.lifecycle.teardownDataLayer()
    assert.equal(shop.config.loadNetworkConfig().pairingKey, key)
    await new Promise((resolve) => blocker.close(resolve))
    await shop.lifecycle.initDataLayer()
    assert(Array.isArray(await shop.call('customers:list')))
  })

  await check('asking to set the connection up again never erases the stored setup', () => {
    const file = path.join(shop.userData, 'network-config.json')
    shop.config.requestNetworkSetup()
    assert.equal(shop.config.activeNetworkConfig().mode, null)
    assert.equal(shop.config.loadNetworkConfig().pairingKey, key)
    assert.equal(shop.config.prepareNetworkConfig({ mode: 'server', port }).pairingKey, key, 'client machines stay paired')
    shop.config.saveNetworkConfig(shop.config.loadNetworkConfig())
    assert.equal(shop.config.activeNetworkConfig().mode, 'server')
    // The new setup is staged first, so an interrupted write never damages the stored one.
    assert(!fs.existsSync(`${file}.tmp`))
    fs.mkdirSync(`${file}.tmp`)
    assert.throws(() => shop.config.saveNetworkConfig({ mode: 'standalone', port }))
    assert.equal(shop.config.loadNetworkConfig().pairingKey, key)
    fs.rmdirSync(`${file}.tmp`)
  })

  await check('a failed change of connection goes back to a usable state with the old setup kept', async () => {
    const app = createApp('change')
    const lifecycle = app.lifecycle
    let failures = 0
    const original = { ...lifecycle }
    Object.defineProperties(lifecycle, {
      applyNetworkModeChange: { value: async () => { if (failures-- > 0) throw Object.assign(new Error('listen'), { code: 'EADDRINUSE' }) } },
      teardownDataLayer: { value: async () => undefined }, notifyNetworkChanged: { value: () => undefined }
    })
    app.dialog.showMessageBox = async () => ({ response: 1 })
    app.load('src/main/ipc/network.ts').registerNetworkConfigIpc()
    app.config.saveNetworkConfig(app.config.prepareNetworkConfig({ mode: 'server', port }))
    const stored = app.config.loadNetworkConfig()
    failures = 1
    await assert.rejects(app.call('network:setConfig', { mode: 'standalone', port }), /Cổng mạng/)
    assert.deepEqual(app.config.loadNetworkConfig(), stored)
    assert.equal((await app.call('network:getConfig')).mode, 'server')
    failures = 2
    await assert.rejects(app.call('network:setConfig', { mode: 'standalone', port }), /Dữ liệu đã lưu vẫn được giữ/)
    assert.deepEqual(app.config.loadNetworkConfig(), stored)
    assert.equal((await app.call('network:getConfig')).mode, null, 'the setup screen is shown instead of a dead window')
    assert(original.initDataLayer)
  })

  await check('a damaged data file is reported and left untouched', async () => {
    const app = createApp('damaged')
    const file = path.join(app.userData, 'salemanagement.db'), bytes = Buffer.alloc(8192, 'not a database ')
    fs.writeFileSync(file, bytes)
    app.config.saveNetworkConfig({ mode: 'standalone', port })
    const error = await app.lifecycle.initDataLayer().then(() => null, (reason) => reason)
    assert.match(startupErrorText(error), /Tệp dữ liệu bị hỏng/)
    assert(fs.readFileSync(file).equals(bytes))
    assert.match(startupErrorText({ code: 'SQLITE_BUSY' }), /chương trình khác mở/)
    assert.match(startupErrorText({ code: 'SQLITE_CANTOPEN' }), /Không đọc\/ghi được/)
    assert.match(startupErrorText({ code: 'EACCES', syscall: 'open' }), /Không đọc\/ghi được/)
    assert.match(startupErrorText({ code: 'EACCES', syscall: 'listen' }), /cổng mạng/)
    assert.match(startupErrorText({ code: 'ENOSPC' }), /Ổ đĩa đã đầy/)
    assert.equal(startupErrorText(new Error('Lý do khác')), 'Lý do khác')
    await app.lifecycle.teardownDataLayer()
  })

  await check('a damaged or missing data file is recovered from the newest good backup', () => quietly(async () => {
    const app = createApp('recover'), file = path.join(app.userData, 'salemanagement.db'), prompts = []
    const { openDataLayer } = app.load('src/main/startup.ts')
    const { backupDirectory, createDatabaseBackup } = app.load('src/main/lib/backup.ts')
    const { waitForDatabaseMaintenance } = app.load('src/main/lib/databaseMaintenance.ts')
    const start = async (...answers) => {
      prompts.length = 0
      app.dialog.showMessageBox = async (options) => {
        prompts.push(options)
        const response = options.buttons.indexOf(answers.shift())
        assert(response >= 0, `unexpected question: ${options.detail}`)
        return { response }
      }
      return openDataLayer(() => false)
    }
    const customers = async () => names(await app.call('customers:list'))
    const stop = async () => { await waitForDatabaseMaintenance(); await app.lifecycle.teardownDataLayer() }
    const clearBackups = () => { for (const name of fs.readdirSync(backupDirectory())) fs.rmSync(path.join(backupDirectory(), name)) }
    app.config.saveNetworkConfig({ mode: 'standalone', port })

    assert.equal(await start(), true, 'a new shop opens without questions')
    await waitForDatabaseMaintenance()
    clearBackups()
    const older = path.join(temp, 'ban-sao-cu.db')
    await createDatabaseBackup('auto-daily', older)
    await app.call('customers:create', { name: 'Khách cũ' })
    const good = path.join(backupDirectory(), `backup-auto-daily-20261225-081500-${randomUUID()}.db`)
    await createDatabaseBackup('auto-daily', good)
    fs.writeFileSync(path.join(backupDirectory(), `backup-auto-daily-20261226-081500-${randomUUID()}.db`), Buffer.alloc(8192))
    // Vừa chép từ máy khác sang: ngày của tệp mới nhất nhưng nội dung cũ nhất.
    fs.copyFileSync(older, path.join(backupDirectory(), `backup-auto-daily-20261224-081500-${randomUUID()}.db`))
    await app.call('customers:create', { name: 'Khách sau bản sao' })
    await stop()

    // Mất điện: tệp còn nguyên kích thước nhưng toàn số 0, tệp -wal cũ còn nằm lại.
    const broken = Buffer.alloc(fs.statSync(file).size)
    fs.writeFileSync(file, broken)
    fs.writeFileSync(file + '-wal', 'cũ')
    assert.equal(await start('Dùng bản sao lưu'), true)
    assert.deepEqual(prompts[0].buttons, ['Dùng bản sao lưu', 'Thử lại', 'Thoát'])
    assert.match(prompts[0].detail, /bị hỏng[^]*08:15 ngày 25\/12\/2026/)
    assert.deepEqual(await customers(), ['Khách cũ'])
    const kept = fs.readdirSync(app.userData).filter((name) => /\.hong-\d{8}-\d{6}$/.test(name))
    assert.equal(kept.length, 1)
    assert(fs.readFileSync(path.join(app.userData, kept[0])).equals(broken), 'the damaged file is kept for rescue')
    assert(!fs.readdirSync(app.userData).some((name) => name.includes('.restore-')))
    await stop()

    fs.rmSync(file)
    assert.equal(await start('Thoát'), false)
    assert.deepEqual(prompts[0].buttons, ['Dùng bản sao lưu', 'Mở dữ liệu trống', 'Thoát'])
    assert.equal(app.calls.quit, 1)
    assert(!fs.existsSync(file), 'never opens an empty shop on its own')
    assert.equal(await start('Dùng bản sao lưu'), true)
    assert.deepEqual(await customers(), ['Khách cũ'])
    await stop()

    // Máy không còn bản sao nào dùng được: chọn tệp trên USB; bấm Hủy thì hỏi lại.
    const stick = path.join(temp, 'usb-khac')
    fs.mkdirSync(stick)
    fs.renameSync(good, path.join(stick, 'sao-luu.db'))
    clearBackups()
    fs.writeFileSync(file, broken)
    const picks = [[], [path.join(stick, 'sao-luu.db')]]
    app.dialog.showOpenDialog = async () => { const filePaths = picks.shift(); return { canceled: !filePaths.length, filePaths } }
    assert.equal(await start('Chọn tệp sao lưu', 'Chọn tệp sao lưu'), true)
    assert.equal(prompts.length, 2)
    assert.deepEqual(await customers(), ['Khách cũ'])
    assert.deepEqual(fs.readdirSync(stick), ['sao-luu.db'])
    await stop()

    fs.rmSync(file)
    assert.equal(await start('Mở dữ liệu trống'), true)
    assert.deepEqual(await customers(), [])
    await stop()
    assert.equal(await start(), true, 'the new shop opens without questions next time')
    await stop()
  }))

  await check('a partly damaged shop still opens, says so, and can be restored from inside the app', () => quietly(async () => {
    const app = createApp('partly-damaged'), file = path.join(app.userData, 'salemanagement.db')
    const { waitForDatabaseMaintenance } = app.load('src/main/lib/databaseMaintenance.ts')
    const { backupDirectory, createDatabaseBackup } = app.load('src/main/lib/backup.ts')
    app.config.saveNetworkConfig({ mode: 'standalone', port })
    await app.lifecycle.initDataLayer()
    await waitForDatabaseMaintenance()
    const add = app.db().prepare('INSERT INTO customers(name) VALUES(?)')
    app.db().transaction(() => { for (let i = 0; i < 3000; i++) add.run(`Khách số ${i}`) })()
    const good = await createDatabaseBackup('manual', path.join(temp, 'ban-tot.db'))
    const page = app.db().prepare("SELECT pageno FROM dbstat WHERE name='customers' AND pagetype='leaf' LIMIT 1 OFFSET 5").pluck().get()
    const size = app.db().pragma('page_size', { simple: true })
    await app.lifecycle.teardownDataLayer()
    const bytes = fs.readFileSync(file), spoiled = (data) => data.subarray((page - 1) * size, page * size).every((byte) => byte === 0x5a)
    bytes.fill(0x5a, (page - 1) * size, page * size)
    fs.writeFileSync(file, bytes)
    for (const name of fs.readdirSync(backupDirectory())) fs.rmSync(path.join(backupDirectory(), name))

    await app.lifecycle.initDataLayer()
    await waitForDatabaseMaintenance()
    const screen = app.screen(), advice = /^Tệp dữ liệu bị hỏng\. Vào Cài đặt, bấm “Phục hồi từ tệp sao lưu”\.$/
    assert.match(await screen.system.backupWarning(), advice)
    await assert.rejects(screen.customers.list(), { message: advice })
    app.dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(temp, 'ban-sao-hong.db') })
    assert.match((await screen.system.backupData()).error, advice)
    assert(!fs.existsSync(path.join(temp, 'ban-sao-hong.db')), 'a damaged copy never passes for a backup')

    let picked = path.join(temp, 'khong-phai-ban-sao.db')
    fs.writeFileSync(picked, Buffer.alloc(8192, 'không phải dữ liệu '))
    app.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] })
    app.dialog.showMessageBox = async () => ({ response: 1 })
    assert.match((await screen.system.restoreData()).error, /^Tệp vừa chọn không phải bản sao lưu hoặc đã hỏng/)
    picked = good.path
    const result = await screen.system.restoreData()
    assert.equal(result.ok, true, result.error)
    assert.equal(app.db().prepare("SELECT COUNT(*) FROM customers WHERE name LIKE 'Khách số %'").pluck().get(), 3000)
    assert.equal(await screen.system.backupWarning(), null, 'the warning goes away as soon as the data is good again')
    assert.match(path.basename(result.backupPath), /^salemanagement\.db\.hong-\d{8}-\d{6}$/)
    assert(spoiled(fs.readFileSync(result.backupPath)), 'the damaged file is kept for rescue')
    assert.deepEqual(fs.readdirSync(app.userData).filter((name) => /\.(?:restore|previous)-/.test(name)), [])
    await waitForDatabaseMaintenance()
    await app.lifecycle.teardownDataLayer()
  }))

  await check('a restore that cannot open the new file puts the old one back, newest sales included', async () => {
    const { replaceDatabaseWithRollback } = shop.load('src/main/lib/databaseFiles.ts')
    for (const [keepOld, unsaved] of [[false, true], [true, true], [false, false], [true, false]]) {
      const folder = path.join(temp, `doi-tep-${keepOld}-${unsaved}`), live = path.join(folder, 'live.db'), staged = path.join(folder, 'moi.db')
      fs.mkdirSync(folder)
      fs.writeFileSync(live, 'dữ liệu cũ')
      if (unsaved) fs.writeFileSync(live + '-wal', 'đơn mới nhất')
      fs.writeFileSync(staged, 'bản sao')
      const opened = []
      const lifecycle = { close: () => undefined, open: () => { opened.push(fs.readFileSync(live, 'utf8')); if (opened.length === 1) { fs.writeFileSync(live + '-wal', 'của bản sao'); throw new Error('không mở được') } } }
      await assert.rejects(replaceDatabaseWithRollback(live, staged, live + '.hong', lifecycle, keepOld), /đã mở lại dữ liệu trước đó/)
      assert.deepEqual(opened, ['bản sao', 'dữ liệu cũ'])
      if (unsaved) assert.equal(fs.readFileSync(live + '-wal', 'utf8'), 'đơn mới nhất')
      assert.deepEqual(fs.readdirSync(folder).sort(), unsaved ? ['live.db', 'live.db-wal'] : ['live.db'])
    }
  })

  await check('the startup question offers the connection setup only where there is a connection', () => quietly(async () => {
    for (const [mode, buttons] of [['standalone', ['Thử lại', 'Thoát']], ['server', ['Thử lại', 'Thiết lập lại kết nối', 'Thoát']]]) {
      const app = createApp(`unreadable-${mode}`), asked = []
      app.config.saveNetworkConfig(mode === 'server' ? app.config.prepareNetworkConfig({ mode, port }) : { mode, port })
      fs.mkdirSync(path.join(app.userData, 'salemanagement.db'))
      app.dialog.showMessageBox = async (options) => { asked.push(options); return { response: options.buttons.indexOf('Thoát') } }
      assert.equal(await app.load('src/main/startup.ts').openDataLayer(() => false), false)
      assert.deepEqual(asked.map((options) => options.buttons), [buttons])
      assert.match(asked[0].detail, /Không đọc\/ghi được tệp dữ liệu/)
      assert.equal(app.calls.quit, 1)
    }
  }))

  await check('an older database gains the speed indexes and opens twice safely', () => {
    const app = createApp('older')
    const { initDatabase, closeDatabase, rawDb } = app.load('src/main/db/index.ts')
    const added = ['idx_invoices_customer', 'idx_invoice_items_var', 'idx_stock_in_items_doc', 'idx_stock_in_items_var', 'idx_prescriptions_inv']
    const old = new Database(path.join(app.userData, 'salemanagement.db'))
    old.exec(fs.readFileSync(path.join(root, 'src/main/db/schema.sql'), 'utf8'))
    for (const index of added) old.exec(`DROP INDEX ${index}`)
    old.exec("INSERT INTO customers(id,name,phone) VALUES(1,'Khách cũ','0900000001')")
    old.close()
    for (let run = 0; run < 2; run++) {
      initDatabase()
      const found = rawDb().prepare("SELECT name FROM sqlite_master WHERE type='index'").pluck().all()
      assert.deepEqual(added.filter((index) => !found.includes(index)), [])
      assert.equal(rawDb().prepare('SELECT name FROM customers WHERE id=1').pluck().get(), 'Khách cũ')
      closeDatabase()
    }
  })

  const till = createApp('client')
  till.config.saveNetworkConfig({ mode: 'client', serverHost: '127.0.0.1', port, pairingKey: key })
  await till.lifecycle.initDataLayer()
  const categories = await till.call('categories:list')
  const category = (group) => categories.find((row) => (row.groupName ?? row.group_name) === group).id
  let frameId, hoa

  await check('a client machine can record visits and delete an invoice with stock returned', async () => {
    const created = await till.call('products:create', { name: 'Gọng nhựa đen Titan', sku: 'TT-88', categoryId: category('Gọng'), costPrice: 200000, salePrice: 500000, quantity: 5 })
    frameId = created.id
    hoa = await till.call('customers:create', { name: 'Nguyễn Thị Hoa', phone: '0912345678', visitDate: today() })
    const visit = await till.call('visits:create', { customerId: hoa.id, date: today(), note: 'Bảo hành' })
    assert.equal((await till.call('visits:byCustomer', hoa.id)).length, 2)
    assert.deepEqual(await till.call('visits:delete', visit.id), { ok: true })
    assert.equal((await till.call('visits:byCustomer', hoa.id)).length, 1)
    const stock = async () => (await till.call('products:list')).find((row) => row.id === frameId).stock
    const sale = await till.call('sales:create', { requestKey: randomUUID(), customerId: hoa.id, paymentMethod: 'Tiền mặt',
      items: [{ variantId: created.variantId, lineType: 'Gọng', quantity: 2, unitPrice: 500000 }] })
    assert.equal(sale.finalTotal, 1000000, sale.error)
    assert.equal(await stock(), 3)
    assert.equal((await till.call('sales:delete', sale.id)).ok, true)
    assert.equal(await stock(), 5)
    const [entry] = await till.call('activity:list', { entityType: 'invoice', action: 'delete' })
    for (const part of [today(), 'Nguyễn Thị Hoa', '0912345678', '1.000.000', 'Gọng nhựa đen Titan ×2']) assert(entry.note.includes(part), `${part} in ${entry.note}`)
  })

  await check('server-only actions say so on a client machine', async () => {
    for (const channel of ['settings:setMany', 'data:reset', 'system:restoreData', 'import:run']) {
      await assert.rejects(till.call(channel), /chỉ thực hiện trực tiếp trên Máy chủ/)
    }
  })

  await check('customers are found without accents, by any word order and by any phone format', async () => {
    await shop.call('customers:create', { name: 'TRẦN VĂN ĐỨC', phone: '0987654321' })
    await shop.call('customers:create', { name: 'Lê Hoàng Ân', phone: '0333111222' })
    for (const query of ['nguyen thi hoa', 'NGUYỄN HOA', 'hoa nguyen', '0912 345 678', '0912.345.678', '+84912345678', '345678']) {
      assert.deepEqual(names(await till.call('customers:list', query)), ['Nguyễn Thị Hoa'], query)
    }
    for (const query of ['duc', 'Đức', 'tran van d']) assert.deepEqual(names(await till.call('customers:list', query)), ['TRẦN VĂN ĐỨC'], query)
    assert.deepEqual(await till.call('customers:list', '%'), [], 'wildcards are ordinary characters')
    assert.equal((await till.call('customers:list')).length, 3)
  })

  await check('goods are found without accents, by code, colour, brand or company', async () => {
    const brand = (await shop.call('brands:list')).find((row) => row.name === 'CATINO')
    const created = await shop.call('products:create', { name: 'Gọng kim loại', sku: 'KL-01', categoryId: category('Gọng'), brandId: brand.id, color: 'Đồi mồi', salePrice: 300000 })
    for (const query of ['kim loai catino', 'doi moi', 'kl-01', 'CATINO KL']) {
      assert.deepEqual((await till.call('variants:pickList', { keyword: query, kind: 'gong' })).map((row) => row.productId), [created.id], query)
    }
    assert.deepEqual((await till.call('variants:pickList', { keyword: 'den nhua' })).map((row) => row.productId), [frameId])
  })

  await check('the activity log names people, brands and companies instead of numbers', async () => {
    const product = (await shop.call('products:list')).find((row) => row.id === frameId)
    const brand = (await shop.call('brands:list')).find((row) => row.name === 'OLIVE')
    await shop.call('products:update', frameId, { ...product, brandId: brand.id })
    const log = await shop.call('activity:list', { entityType: 'product' })
    assert(log.some((row) => row.action === 'create' && row.entity_name === 'Gọng nhựa đen Titan' && row.new_value === '5'))
    assert.equal(log.find((row) => row.field === 'brand_id').new_value, 'OLIVE')
    const visits = await shop.call('activity:list', { keyword: 'nguyen thi hoa' })
    assert(visits.some((row) => row.note?.includes('Thêm lần ghé')) && visits.some((row) => row.note?.includes('Xóa lần ghé')))
  })

  await check('lens stock lowered by hand is logged and hidden goods leave the totals', async () => {
    const lens = await shop.call('products:create', { name: 'Tròng thử', categoryId: category('Tròng'), lensType: 'single', costPrice: 100000, salePrice: 250000 })
    await shop.call('lens:addStock', { productId: lens.id, sph: '-1.00', cyl: '0', delta: 4 })
    await shop.call('lens:setStock', { productId: lens.id, sph: '-1.00', cyl: '0', qty: 1 })
    const [lowered] = await shop.call('activity:list', { entityType: 'inventory', keyword: 'trong thu' })
    assert.deepEqual([lowered.old_value, lowered.new_value], ['4', '1'])
    const before = await shop.call('dashboard:stats')
    await shop.call('lens:setStock', { productId: lens.id, sph: '-1.00', cyl: '0', qty: 0 })
    assert((await shop.call('lens:productsWithMissingDegrees')).includes(lens.id))
    await shop.call('lens:setStock', { productId: lens.id, sph: '-1.00', cyl: '0', qty: 1 })
    shop.db().prepare("UPDATE products SET status='inactive' WHERE id=?").run(lens.id)
    assert(!(await shop.call('lens:productsWithMissingDegrees')).includes(lens.id))
    const after = await shop.call('dashboard:stats')
    assert.deepEqual([before.products - after.products, before.stock - after.stock, before.stockValue - after.stockValue], [1, 1, 100000])
  })

  await check('customer and stock-in lists use indexes instead of rereading every invoice', async () => {
    const db = shop.db(), prepare = db.prepare, statements = []
    db.prepare = function (sql) { statements.push(sql); return prepare.call(this, sql) }
    try { await shop.call('customers:list'); await shop.call('customers:list', 'hoa'); await shop.call('stockin:list') }
    finally { delete db.prepare }
    const plans = statements.map((sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(sql.includes('@') ? [{ kw: 'hoa', phone: null, limit: 10 }] : [])).map((row) => row.detail).join('\n'))
    assert(plans.length >= 3)
    for (const index of ['idx_invoices_customer', 'idx_customer_visits_customer', 'idx_stock_in_items_doc']) assert(plans.some((plan) => plan.includes(index)), index)
    for (const plan of plans) assert(!/SCAN (invoices|customer_visits|prescriptions|stock_in_items)\b/.test(plan), plan)
  })

  await check('selling continues during the automatic backup and the copy includes those sales', async () => {
    const { waitForDatabaseMaintenance } = shop.load('src/main/lib/databaseMaintenance.ts')
    const { ensureDailyDatabaseBackup, backupDirectory } = shop.load('src/main/lib/backup.ts')
    await waitForDatabaseMaintenance()
    const daily = () => fs.readdirSync(backupDirectory()).filter((name) => /^backup-auto-daily-.*\.db$/.test(name))
    assert.equal(daily().length, 1, 'opening the shop makes the first copy of the day')
    assert.equal(await ensureDailyDatabaseBackup(), null, 'one copy a day is enough')
    fs.rmSync(path.join(backupDirectory(), daily()[0]))
    const filler = shop.db().prepare("INSERT INTO activity_log(entity_type,action,note) VALUES('system','create',?)"), page = 'x'.repeat(4000)
    shop.db().transaction(() => { for (let i = 0; i < 4000; i++) filler.run(page) })()
    let finished = false
    const running = ensureDailyDatabaseBackup().finally(() => { finished = true })
    while (!finished && !fs.readdirSync(backupDirectory()).some((name) => name.includes('.partial-'))) await new Promise(setImmediate)
    assert.equal(finished, false)
    const added = await till.call('customers:create', { name: 'Khách giữa lúc sao lưu', phone: '0911222333' })
    assert(added.id, added.error)
    const backup = await running
    const copy = new Database(backup.path, { readonly: true })
    const complete = finished && copy.prepare('SELECT COUNT(*) FROM activity_log').pluck().get() > 4000
    copy.close()
    assert(complete)
    assert.equal(daily().length, 1)
  })

  await check('restore, import and reset wait for a running backup and then hold back other work', async () => {
    const maintenance = shop.load('src/main/lib/databaseMaintenance.ts'), order = []
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const snapshot = maintenance.withBackgroundSnapshot(async () => { await gate; order.push('backup') })
    assert.equal(maintenance.isDatabaseMaintenanceActive(), false)
    await assert.rejects(maintenance.withBackgroundSnapshot(async () => undefined))
    const restore = maintenance.withDatabaseMaintenance(async () => { order.push('restore') })
    await assert.rejects(shop.call('customers:list'), /sao lưu\/phục hồi\/nhập/)
    await assert.rejects(maintenance.withDatabaseMaintenance(async () => undefined))
    release()
    await Promise.all([snapshot, restore])
    assert.deepEqual(order, ['backup', 'restore'])
    assert(Array.isArray(await shop.call('customers:list')))
    await assert.rejects(maintenance.withBackgroundSnapshot(async () => { throw new Error('ổ đĩa đầy') }), /ổ đĩa đầy/)
    await maintenance.withBackgroundSnapshot(async () => undefined)
  })

  await check('backups and restores leave no stray files, on this computer or on a USB stick', async () => {
    const { backupDirectory, createDatabaseBackup, ensureDailyDatabaseBackup } = shop.load('src/main/lib/backup.ts')
    const { stageDatabaseSnapshot, removeDatabaseFile } = shop.load('src/main/lib/databaseFiles.ts')
    const old = `backup-auto-daily-20261026-000226-${randomUUID()}.db.partial-${randomUUID()}`
    for (const ext of ['', '-wal', '-shm']) fs.writeFileSync(path.join(backupDirectory(), old + ext), 'bản sao dở')
    fs.writeFileSync(path.join(backupDirectory(), 'ghi-chu.txt'), 'của người dùng')
    await ensureDailyDatabaseBackup()
    assert.deepEqual(fs.readdirSync(backupDirectory()).filter((name) => name.includes('.partial-')), [])
    assert(fs.existsSync(path.join(backupDirectory(), 'ghi-chu.txt')))

    const usb = path.join(temp, 'usb')
    fs.mkdirSync(usb)
    const saved = await createDatabaseBackup('manual', path.join(usb, 'sao-luu.db'))
    assert.deepEqual(fs.readdirSync(usb), ['sao-luu.db'])
    fs.writeFileSync(saved.path + '-wal', 'sót lại từ bản sao trước')
    await createDatabaseBackup('manual', saved.path)
    assert.deepEqual(fs.readdirSync(usb), ['sao-luu.db'], 'overwriting an old copy also drops its leftovers')
    await shop.call('customers:create', { name: 'Khách sau khi sao lưu', phone: '0911222444' })
    shop.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [saved.path] })
    for (const response of [0, 1]) {
      shop.dialog.showMessageBox = async () => ({ response })
      const result = await shop.call('system:restoreData')
      assert.equal(result.ok, response === 1, result.error)
      assert.deepEqual(fs.readdirSync(usb), ['sao-luu.db'])
      assert.deepEqual(fs.readdirSync(shop.userData).filter((name) => /\.(?:restore|previous)-/.test(name)), [])
    }
    const found = (await shop.call('customers:list')).map((row) => row.name)
    assert(found.includes('Khách giữa lúc sao lưu') && !found.includes('Khách sau khi sao lưu'), 'the restored copy is in use')

    // Bản sao đang được chương trình khác mở: tệp phụ của chương trình đó phải còn nguyên.
    const other = new Database(saved.path)
    other.exec("INSERT INTO customers(name) VALUES('Ghi từ chương trình khác')")
    const staged = path.join(temp, 'staged.db')
    await stageDatabaseSnapshot(saved.path, staged)
    assert.deepEqual(fs.readdirSync(usb).sort(), ['sao-luu.db', 'sao-luu.db-shm', 'sao-luu.db-wal'])
    other.close()
    await removeDatabaseFile(staged)
    assert.deepEqual(fs.readdirSync(temp).filter((name) => name.startsWith('staged')), [])
  })

  await check('a failed automatic backup is reported on every machine until it succeeds', () => quietly(async () => {
    const { backupDirectory, ensureDailyDatabaseBackup } = shop.load('src/main/lib/backup.ts')
    assert.equal(await till.call('backup:warning'), null)
    for (const name of fs.readdirSync(backupDirectory())) if (name.startsWith('backup-auto-daily-')) fs.rmSync(path.join(backupDirectory(), name))
    const live = shop.db()
    live.backup = async () => { throw Object.assign(new Error('database or disk is full'), { code: 'SQLITE_FULL' }) }
    await assert.rejects(ensureDailyDatabaseBackup(), /full/)
    assert.match(await shop.call('backup:warning'), /Ổ đĩa đã đầy/)
    assert.match(await till.call('backup:warning', true), /Ổ đĩa đã đầy/, 'trying again while the disk is still full')
    delete live.backup
    assert.equal(await till.call('backup:warning', true), null)
    assert.equal(fs.readdirSync(backupDirectory()).filter((name) => /^backup-auto-daily-.*\.db$/.test(name)).length, 1)
  }))

  await check('one verified copy a day leaves the machine, waits for the USB stick and never touches other files', () => quietly(async () => {
    const outside = shop.load('src/main/lib/outsideBackup.ts'), { ensureDailyDatabaseBackup } = shop.load('src/main/lib/backup.ts')
    const usb = path.join(temp, 'usb-ngoai'), away = path.join(temp, 'usb-rut'), config = path.join(shop.userData, 'outside-backup.json')
    await ensureDailyDatabaseBackup()
    await outside.ensureOutsideBackup()
    assert.equal((await shop.call('outside:status')).dir, null, 'off until a folder is chosen')
    await assert.rejects(shop.call('outside:copyNow'), /Chưa chọn/)
    fs.mkdirSync(usb)
    shop.dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
    assert.equal(await shop.call('outside:choose'), null)
    shop.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(shop.userData, 'backups')] })
    await assert.rejects(shop.call('outside:choose'), /nằm trong dữ liệu của app/)
    shop.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [usb] })
    const chosen = await shop.call('outside:choose')
    assert(chosen.lastAt && !chosen.error)
    const [folder] = fs.readdirSync(usb), inside = path.join(usb, folder), copies = () => fs.readdirSync(inside).filter((name) => name.endsWith('.db')).sort()
    assert.equal(copies().length, 1)
    const copy = new Database(path.join(inside, copies()[0]), { readonly: true })
    assert.equal(copy.prepare('SELECT count(*) n FROM customers').get().n, shop.db().prepare('SELECT count(*) n FROM customers').get().n)
    copy.close()
    await outside.ensureOutsideBackup()
    assert.equal(copies().length, 1, 'one copy a day is enough')

    const days = (count) => new Date(Date.now() - count * 86400000).toISOString(), patch = (value) => fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), ...value }))
    fs.renameSync(usb, away)
    patch({ lastAt: days(2) })
    await assert.rejects(outside.ensureOutsideBackup(), /cắm USB/)
    assert.equal(fs.existsSync(usb), false, 'a missing stick is not replaced by a new folder')
    assert.equal(await shop.call('backup:warning'), null, 'two days without the stick is not worth an alarm')
    patch({ lastAt: days(5) })
    assert.match(await shop.call('backup:warning'), /Đã 5 ngày.*ngoài máy.*cắm USB/)
    assert.match(await till.call('backup:warning', true), /ngoài máy/)
    fs.renameSync(away, usb)
    fs.writeFileSync(path.join(inside, 'anh-gia-dinh.db'), 'x')
    fs.writeFileSync(path.join(inside, 'sao-luu-20200101-000000-aaaa.db.dang-chep'), 'x')
    for (let day = 1; day <= 35; day++) fs.writeFileSync(path.join(inside, `sao-luu-2020${String(1 + (day / 29 | 0)).padStart(2, '0')}${String(1 + day % 28).padStart(2, '0')}-0000${String(day).padStart(2, '0')}-aaaa.db`), 'x')
    assert.equal(await shop.call('backup:warning', true), null)
    assert.equal(copies().filter((name) => name.startsWith('sao-luu-')).length, 30)
    assert(copies().at(-1).startsWith(`sao-luu-${today().replaceAll('-', '')}`), 'the newest copy survives pruning')
    assert.equal(fs.existsSync(path.join(inside, 'anh-gia-dinh.db')), true)
    assert.equal(fs.readdirSync(inside).some((name) => name.endsWith('.dang-chep')), false)
    await assert.rejects(till.call('outside:status'), /Máy chủ/)
    assert.equal((await shop.call('outside:stop')).dir, null)
    assert(copies().length > 0)
  }))

  const goods = async (name, quantity = 10) => {
    const category = (await shop.call('categories:list')).find((row) => row.group_name === 'Gọng')
    return shop.call('products:create', { name, sku: name.toUpperCase().replaceAll(' ', '-'), categoryId: category.id, costPrice: 100000, salePrice: 500000, quantity, minQuantity: 0 })
  }
  await check('a deposit leaves a debt that is collected once, from any machine', async () => {
    const product = await goods('Gong dat coc'), customer = await shop.call('customers:create', { name: 'Khách Đặt Cọc', phone: '0909111222' })
    const revenue = async () => (await shop.call('reports:summary', {})).totals.revenue, before = await revenue()
    const sell = (paid) => till.call('sales:create', { customerId: customer.id, delivered: false, paid, paymentMethod: 'Tiền mặt', items: [{ variantId: product.variantId, lineType: 'Gọng', quantity: 1, unitPrice: 500000 }] })
    const sale = await sell(200000), collect = (machine, value) => machine.call('sales:collect', { id: sale.id, method: 'Chuyển khoản', ...value })
    assert.equal(await revenue(), before + 500000)
    assert.equal((await till.call('sales:undelivered')).find((row) => row.id === sale.id).paid, 200000)
    assert.equal((await till.call('sales:debts')).some((row) => row.id === sale.id), false, 'still waiting for the glasses')
    await shop.call('sales:setDelivered', sale.id, true)
    assert.deepEqual((await till.call('sales:debts')).filter((row) => row.id === sale.id).map((row) => [row.paid, row.finalTotal]), [[200000, 500000]])
    assert.match((await collect(till, { amount: 300001, expectedPaid: 200000 })).error, /lớn hơn số còn thiếu/)
    assert.match((await collect(till, { amount: 0, expectedPaid: 200000 })).error, /Chưa nhập/)
    assert.deepEqual(await collect(till, { amount: 100000, expectedPaid: 200000 }), { ok: true, paid: 300000, left: 200000 })
    assert.match((await collect(shop, { amount: 100000, expectedPaid: 200000 })).error, /vừa được thu tiền/, 'the same payment is never taken twice')
    assert.deepEqual(await collect(shop, { amount: 200000, expectedPaid: 300000 }), { ok: true, paid: 500000, left: 0 })
    assert.equal((await shop.call('sales:debts')).some((row) => row.id === sale.id), false)
    assert.equal(await revenue(), before + 500000, 'collecting is not a second sale')
    const second = await sell(0)
    assert.equal((await shop.call('sales:collect', { id: second.id, amount: 500000, expectedPaid: 0, method: 'Thẻ', deliver: true })).left, 0)
    assert.equal((await shop.call('sales:undelivered')).some((row) => row.id === second.id), false)
    assert.match((await shop.call('activity:list', {})).map((row) => row.note).join('\n'), /Thu thêm 100\.000đ \(Chuyển khoản\), còn thiếu 200\.000đ/)
  })

  await check('customers overdue for an eye test are listed until called', async () => {
    const db = shop.db(), ago = (months) => db.prepare("SELECT date('now','localtime',?) AS d").get(`-${months} months`).d
    const add = async (name, phone, rx, visit) => {
      const { id } = await shop.call('customers:create', { name, phone })
      if (rx) db.prepare("INSERT INTO prescriptions (customer_id, date, sph_od) VALUES (?, ?, '-1.00')").run(id, rx)
      if (visit) db.prepare('INSERT INTO customer_visits (customer_id, date) VALUES (?, ?)').run(id, visit)
      return id
    }
    const due = await add('Nhắc Đo Lại', '0911000001', ago(14)), nine = await add('Nhắc Chín Tháng', '0911000002', ago(9))
    const hidden = [await add('Nhắc Mới Ghé', '0911000003', ago(20), ago(1)), await add('Nhắc Không Số', null, ago(20)), await add('Nhắc Chưa Đo', '0911000004', null, ago(20))]
    const ids = async (months) => (await till.call('reminders:list', months)).map((row) => row.id)
    assert((await ids(12)).includes(due) && !(await ids(12)).includes(nine) && (await ids(6)).includes(nine))
    assert(!(await ids(6)).some((id) => hidden.includes(id)))
    const visits = (await shop.call('visits:byCustomer', due)).length, called = await till.call('reminders:done', due)
    assert(!(await ids(6)).includes(due))
    assert.equal((await shop.call('visits:byCustomer', due)).length, visits, 'a phone call is not a visit')
    await till.call('reminders:undo', called.id)
    assert((await ids(12)).includes(due))
    await till.call('reminders:done', due)
    db.prepare('UPDATE customer_reminders SET date=?').run(ago(4))
    assert((await ids(12)).includes(due), 'called again after three months')
    await assert.rejects(shop.call('reminders:list', 0))
  })

  await check('the owner PIN guards deleting, reports, reset and restore on every machine', async () => {
    const product = await goods('Gong ma pin'), sell = () => shop.call('sales:create', { items: [{ variantId: product.variantId, lineType: 'Gọng', quantity: 1, unitPrice: 500000 }] })
    const sale = await sell(), screen = till.screen()
    assert.deepEqual(await screen.owner.status(), { hasPin: false, unlocked: true })
    for (const bad of ['12', 'abcd', 1234, '1234567']) await assert.rejects(shop.call('owner:setPin', bad), /4 đến 6/)
    await assert.rejects(till.call('owner:setPin', '1111'), /Máy chủ/)
    await shop.call('owner:setPin', '2468')
    assert.equal(JSON.stringify(shop.db().prepare('SELECT * FROM settings').all()).includes('2468'), false)
    assert.equal(JSON.stringify(await till.call('settings:all')).includes('pin'), false)
    let asked = 0
    shop.dialog.showMessageBox = async () => { asked++; return { response: 0 } }
    shop.dialog.showOpenDialog = async () => { asked++; return { canceled: true, filePaths: [] } }
    for (const token of [undefined, null, '', 'x'.repeat(48)]) {
      await assert.rejects(till.call('sales:delete', sale.id, token), /Cần mã PIN/)
      await assert.rejects(till.call('reports:summary', {}, token), /Cần mã PIN/)
      for (const channel of ['data:reset', 'system:restoreData']) await assert.rejects(shop.call(channel, token), /Cần mã PIN/)
      await assert.rejects(shop.call('owner:setPin', null, token), /Cần mã PIN/)
    }
    assert.equal(asked, 0)
    assert((await sell()).id, 'selling never asks')
    await assert.rejects(screen.owner.unlock('1111'), /Sai mã PIN/)
    await screen.owner.unlock('2468')
    assert.deepEqual(await screen.owner.status(), { hasPin: true, unlocked: true })
    assert((await screen.reports.summary({})).totals)
    assert.equal((await screen.sales.remove(sale.id)).ok, true)
    const now = Date.now
    try {
      Date.now = () => now() + 9 * 60000; assert((await shop.call('owner:status', null)).hasPin)
      Date.now = () => now() + 11 * 60000; assert.equal((await screen.owner.status().catch((error) => ({ error: String(error) }))).unlocked ?? false, false, 'the shop locks itself again')
    } finally { Date.now = now }
    for (let i = 0; i < 5; i++) await assert.rejects(shop.call('owner:unlock', '0000'), /Sai mã PIN/)
    await assert.rejects(shop.call('owner:unlock', '2468'), /Chờ một phút/)
    try { Date.now = () => now() + 61000; assert(await shop.call('owner:unlock', '2468')) } finally { Date.now = now }
    const forgotten = path.join(shop.userData, 'quen-pin.txt')
    fs.writeFileSync(forgotten, '')
    assert.deepEqual(await shop.call('owner:status', null), { hasPin: false, unlocked: true })
    assert.equal(fs.existsSync(forgotten), false)
    assert((await shop.call('reports:summary', {})).totals)
  })

  await check('label suggestions are reused while nothing changes and refreshed after any change', () => {
    const db = shop.db(), store = shop.load('src/main/scan/store.ts'), { parseLabelText } = shop.load('src/shared/scan.ts')
    const draft = randomUUID(), id = store.createScanJob(db, draft, randomUUID(), Buffer.alloc(100, 88))
    db.prepare("UPDATE scan_jobs SET status='ready',fields_json=? WHERE id=?").run(JSON.stringify(parseLabelText('TT-88 500.000')), id)
    const prepare = db.prepare
    const read = () => {
      let count = 0
      db.prepare = function (sql) { count++; return prepare.call(this, sql) }
      try { return { ids: store.getScanJobs(db, draft)[0].candidates.map((row) => row.productId), count } } finally { delete db.prepare }
    }
    const first = read(), again = read()
    assert(first.ids.includes(frameId), 'label matched by its code')
    assert.deepEqual(again.ids, first.ids)
    assert(again.count <= 2 && again.count < first.count, `${first.count} then ${again.count} statements`)
    db.prepare("UPDATE products SET status='inactive' WHERE id=?").run(frameId)
    assert(!read().ids.includes(frameId))
    const other = new Database(db.name)
    other.prepare("UPDATE products SET status='active' WHERE id=?").run(frameId)
    other.close()
    assert(read().ids.includes(frameId), 'a change made through another connection counts too')
  })

  await check('an unreachable or interrupted server is explained in plain words', async () => {
    const { createRpcServer } = shop.load(SERVER, true), { remoteCall } = till.load('src/main/network/transport.ts')
    const server = createRpcServer(key, new Map([['customers:list', () => { server.closeAllConnections(); return new Promise(() => {}) }]]))
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const interrupted = server.address().port
    await assert.rejects(remoteCall('127.0.0.1', interrupted, key, 'customers:list'), /Mất kết nối khi Máy chủ đang xử lý\. Kiểm tra lịch sử trước khi nhập lại/)
    await new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections() })
    await assert.rejects(remoteCall('127.0.0.1', interrupted, key), /Không kết nối được tới Máy chủ\. Kiểm tra máy chủ đang mở ứng dụng/)
  })

  await check('the address shown for client machines skips virtual network cards', () => {
    const { localNetworkAddress, preferPhysicalHosts } = shop.load('src/main/network/lanAddress.ts')
    const card = (address, mac = '3c:52:82:11:22:33') => [{ address, mac, family: 'IPv4', internal: false }]
    const interfaces = { 'VirtualBox Host-Only': card('192.168.56.1', '0a:00:27:00:00:05'), 'Ethernet 2': card('192.168.50.1', '0a:00:27:00:00:06'),
      'vEthernet (WSL)': card('172.20.0.1', '00:15:5d:aa:bb:cc'), Bluetooth: card('169.254.10.10'), 'Wi-Fi': card('192.168.1.20') }
    assert.equal(localNetworkAddress(interfaces), '192.168.1.20')
    assert.deepEqual(preferPhysicalHosts(['192.168.56.1', '192.168.1.20'], interfaces), ['192.168.1.20'])
    assert.equal(localNetworkAddress({ 'VirtualBox Host-Only': card('192.168.56.1', '0a:00:27:00:00:05') }), '192.168.56.1', 'a lone virtual card is better than nothing')
    assert.equal(localNetworkAddress({}), null)
  })

  await check('saving over an Excel file that is open gives a reason instead of silence', async () => {
    let failure = null
    const app = createApp('excel', { xlsx: { ...XLSX, writeFile: (...args) => { if (failure) throw Object.assign(new Error('write failed'), { code: failure }); return XLSX.writeFile(...args) } } })
    app.load('src/main/network/registry.ts').patchIpcMainForRegistry()
    app.load('src/main/ipc/system.ts').registerSystemLocal()
    const filePath = path.join(app.userData, 'bao-cao.xlsx')
    app.dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    const data = { defaultName: 'bao-cao', sheets: [{ name: 'Báo cáo', rows: [{ 'Sản phẩm': 'Gọng nhựa', 'Số lượng': 2 }] }] }
    for (const code of ['EBUSY', 'EPERM', 'EACCES']) { failure = code; assert.match((await app.call('export:toExcel', data)).error, /đang mở trong Excel/) }
    failure = 'ENOSPC'
    assert.match((await app.call('export:toExcel', data)).error, /Ổ đĩa đã đầy/)
    failure = null
    assert.deepEqual(await app.call('export:toExcel', data), { ok: true, path: filePath })
    const book = XLSX.read(fs.readFileSync(filePath))
    assert.deepEqual(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]), data.sheets[0].rows)
    const wide = { defaultName: 'don', sheets: [{ name: 'Đơn', rows: [{ 'Mã khách': 1500, 'Khách hàng': 'Khách có họ tên khá dài để thử', 'Tiền': 1500000 }, { 'Tiền': 20, 'Ghi chú': 'x'.repeat(200) }] }] }
    assert.equal((await app.call('export:toExcel', wide)).ok, true)
    const styled = XLSX.read(fs.readFileSync(filePath), { cellStyles: true, cellNF: true }), sheet = styled.Sheets[styled.SheetNames[0]]
    assert.equal(sheet.C2.z, '#,##0', 'money is grouped by thousands')
    assert.notEqual(sheet.A2.z, '#,##0', 'a record number is not money')
    assert.equal(sheet['!cols'].length, 4)
    assert(sheet['!cols'][1].wch > 28 && sheet['!cols'][3].wch < 70, 'columns fit their text up to a limit')
    app.dialog.showSaveDialog = async () => ({ canceled: true })
    assert.deepEqual(await app.call('export:toExcel', data), { ok: false }, 'cancelling is not an error')
  })

  await check('Windows dialogs belong to the shop window and cannot hide behind it', async () => {
    const app = createApp('dialogs'), dialogs = app.load('src/main/lib/dialogs.ts'), options = { title: 'Sao lưu dữ liệu' }, asked = []
    let visible = false
    const win = { isVisible: () => visible }
    for (const kind of ['showMessageBox', 'showOpenDialog', 'showSaveDialog']) {
      app.dialog[kind] = async (...args) => { asked.push(args); return { kind } }
      app.windows.length = 0
      assert.deepEqual(await dialogs[kind](options), { kind })
      app.windows.push(win)
      visible = false; await dialogs[kind](options)
      visible = true; await dialogs[kind](options)
      assert.deepEqual(asked.splice(0), [[options], [options], [win, options]], kind)
    }
    const sources = fs.readdirSync(path.join(root, 'src/main'), { recursive: true }).filter((file) => file.endsWith('.ts') && path.basename(file) !== 'dialogs.ts')
    assert(sources.length > 40)
    assert.deepEqual(sources.filter((file) => /\bdialog\b[^;]*from 'electron'|\bdialog\.show/.test(fs.readFileSync(path.join(root, 'src/main', file), 'utf8'))), [])
  })

  await check('dates read day/month/year on every screen', () => {
    const { formatDate, formatDateTime, formatTime, localISO } = shop.load('src/renderer/src/lib/format.ts')
    assert.equal(formatDate('2026-03-05'), '05/03/2026')
    assert.equal(formatDateTime('2026-03-05 08:07:09'), '05/03/2026 08:07')
    assert.equal(formatTime(new Date(2026, 2, 5, 21, 4)), '21:04')
    assert.equal(formatDate(null), '—')
    assert.equal(formatDate('không rõ'), 'không rõ')
    assert.equal(localISO(new Date(2026, 0, 1, 0, 30)), '2026-01-01')
  })

  await till.lifecycle.teardownDataLayer()
  await shop.lifecycle.teardownDataLayer()
  assert.equal(shop.handlers.has('customers:list'), false)
}

main().then(() => {
  fs.rmSync(temp, { recursive: true, force: true })
  console.log(`PASS ${passed} app resilience cases`)
  process.exit(0)
}).catch((error) => {
  console.error(error)
  process.exit(1)
})
