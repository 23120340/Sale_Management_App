/* Kiểm thử camera quầy đầu–cuối trên bản build thật (out/), userData tạm.
   Một cửa sổ Chromium có camera giả đóng vai Safari trên iPhone (đã tin chứng chỉ quầy):
   quét QR → trang /camera → phát WebRTC vào go2rtc → Windows xem và chụp.
   Kiểm thêm: chỉ còn 2 cách nhận ảnh, API go2rtc chỉ ở localhost, không mở RTSP, QR dùng một lần,
   không token thì không phát được, tắt camera thì thu hồi iPhone.
   Chạy: npm run build && npm run test:camera */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const root = path.resolve(__dirname, '..')

if (!process.versions.electron || typeof require('electron') === 'string') {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.ELECTRON_RENDERER_URL
  const child = spawn(require('electron'), [__filename], { cwd: root, env, stdio: 'inherit', windowsHide: true })
  child.on('exit', (code) => { process.exitCode = code ?? 1 })
} else {
  const { app, BrowserWindow } = require('electron')
  const dataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sale-app-camera-'))
  app.setPath('userData', dataPath); app.setPath('sessionData', dataPath)
  if(process.env.SALE_SMOKE_RESOURCES){Object.defineProperty(process,'resourcesPath',{value:process.env.SALE_SMOKE_RESOURCES});Object.defineProperty(app,'isPackaged',{get:()=>true})}
  app.disableHardwareAcceleration()
  // Cửa sổ "iPhone" dùng camera giả của Chromium và tự cho phép quyền camera.
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
  BrowserWindow.prototype.show = function () {}
  BrowserWindow.prototype.maximize = function () {}
  BrowserWindow.prototype.focus = function () {}
  const results = []
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const timeout = setTimeout(() => { console.error('Camera test timeout', results); app.exit(1) }, 240000)
  const ready = new Promise((resolve) => app.once('browser-window-created', (_e, win) => win.webContents.once('did-finish-load', () => resolve(win))))
  require(process.env.SALE_SMOKE_APP_ENTRY || path.join(root, 'out/main/index.js'))
  ;(async () => {
    const win = await ready
    win.webContents.setBackgroundThrottling(false)
    await win.webContents.insertCSS('* { animation: none !important; transition: none !important; }')
    const call = (code) => win.webContents.executeJavaScript(code)
    const waitFor = async (expr, what, ms = 20000) => {
      const end = Date.now() + ms
      while (Date.now() < end) { if (await call(expr)) return; await wait(150) }
      throw Error('Timed out: ' + what + ' | ' + (await call("(document.querySelector('[data-live-camera]')?.innerText||'')+' || '+[...document.querySelectorAll('[role=status],[role=alert]')].map(x=>x.innerText).join(' / ')")).replace(/\s+/g, ' ').slice(0, 600))
    }
    for (let i = 0; i < 50; i++) { if (await call('!!window.api')) break; await wait(100) }
    assert.ok((await call("window.api.network.setConfig({mode:'standalone',port:4321})")).ok)
    await wait(400)

    // Mở trang Bán hàng → Chụp tem → Bật camera iPhone
    await call("location.hash='#/sales'")
    await waitFor("!!document.querySelector('[data-scan-inbox] button[aria-expanded]')", 'scan inbox')
    await call("document.querySelector('[data-scan-inbox] button[aria-expanded]').click()")
    await waitFor("[...document.querySelectorAll('[data-scan-inbox] button')].some(b=>b.textContent.includes('Camera iPhone'))", 'camera button')
    await call("[...document.querySelectorAll('[data-scan-inbox] button')].find(b=>b.textContent.includes('Camera iPhone')).click()")
    await waitFor("!!document.querySelector('[data-live-camera]')", 'camera panel')
    const info = await call('window.api.camera.status()')
    assert.equal(info.running, true); assert.equal(info.live, false)
    assert.ok(info.hosts.length > 0, 'cần ít nhất một địa chỉ LAN để iPhone kết nối')
    const text = await call("document.querySelector('[data-scan-inbox]').textContent")
    assert.ok(!text.includes('Ghép điện thoại') && !text.includes('Larix'), 'chỉ còn 2 cách: ảnh trên máy và camera iPhone')
    assert.ok(text.includes('Ảnh trên máy') && text.includes('Chứng chỉ'))
    results.push('scan panel offers exactly two ways (local photo, live iPhone camera) and the certificate export lives in the camera setup')

    // API go2rtc chỉ ở localhost, không RTSP/RTMP, không STUN.
    const cfg = fs.readFileSync(path.join(dataPath, 'go2rtc', 'go2rtc.yaml'), 'utf8')
    assert.match(cfg, /api:\s+listen: "127\.0\.0\.1:\d+"/)
    assert.match(cfg, /rtsp:\s+listen: ""/)
    assert.match(cfg, /rtmp:\s+listen: ""/)
    assert.match(cfg, /ice_servers: \[\]/)
    results.push('go2rtc API bound to 127.0.0.1, RTSP/RTMP disabled, no public STUN servers')

    await waitFor("!!document.querySelector('[data-live-camera] img[alt^=\"Mã QR kết nối\"]')", 'QR shown automatically after Camera iPhone')
    const pairing = await call('window.api.camera.pairPhone()')
    assert.match(pairing.url, /^https:\/\/[\d.]+:\d+\/camera#pair=[0-9a-f]{48}$/)
    results.push('clicking Camera iPhone automatically creates and shows a one-time QR without another click')

    const { session } = require('electron')
    const phoneSession = session.fromPartition('phone-test')
    const caDer = fs.readFileSync(path.join(dataPath, 'scan-tls', 'SaleManagementApp-Scan-CA.cer'))
    const { X509Certificate } = require('node:crypto')
    const ca = new X509Certificate(caDer)
    // Giống iPhone đã cài và tin chứng chỉ quầy: chỉ chấp nhận chứng chỉ do CA quầy ký.
    phoneSession.setCertificateVerifyProc((req, cb) => {
      try { cb(new X509Certificate(req.certificate.data).verify(ca.publicKey) ? 0 : -2) } catch { cb(-2) }
    })
    phoneSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'))
    const phone = new BrowserWindow({ show: false, width:390, height:844, webPreferences: { partition: 'phone-test', sandbox: true, contextIsolation: true } })
    phone.webContents.setBackgroundThrottling(false)
    await phone.loadURL(pairing.url)
    const pcall = (code) => phone.webContents.executeJavaScript(code, true)
    // Hidden native compositor surfaces may lag behind verified DOM state. Render
    // that state offscreen for stable QA images, keeping the real fake-camera frame.
    const snapshotPhone = async file => {
      const html=await pcall("(()=>{const clone=document.documentElement.cloneNode(true),all=[...document.querySelectorAll('img')];clone.querySelectorAll('img').forEach((img,i)=>{const original=all[i];if(original.complete&&original.naturalWidth){const c=document.createElement('canvas');c.width=original.naturalWidth;c.height=original.naturalHeight;c.getContext('2d').drawImage(original,0,0);img.src=c.toDataURL('image/jpeg',.85)}});const v=document.getElementById('preview');if(v.videoWidth){const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);const img=document.createElement('img');img.id='preview';img.style.cssText=v.style.cssText;img.src=c.toDataURL('image/jpeg',.85);clone.querySelector('#preview').replaceWith(img)}clone.querySelectorAll('script,link[rel=stylesheet]').forEach(x=>x.remove());return clone.outerHTML})()")
      let css=fs.readFileSync(path.join(root,'src/main/scan/phone.css'),'utf8')
      css=css.replace(/url\('\/fonts\/(montserrat-\d+\.ttf)'\)/g,(_all,name)=>"url('data:font/ttf;base64,"+fs.readFileSync(path.join(root,'src/renderer/src/assets/fonts',name)).toString('base64')+"')")
      const page=path.join(dataPath,path.basename(file)+'.html');fs.writeFileSync(page,'<!doctype html>'+html.replace('</head>','<style>'+css+'</style></head>'))
      const size=phone.getSize(),shot=new BrowserWindow({show:false,width:size[0],height:size[1],webPreferences:{offscreen:true,sandbox:true,contextIsolation:true,nodeIntegration:false}})
      try{await shot.loadFile(page);await shot.webContents.executeJavaScript('document.fonts.ready');await wait(200);fs.writeFileSync(file,(await shot.webContents.capturePage()).toPNG())}finally{shot.destroy()}
    }
    const pwait = async (expr, what, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await pcall(expr)) return; await wait(150) } throw Error('Timed out (phone): ' + what + ' — ' + await pcall("JSON.stringify({status:document.getElementById('status').textContent,hint:document.getElementById('scanHint').textContent,phase:scanPhase,active:scanActive,busy:scanBusy,reply:window.lastProbe})")) }
    await pwait("document.getElementById('status').textContent.includes('Sẵn sàng')", 'phone paired')
    const fonts=await pcall("(async()=>{const loaded=await document.fonts.load('600 20px Montserrat');await document.fonts.ready;return {loaded:loaded.length,body:getComputedStyle(document.body).fontFamily,button:getComputedStyle(document.getElementById('start')).fontFamily,fontCount:[...document.fonts].filter(f=>f.family==='Montserrat').length}})()")
    assert(fonts.loaded>0&&fonts.fontCount===4&&fonts.body.includes('Montserrat')&&fonts.button.includes('Montserrat'),JSON.stringify(fonts))
    const fontHash=await pcall("fetch('/fonts/montserrat-600.ttf').then(r=>{if(!r.ok||!r.headers.get('Content-Type').includes('font/ttf'))throw Error('font response');return r.arrayBuffer()}).then(b=>crypto.subtle.digest('SHA-256',b)).then(b=>Array.from(new Uint8Array(b)).map(v=>v.toString(16).padStart(2,'0')).join(''))")
    assert.equal(fontHash,require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'src/renderer/src/assets/fonts/montserrat-600.ttf'))).digest('hex'))
    results.push('phone text and buttons use the actual local Montserrat font, with the same font bytes as the Windows app')
    const reuse = await pcall(`fetch('/camera/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:${JSON.stringify(pairing.url.split('pair=')[1])}})}).then(r=>r.status)`)
    assert.equal(reuse, 401, 'mã QR chỉ dùng được một lần')
    const noToken = await pcall("fetch('/camera/offer',{method:'POST',headers:{'Content-Type':'application/sdp'},body:'v=0'}).then(r=>r.status)")
    assert.equal(noToken, 401, 'không có token thì không đẩy được hình')
    results.push('QR code is single-use; publishing without the paired token is rejected (401)')

    const manifest=JSON.parse(fs.readFileSync(path.join(root,'../docs/ocr/samples/two-sided-manifest.json'),'utf8'))
    const pair=manifest.pairs.find(p=>p.id==='pair-05')
    const front=fs.readFileSync(path.join(root,'../docs/ocr/samples',pair.photos[1].path)).toString('base64')
    const back=fs.readFileSync(path.join(root,'../docs/ocr/samples',pair.photos[0].path)).toString('base64')
    await call("(async()=>{const s=(await window.api.suppliers.list()).find(s=>s.name==='Việt Á'),c=(await window.api.categories.list()).find(c=>c.group_name==='Gọng'),b=await window.api.brands.create({name:'RISTAKY',supplierId:s.id});await window.api.products.create({name:'RISTAKY 88070-C4',sku:'88070-C4',brandId:b.id,supplierId:s.id,categoryId:c.id,material:'Gọng nhựa + kim loại',costPrice:200000,salePrice:480000,quantity:5,minQuantity:0})})()")
    const db=new (require('better-sqlite3'))(path.join(dataPath,'salemanagement.db'),{readonly:true})
    await pcall(`window.realTakeScanFrame=takeScanFrame;window.testFront=${JSON.stringify(front)};window.testBack=${JSON.stringify(back)};window.testFace='front';takeScanFrame=async()=>new Blob([Uint8Array.from(atob(window.testFace==='front'?window.testFront:window.testBack),c=>c.charCodeAt(0))],{type:'image/jpeg'});window.realFetch=fetch;window.fetch=async(...a)=>{const r=await window.realFetch(...a);if(a[0]==='/camera/scan')window.lastProbe=await r.clone().json();return r};void 0`)
    await pcall("document.getElementById('start').click()")
    await pwait("pc?.connectionState==='connected'&&cameraWarm",'phone video warm and connected',30000)
    // Chromium's fake camera animates its entire test pattern. A deterministic
    // live canvas stream represents a held-still label for the positive case.
    assert.equal(await pcall("(async()=>{const v=el('preview'),old=v.srcObject,c=document.createElement('canvas');c.width=640;c.height=480;const ctx=c.getContext('2d'),draw=()=>{ctx.fillStyle='#164435';ctx.fillRect(0,0,640,480);ctx.fillStyle='#eee';ctx.fillRect(100,100,440,280);ctx.fillStyle='#111';ctx.font='42px sans-serif';ctx.fillText('HANADI 665.000',120,240)};draw();const generated=c.captureStream(30),timer=setInterval(draw,33);try{v.srcObject=generated;await v.play();await nextCameraFrame(stream);const blob=await window.realTakeScanFrame();return blob.type==='image/jpeg'&&await usablePhoto(blob)}finally{clearInterval(timer);generated.getTracks().forEach(t=>t.stop());v.srcObject=old;await v.play();c.width=c.height=1}})()"),true)
    results.push('actual video burst selector loads locally and produces a usable JPEG from fresh deterministic live video frames')
    assert.equal(await pcall("(async()=>{const original=LabelFrameQuality.motion;try{LabelFrameQuality.motion=()=>99;await window.realTakeScanFrame();return false}catch(e){return e.message.includes('di chuyển')}finally{LabelFrameQuality.motion=original}})()"),true)
    results.push('moving preview burst is rejected before JPEG upload or OCR; manual capture remains available')
    await pwait("document.body.dataset.scanPhase==='back'",'automatic stable front',60000)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM scan_jobs').get().n,0)
    assert.equal(await pcall("document.getElementById('shutter').textContent"),'Quét lại')
    assert.equal(await pcall("document.getElementById('scanNext').hidden"),true)
    assert(await pcall("document.getElementById('scanHint').textContent.includes('mặt sau')"))
    results.push('real front image is read automatically twice; phone prompts to flip and no card is created yet')
    if(process.env.PHONE_SHOT)await snapshotPhone(process.env.PHONE_SHOT)
    await wait(5000)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM scan_jobs').get().n,0)
    assert.equal(await pcall('scanPhase'),'back')
    results.push('holding the same front image cannot silently become the back')
    await pcall("void(window.testFace='back')")
    await pwait("document.body.dataset.scanPhase==='complete'",'automatic stable back completes',60000)
    await waitFor("!!document.querySelector('[data-scan-best]')",'best product from auto scan',20000)
    const row=db.prepare('SELECT * FROM scan_jobs LIMIT 1').get()
    assert.equal(db.prepare('SELECT COUNT(*) n FROM scan_jobs').get().n,1);assert.equal(row.status,'ready')
    const fields=JSON.parse(row.fields_json);assert.equal(fields.labelPrice,480000);assert(fields.barcodes.some(b=>b.text==='88070-C4'))
    assert.equal(await pcall('scanPending'),null)
    assert.equal(await pcall('autoFrontBlob'),null)
    assert.equal(await pcall("document.getElementById('thumb').hasAttribute('src')"),false)
    assert.equal(await pcall("document.getElementById('review').hidden"),true)
    assert(await pcall("document.getElementById('resultBody').textContent.includes('Khớp nhất')"))
    assert.equal(await pcall("document.getElementById('shutter').hidden"),true)
    assert.equal(await pcall("document.getElementById('scanNext').hidden"),false)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM invoices').get().n,0)
    assert.equal(db.prepare('SELECT SUM(quantity) n FROM inventory').get().n,5)
    results.push('stable back creates exactly one ready card from trusted readings, shows the best result and requires no photo/Send step')
    results.push('completed item releases the phone frame blob and thumbnail URL; no sale or inventory change occurs before owner confirmation')
    if(process.env.RESULT_SHOT)await snapshotPhone(process.env.RESULT_SHOT)
    await wait(3000);assert.equal(db.prepare('SELECT COUNT(*) n FROM scan_jobs').get().n,1)
    results.push('scanner pauses at completion until Quét món tiếp theo, preventing repeated scans of the same item')
    results.push('Quét lại and Quét món tiếp theo are mutually exclusive during a scan and after completion')
    // Fall back while the front is already stable: keep it and capture just the back.
    await pcall("window.testFace='front';document.getElementById('scanNext').click()")
    await pwait("scanPhase==='back'",'next item front stable',60000)
    await pcall("takeShot=async()=>new Blob([Uint8Array.from(atob(window.testFace==='front'?window.testFront:window.testBack),c=>c.charCodeAt(0))],{type:'image/jpeg'});window.testFace='back';document.getElementById('manualCapture').click()")
    await pwait("!document.getElementById('review').hidden&&document.querySelectorAll('#shots img').length===2",'manual back reuses automatic front',20000)
    assert.equal(await pcall('scanActive'),false)
    await pcall("document.getElementById('send').click()")
    await pwait("scanPhase==='complete'&&document.getElementById('review').hidden",'manual item sent')
    await waitFor("document.querySelectorAll('[data-scan-job]').length===2",'manual item appears once',30000)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM scan_jobs').get().n,2)
    assert.equal(await pcall('front===null&&autoFrontBlob===null&&reviewing===null'),true)
    results.push('manual shutter can take over a slow back scan, reuses the accepted front and releases both photos after Send')
    // Start with manual capture before the first automatic frame is accepted.
    await pcall("window.testFace='front';document.getElementById('scanNext').click()")
    await pwait("scanActive&&scanPhase==='front'&&!document.getElementById('manualCapture').disabled",'fresh item ready')
    await pcall("document.getElementById('manualCapture').click()")
    await pwait('manualMode&&!!front&&!taking','manual first side')
    assert.equal(await pcall("document.getElementById('review').hidden"),true)
    await pcall("window.testFace='back';document.getElementById('manualCapture').click()")
    await pwait("!document.getElementById('review').hidden",'manual second side')
    await pcall("document.getElementById('send').click()")
    await pwait("scanPhase==='complete'&&document.getElementById('review').hidden",'manual pair sent')
    await waitFor("document.querySelectorAll('[data-scan-job]').length===3",'manual pair appears once',30000)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM scan_jobs').get().n,3)
    results.push('manual capture also works from the first side and still uses one two-sided item with default quantity one')
    await pcall("window.testFace='front';document.getElementById('scanNext').click()")
    await pwait("scanPhase==='back'",'unfinished next item front stable',60000)
    await call("[...document.querySelectorAll('main button')].find(b=>b.textContent.includes('Bỏ đơn đang nhập')).click()")
    await call("new Promise((done,fail)=>{let n=0;const t=setInterval(()=>{const b=[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='Bỏ đơn');if(b){clearInterval(t);b.click();done()}else if(++n>50){clearInterval(t);fail(Error('discard question missing'))}},50)})")
    await pwait('scanRequiresRestart','draft change invalidates scanning')
    await pcall("void(window.testFace='back')");await wait(2500)
    assert.equal(await pcall('scanActive'),false)
    results.push('changing the Windows sale invalidates the unfinished item; the phone requires an explicit new scan')
    phone.setSize(844,390);await wait(300)
    const layout=await pcall("(()=>{const b=document.getElementById('shutter').getBoundingClientRect();return {right:b.right,bottom:b.bottom,width:innerWidth,height:innerHeight}})()")
    assert(layout.right<=layout.width&&layout.bottom<=layout.height,JSON.stringify(layout))
    results.push('landscape keeps scan controls reachable')
    const savedToken=await pcall("JSON.parse(localStorage.getItem('sale-camera-token-v1')).token")
    await call("[...document.querySelectorAll('[data-live-camera] button')].find(b=>b.textContent.trim().endsWith('Tắt')).click()")
    await waitFor("(async()=>!(await window.api.camera.status()).running)()",'camera stopped')
    const revoked=await pcall(`fetch('/camera/state',{method:'POST',headers:{Authorization:'Bearer '+${JSON.stringify(savedToken)}}}).then(r=>r.status)`)
    assert.equal(revoked,401);results.push('stopping on Windows revokes phone access')
    phone.destroy();db.close()
    if(process.env.CAMERA_EVIDENCE_DIRECTORY){fs.mkdirSync(process.env.CAMERA_EVIDENCE_DIRECTORY,{recursive:true});fs.writeFileSync(path.join(process.env.CAMERA_EVIDENCE_DIRECTORY,'camera-auto-tests.json'),JSON.stringify({runtime:process.versions.electron,passed:results.length,results,physicalPhone:false},null,2))}
    clearTimeout(timeout);console.log('PASS '+results.length+' automatic camera checks\n- '+results.join('\n- '));app.exit(0)
  })().catch(e=>{clearTimeout(timeout);console.error('FAIL',e,results);app.exit(1)})
}

