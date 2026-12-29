/* Focused executable regression tests for real transport/IPC code; no live app or customer DB. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sale-network-security-'))
const localHandlers = new Map(), cache = new Map(), overrides = new Map()
let maintenance = false
let maintenanceWait = async () => undefined
const electron = { app: { getPath: () => temp }, BrowserWindow: { getAllWindows: () => [] }, ipcMain: {
  handle: (name, fn) => { assert(!localHandlers.has(name), `duplicate ${name}`); localHandlers.set(name, fn) },
  removeHandler: name => localHandlers.delete(name)
} }
function load(relative) {
  const file = path.resolve(root, relative)
  if (overrides.has(file)) return overrides.get(file)
  if (cache.has(file)) return cache.get(file).exports
  const mod = { exports: {} }; cache.set(file, mod)
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const req = id => {
    if (id === 'electron') return electron
    if (id.endsWith('/databaseMaintenance')) return { isDatabaseMaintenanceActive: () => maintenance, waitForDatabaseMaintenance: () => maintenanceWait() }
    return id.startsWith('.') ? load(path.relative(root, path.resolve(path.dirname(file), id + '.ts'))) : require(id)
  }
  new Function('require', 'module', 'exports', '__dirname', code)(req, mod, mod.exports, path.dirname(file))
  return mod.exports
}
async function main() {
  const sec = load('src/main/network/security.ts')
  const channels = load('src/main/network/channels.ts')
  const sender = load('src/main/network/sender.ts')
  const registry = load('src/main/network/registry.ts')
  const cfg = load('src/main/network/config.ts')
  const { createRpcServer } = load('src/main/network/server.ts')
  const { remoteCall } = load('src/main/network/transport.ts')
  let passed = 0
  const check = (name, fn) => { fn(); passed++; console.log('PASS', name) }
  const key = sec.createPairingKey(), other = sec.createPairingKey()
  check('strong generated pairing key and key validation', () => { assert(sec.isPairingKey(key)); assert.notEqual(key, other); assert(!sec.isPairingKey('password')) })
  check('strict config mode port and IP validation', () => {
    for (const port of [0, -1, 1023, 65536, '4321', NaN, 1.5]) assert.throws(() => sec.validatePort(port))
    for (const host of ['127.0.0.1/rpc', 'user@192.168.1.1', 'http://127.0.0.1', '0.0.0.0', 'localhost', '::']) assert.throws(() => sec.validateHost(host))
    assert.equal(sec.rpcEndpoint('::1',4321),'http://[::1]:4321/rpc')
    assert.throws(() => cfg.validateNetworkConfig({mode:'oops',port:4321}))
    assert.throws(() => cfg.validateNetworkConfig({mode:'client',serverHost:'127.0.0.1',port:4321}))
  })
  check('old unpaired config fails closed and new server key is persisted', () => {
    fs.writeFileSync(path.join(temp,'network-config.json'),JSON.stringify({mode:'server',port:4321}))
    assert.equal(cfg.loadNetworkConfig().mode,null)
    const serverCfg=cfg.prepareNetworkConfig({mode:'server',port:4321});cfg.saveNetworkConfig(serverCfg)
    assert.equal(cfg.loadNetworkConfig().pairingKey,serverCfg.pairingKey)
    assert.equal(cfg.prepareNetworkConfig({mode:'server',port:4321}).pairingKey,serverCfg.pairingKey)
    const visible=cfg.publicNetworkConfig(serverCfg)
    assert.equal(visible.paired,true);assert(!Object.hasOwn(visible,'pairingKey'));assert(!JSON.stringify(visible).includes(serverCfg.pairingKey))
  })
  check('authenticated encryption rejects altered data and reflected responses', () => {
    const encrypted=sec.sealMessage({private:'customer phone'},key,'request')
    assert(!encrypted.includes('customer phone'));assert.deepEqual(sec.openMessage(encrypted,key,'request'),{private:'customer phone'})
    assert.throws(()=>sec.openMessage(encrypted,other,'request'))
    assert.throws(()=>sec.openMessage(encrypted,key,'response'))
    const altered=JSON.parse(encrypted);altered.data=Buffer.from('tampered').toString('base64')
    assert.throws(()=>sec.openMessage(JSON.stringify(altered),key,'request'))
  })
  check('replay and stale/future nonce rejection, response bound to request', () => {
    const guard=new sec.ReplayGuard(), id='a'.repeat(32), now=Date.now()
    assert(guard.accept(id,now,now));assert(!guard.accept(id,now,now))
    assert(!guard.accept('b'.repeat(32),now-sec.CLOCK_WINDOW_MS-1,now))
    assert(!guard.accept('c'.repeat(32),now+sec.CLOCK_WINDOW_MS+1,now))
    assert.throws(()=>sec.readRpcResponse({requestId:'wrong',result:1},id))
    assert.equal(sec.readRpcResponse({requestId:id,result:1},id).result,1)
  })
  const frame={url:'file:///app/index.html#/sales'}, contents={id:9,mainFrame:frame,isDestroyed:()=>false,once:()=>{}}
  const event={sender:contents,senderFrame:frame}
  sender.trustRenderer(contents,'file:///app/index.html')
  check('IPC rejects subframes unregistered windows and other documents', () => {
    sender.assertTrustedSender(event)
    assert.throws(()=>sender.assertTrustedSender({...event,senderFrame:{url:frame.url}}))
    assert.throws(()=>sender.assertTrustedSender({...event,sender:{...contents,id:10}}))
    frame.url='https://attacker.test';assert.throws(()=>sender.assertTrustedSender(event));frame.url='file:///app/index.html#/sales'
    assert.equal(sender.safeExternalUrl('file:///C:/Windows/system32/calc.exe'),null)
    assert.equal(sender.safeExternalUrl('javascript:alert(1)'),null)
    assert.equal(sender.safeExternalUrl('https://user:pass@example.com'),null)
    assert.equal(sender.safeExternalUrl('https://example.com/'),'https://example.com/')
  })
  registry.patchIpcMainForRegistry()
  electron.ipcMain.handle('network:getConfig',()=>({secret:key}))
  registry.registerDataHandlers(()=>{
    electron.ipcMain.handle('customers:list',()=>['ok'])
    electron.ipcMain.handle('import:run',()=>{throw new Error('must not run remotely')})
    electron.ipcMain.handle('data:reset',()=>{throw new Error('must not run remotely')})
  })
  check('registry only exposes explicit remote channels and guards all local IPC',()=>{
    assert.deepEqual([...registry.handlerRegistry.keys()],['customers:list'])
    assert.throws(()=>localHandlers.get('network:getConfig')({...event,senderFrame:{url:frame.url}}))
    assert.deepEqual(localHandlers.get('customers:list')(event),['ok'])
    maintenance=true;assert.throws(()=>localHandlers.get('customers:list')(event));assert.throws(()=>registry.handlerRegistry.get('customers:list')());maintenance=false
  })
  const staleHandler = registry.handlerRegistry.get('customers:list')
  check('teardown removes data handlers but keeps local network configuration',()=>{
    registry.clearAllTrackedHandlers();assert(localHandlers.has('network:getConfig'));assert(!localHandlers.has('customers:list'));assert(!localHandlers.has('import:run'));assert.equal(registry.handlerRegistry.size,0)
    for (const channel of ['import:run','data:reset','network:setConfig','network:revealPairingKey','system:restoreData','settings:set']) assert(!channels.REMOTE_CHANNELS.has(channel))
    assert.throws(()=>staleHandler())
  })
  let nativeResponse=0, nativePrompts=0, layerChanges=0
  electron.dialog={showMessageBox:async options=>{nativePrompts++;assert.equal(options.defaultId,0);assert.equal(options.cancelId,0);return {response:nativeResponse}}}
  overrides.set(path.join(root,'src/main/network/lifecycle.ts'),{applyNetworkModeChange:async()=>{layerChanges++},notifyNetworkChanged:()=>{},teardownDataLayer:async()=>{}})
  overrides.set(path.join(root,'src/main/network/transport.ts'),{remoteCall:async()=>({ok:true})})
  const networkIpc=load('src/main/ipc/network.ts')
  overrides.clear()
  electron.ipcMain.removeHandler('network:getConfig')
  networkIpc.registerNetworkConfigIpc()
  const publicCfg=localHandlers.get('network:getConfig')(event)
  assert(publicCfg.paired);assert(!Object.hasOwn(publicCfg,'pairingKey'))
  assert.deepEqual(await localHandlers.get('network:revealPairingKey')(event),{ok:false})
  const promptsBefore=nativePrompts
  assert.throws(()=>localHandlers.get('network:revealPairingKey')({...event,senderFrame:{url:frame.url}}));assert.equal(nativePrompts,promptsBefore)
  nativeResponse=1
  const revealed=await localHandlers.get('network:revealPairingKey')(event)
  assert.equal(revealed.pairingKey,cfg.loadNetworkConfig().pairingKey)
  passed++;console.log('PASS config never leaks pairing secret and reveal requires trusted IPC plus native consent')
  nativeResponse=0
  assert.deepEqual(await localHandlers.get('network:resetConfig')(event),{ok:false});assert.equal(layerChanges,0);assert.equal(cfg.loadNetworkConfig().mode,'server')
  nativeResponse=1
  assert.deepEqual(await localHandlers.get('network:resetConfig')(event),{ok:true});assert.equal(layerChanges,1);assert.equal(cfg.loadNetworkConfig().mode,null)
  const firstSetupPrompts=nativePrompts
  await localHandlers.get('network:setConfig')(event,{mode:'server',port:4321})
  assert.equal(nativePrompts,firstSetupPrompts);assert.equal(cfg.loadNetworkConfig().mode,'server')
  maintenance=true
  await assert.rejects(()=>localHandlers.get('network:resetConfig')(event));maintenance=false
  passed++;console.log('PASS configured mode changes require native consent while first setup stays one flow')
  const lifecycleEvents=[]
  let finishBind, finishMaintenance
  overrides.set(path.join(root,'src/main/db.ts'),{initDatabase:()=>lifecycleEvents.push('open'),closeDatabase:()=>lifecycleEvents.push('close')})
  overrides.set(path.join(root,'src/main/ipc.ts'),{registerIpc:()=>lifecycleEvents.push('register')})
  overrides.set(path.join(root,'src/main/lib/backup.ts'),{ensureDailyDatabaseBackup:async()=>{lifecycleEvents.push('backup')}})
  overrides.set(path.join(root,'src/main/scan/service.ts'),{stopScanService:async()=>{},resumeScanJobs:()=>{}})
  overrides.set(path.join(root,'src/main/network/server.ts'),{
    startNetworkServer:async()=>{lifecycleEvents.push('bind');await new Promise(resolve=>{finishBind=resolve})},
    stopNetworkServer:async()=>{lifecycleEvents.push('stop')}
  })
  maintenanceWait=async()=>{lifecycleEvents.push('wait');await new Promise(resolve=>{finishMaintenance=resolve})}
  const lifecycle=load('src/main/network/lifecycle.ts')
  const opening=lifecycle.initDataLayer(), closing=lifecycle.teardownDataLayer()
  await new Promise(setImmediate)
  assert.deepEqual(lifecycleEvents,['open','register','bind'])
  finishBind();await opening;await new Promise(setImmediate)
  assert.deepEqual(lifecycleEvents,['open','register','bind','backup','stop','wait'])
  finishMaintenance();await closing;assert.equal(lifecycleEvents.at(-1),'close')
  maintenanceWait=async()=>undefined
  overrides.clear()
  passed++;console.log('PASS lifecycle serializes pending listener bind and waits for maintenance before database close')
  const appEvents=new Map()
  let quitCalls=0, prevented=0, finishTeardown
  Object.assign(electron.app,{
    requestSingleInstanceLock:()=>true,
    on:(name,listener)=>{appEvents.set(name,listener)},
    whenReady:()=>new Promise(()=>{}),
    quit:()=>{quitCalls++},exit:()=>{throw new Error('unexpected forced exit')}
  })
  overrides.set(path.join(root,'src/main/ipc.ts'),{registerImportLocal:()=>{},registerSystemLocal:()=>{}})
  overrides.set(path.join(root,'src/main/network/lifecycle.ts'),{initDataLayer:async()=>{},teardownDataLayer:()=>new Promise(resolve=>{finishTeardown=resolve})})
  overrides.set(path.join(root,'src/main/startup.ts'),{openDataLayer:async()=>true})
  load('src/main/index.ts')
  const quitEvent={preventDefault:()=>{prevented++}}
  appEvents.get('before-quit')(quitEvent);appEvents.get('before-quit')(quitEvent)
  assert.equal(prevented,2);assert.equal(quitCalls,0)
  finishTeardown();await new Promise(setImmediate);assert.equal(quitCalls,1)
  passed++;console.log('PASS repeated quit requests cannot bypass asynchronous backup/data teardown')
  cache.delete(path.join(root,'src/main/index.ts'))
  appEvents.clear();quitCalls=0;let secondaryReady=0
  electron.app.requestSingleInstanceLock=()=>false
  electron.app.whenReady=()=>{secondaryReady++;return new Promise(()=>{})}
  load('src/main/index.ts')
  assert.equal(quitCalls,1);assert.equal(secondaryReady,0);assert.equal(appEvents.size,0)
  overrides.clear()
  passed++;console.log('PASS secondary launches cannot initialize database or overwrite network configuration')
  let calls=0
  const server=createRpcServer(key,new Map([['customers:list',(...args)=>{calls++;return {args,private:'sensitive customer'}}],['import:run',()=>{calls++;return 'bad'}]]))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const port=server.address().port, endpoint=`http://127.0.0.1:${port}/rpc`
  const send=async(body,headers={})=>fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...headers},body})
  const challenge='d'.repeat(32)
  const sessionReply=await fetch(`http://127.0.0.1:${port}/session?requestId=${challenge}`)
  const session=sec.openMessage(await sessionReply.text(),key,'session')
  assert.equal(session.requestId,challenge)
  const request=(channel='customers:list',args=[])=>({requestId:require('node:crypto').randomBytes(16).toString('hex'),sessionId:session.sessionId,timestamp:Date.now(),channel,args})
  try {
    let res=await send(JSON.stringify({channel:'customers:list',args:[]}));assert.equal(res.status,401);assert.equal(calls,0);passed++;console.log('PASS unauthenticated HTTP cannot access handlers')
    const req=request('customers:list',[42]), encoded=sec.sealMessage(req,key,'request')
    res=await send(encoded);assert.equal(res.status,200)
    const responseBody=await res.text();assert(!responseBody.includes('sensitive customer'));assert.deepEqual(sec.readRpcResponse(sec.openMessage(responseBody,key,'response'),req.requestId).result,{args:[42],private:'sensitive customer'});assert.equal(calls,1);passed++;console.log('PASS authenticated encrypted RPC round trip')
    res=await send(encoded);assert.equal(res.status,401);assert.equal(calls,1);passed++;console.log('PASS replayed mutation is rejected before dispatch')
    const oldSession={...request(),sessionId:'0'.repeat(32)};res=await send(sec.sealMessage(oldSession,key,'request'));assert.equal(res.status,401);assert.equal(calls,1);passed++;console.log('PASS captured requests from prior server sessions rejected')
    res=await send(sec.sealMessage(request(),other,'request'));assert.equal(res.status,401);assert.equal(calls,1);passed++;console.log('PASS incorrect pairing key fails closed')
    const tampered=JSON.parse(sec.sealMessage(request(),key,'request'));tampered.tag=Buffer.alloc(16).toString('base64');res=await send(JSON.stringify(tampered));assert.equal(res.status,401);assert.equal(calls,1);passed++;console.log('PASS tampered HTTP envelope rejected')
    for(const [channel,args] of [['import:run',[]],['network:getConfig',[]],['customers:list',{}],['customers:list',Array(33).fill(0)]]){
      const req=request(channel,args);res=await send(sec.sealMessage(req,key,'request'));const denied=sec.readRpcResponse(sec.openMessage(await res.text(),key,'response'),req.requestId);assert(denied.error);assert.equal(calls,1)
    }passed++;console.log('PASS local-only channels and malformed args cannot dispatch')
    res=await send(sec.sealMessage(request(),key,'request'),{Origin:'https://attacker.test'});assert.equal(res.status,403);assert.equal(calls,1);passed++;console.log('PASS browser origin requests blocked')
    res=await send('x'.repeat(sec.MAX_REQUEST_BYTES+1));assert.equal(res.status,413);assert.equal(calls,1);passed++;console.log('PASS oversized Content-Length rejected')
    const chunkedStatus=await new Promise((resolve,reject)=>{
      const req=http.request(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Transfer-Encoding':'chunked'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode))});req.on('error',reject);req.write(Buffer.alloc(sec.MAX_REQUEST_BYTES));req.end('x')
    });assert.equal(chunkedStatus,413);assert.equal(calls,1);passed++;console.log('PASS chunked body byte limit enforced')
    assert.deepEqual(await remoteCall('127.0.0.1',port,key),{ok:true});assert.equal(calls,1)
    assert.deepEqual(await remoteCall('127.0.0.1',port,key,'customers:list',[7]),{args:[7],private:'sensitive customer'});assert.equal(calls,2);passed++;console.log('PASS real client session probe and encrypted RPC work end to end')
    await assert.rejects(()=>remoteCall('127.0.0.1',port,other));assert.equal(calls,2);passed++;console.log('PASS client config pairing probe rejects incorrect server key')
  } finally { await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}) }
  console.log(JSON.stringify({suite:'network-security',passed}))
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{
  if(path.dirname(temp)===path.resolve(os.tmpdir()) && path.basename(temp).startsWith('sale-network-security-'))fs.rmSync(temp,{recursive:true,force:true})
})
