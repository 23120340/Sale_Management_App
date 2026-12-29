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
  const timeout = setTimeout(() => { console.error('Camera test timeout', results); app.exit(1) }, 180000)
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

    await waitFor("[...document.querySelectorAll('[data-live-camera] button')].some(b=>b.textContent.includes('Mã QR'))", 'QR pairing button')
    await call("[...document.querySelectorAll('[data-live-camera] button')].find(b=>b.textContent.includes('Mã QR')).click()")
    await waitFor("!!document.querySelector('[data-live-camera] img[alt^=\"Mã QR kết nối\"]')", 'QR shown')
    const pairing = await call('window.api.camera.pairPhone()')
    assert.match(pairing.url, /^https:\/\/[\d.]+:\d+\/camera#pair=[0-9a-f]{48}$/)
    results.push('Windows shows a one-time QR that opens the HTTPS /camera page')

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
    const pwait = async (expr, what, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await pcall(expr)) return; await wait(150) } throw Error('Timed out (phone): ' + what + ' — ' + await pcall("document.getElementById('status').textContent")) }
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

    if (process.env.CAMERA_DEBUG) console.log('DEBUG gum:', await pcall("navigator.mediaDevices.getUserMedia({video:{width:{ideal:1920},height:{ideal:1080}},audio:false}).then(s=>{const t=s.getVideoTracks()[0];const r=JSON.stringify(t.getSettings());s.getTracks().forEach(x=>x.stop());return 'ok '+r}).catch(e=>'ERR '+e.name+': '+e.message)"), 'secure:', await pcall('window.isSecureContext'))
    await pcall("document.getElementById('start').click()")
    if (process.env.CAMERA_DEBUG) { await wait(8000); console.log('DEBUG phone:', await pcall("(async()=>{const st=[];(await pc.getStats()).forEach(r=>{if(['candidate-pair','outbound-rtp','transport'].includes(r.type))st.push(r.type+':'+(r.state||'')+':'+(r.codecId||'')+':'+(r.bytesSent||0))});return JSON.stringify({conn:pc.connectionState,ice:pc.iceConnectionState,h264:!!RTCRtpSender.getCapabilities('video').codecs.find(c=>/h264/i.test(c.mimeType)),local:pc.localDescription.sdp.split(String.fromCharCode(10)).filter(l=>/^a=(candidate|rtpmap)/.test(l)).slice(0,12),remote:pc.remoteDescription.sdp.split(String.fromCharCode(10)).filter(l=>/^a=(candidate|rtpmap)/.test(l)),st})})()")) }
    await pwait("typeof pc!=='undefined'&&pc?.connectionState==='connected'&&!document.getElementById('shutter').disabled", 'phone streaming', 30000)
    const phoneUi = await pcall("({wide:(()=>{const v=document.getElementById('preview');return v.videoWidth/v.videoHeight})(),controls:!document.getElementById('controls').hidden,side:document.getElementById('side').textContent,start:document.getElementById('start').hidden})")
    assert.ok(phoneUi.controls && phoneUi.start, 'màn hình iPhone hiện nút chụp, ẩn nút Bắt đầu')
    assert.ok(Math.abs(phoneUi.wide - 3 / 4) < 0.02, 'portrait frame follows phone orientation, got ' + phoneUi.wide)
    assert.equal(phoneUi.side, 'Mặt trước')
    results.push('phone page goes full screen with a shutter, front/back label and a 4:3 wide frame')
    const layout=await pcall("(()=>{const f=document.getElementById('frame').getBoundingClientRect(),b=document.getElementById('shutter').getBoundingClientRect();return {width:innerWidth,height:innerHeight,frameWidth:f.width,frameHeight:f.height,shutterBottom:b.bottom,shutterWidth:b.width,overflow:document.documentElement.scrollWidth>innerWidth}})()")
    assert(layout.frameHeight>400&&layout.frameWidth>280,JSON.stringify(layout));assert(layout.shutterBottom<=layout.height&&layout.shutterWidth>=80&&!layout.overflow,JSON.stringify(layout))
    results.push('390×844 phone layout gives the live image over 400 pixels of height and a reachable large shutter without horizontal overflow')
    if (process.env.PHONE_SHOT) { phone.setSize(390, 844); await wait(300); await snapshotPhone(process.env.PHONE_SHOT) }
    await waitFor("(async()=>{const v=document.querySelector('[data-live-camera] video');return !!v&&v.videoWidth>0&&v.readyState>=2})()", 'phone preview on Windows', 30000)
    const size = await call("(()=>{const v=document.querySelector('[data-live-camera] video');return v.videoWidth+'x'+v.videoHeight})()")
    results.push(`Safari-style page streams the phone camera via WebRTC into go2rtc; Windows preview shows it (${size})`)
    if (process.env.CAMERA_SHOT) { win.setSize(1440, 1400); await wait(800); await call("document.querySelector('[data-scan-inbox]').scrollIntoView({block:'start'})"); await wait(300); fs.writeFileSync(process.env.CAMERA_SHOT, (await win.webContents.capturePage()).toPNG()) }

    const pcText = await call("[...document.querySelectorAll('[data-live-camera] button')].map(b=>b.textContent).join('|')")
    assert.ok(!/Chụp mặt|Chụp tem|Chụp lại/.test(pcText), 'máy tính không còn nút chụp: ' + pcText)
    results.push('computer camera panel has no capture buttons; capture happens only on the phone')

    // A native still can be black while the video preview is already healthy.
    const nativeFallback=await pcall("(async()=>{window.savedImageCapture=window.ImageCapture;window.nativeBlackCalls=0;window.ImageCapture=class{async takePhoto(){window.nativeBlackCalls++;const c=document.createElement('canvas');c.width=1920;c.height=1440;c.getContext('2d').fillRect(0,0,c.width,c.height);return new Promise(r=>c.toBlob(r,'image/jpeg'))}};nativePhotoHealthy=true;const b=await takeShot();const first={valid:await usablePhoto(b),nativeHealthy:nativePhotoHealthy,calls:window.nativeBlackCalls};await takeShot();first.callsAfterSecond=window.nativeBlackCalls;window.ImageCapture=window.savedImageCapture;return first})()")
    assert(nativeFallback.valid&&!nativeFallback.nativeHealthy&&nativeFallback.calls===1&&nativeFallback.callsAfterSecond===1,JSON.stringify(nativeFallback))
    results.push('black native first still is discarded; a fresh visible video frame is saved and later shots bypass the broken native path')
    // Persistent black pixels must not advance the side or keep a bad first photo.
    // Nút giữa quét lại từ đầu; chụp tay là nút riêng, bấm lần đầu sẽ dừng quét tự động rồi chụp luôn.
    const idle = "!taking&&!manualSwitching&&!scanStarting"
    const shoot = () => pcall("document.getElementById('manualCapture').click()")
    const nextItem = async () => { await pwait("!document.getElementById('scanNext').hidden", 'next item offered'); await pcall("document.getElementById('scanNext').click()"); await pwait(idle + "&&scanActive", 'next item started') }
    await pcall("void(window.realBlackPixels=blackPixels,blackPixels=()=>true)")
    await shoot()
    await pwait(idle, 'black frame rejected')
    assert.equal(await pcall("front===null&&reviewing===null&&document.getElementById('side').textContent==='Mặt trước'"),true)
    assert.equal(await pcall("document.getElementById('toast').textContent.includes('đen')"),true)
    await pcall("void(blackPixels=window.realBlackPixels)")
    results.push('persistent black video frames leave the front/back step unchanged and explain why no photo was kept')
    const warmed=await pcall("(async()=>{cameraWarm=false;updateShutter();const locked=document.getElementById('shutter').disabled;await warmCamera(stream);updateShutter();return locked&&cameraWarm&&!document.getElementById('shutter').disabled})()")
    assert(warmed)
    results.push('shutter stays disabled until fresh visible camera frames have warmed up')
    const optionalCopy=await pcall("(()=>{showResult({status:'ready',company:'Hanadi',price:'665.000 đ'});const text=document.getElementById('resultBody').textContent;document.getElementById('resultClose').click();return text})()")
    assert.equal((optionalCopy.match(/Chưa có thông tin/g)||[]).length,3)
    assert(!optionalCopy.includes('Không đọc được'))
    results.push('missing optional brand/material/code is shown neutrally while company and price remain readable')

    // Chụp ngay trên iPhone: mặt trước giữ lại → mặt sau → màn hình xem lại 2 ảnh → Gửi.
    const beforePhone = await call("document.querySelectorAll('[data-scan-inbox] article').length")
    await shoot()
    await pwait("document.getElementById('side').textContent==='Mặt sau'&&!document.getElementById('thumb').hidden", 'phone kept front')
    await wait(800)
    await shoot()
    await pwait("!document.getElementById('review').hidden&&document.querySelectorAll('#shots img').length===2", 'phone review shows both photos')
    const captions = await pcall("[...document.querySelectorAll('#shots figcaption')].map(x=>x.textContent).join('|')")
    assert.equal(captions, 'Mặt trước|Mặt sau')
    await wait(1200)
    assert.equal(await call("document.querySelectorAll('[data-scan-inbox] article').length"), beforePhone, 'chưa gửi khi đang xem lại')
    results.push('phone shows both captured photos (front, back) for review before anything is sent')
    await pcall("document.querySelector('#shots img').click()")
    assert.equal(await pcall("document.getElementById('photoViewer').hidden"),false)
    await pcall("document.getElementById('viewerImage').click()")
    assert.equal(await pcall("document.getElementById('viewerImage').classList.contains('zoomed')"),true)
    await pcall("document.getElementById('viewerClose').click()")
    results.push('either reviewed photo opens large and supports magnification to inspect printed text')
    if (process.env.REVIEW_SHOT) { phone.setSize(390, 844); await wait(300); await snapshotPhone(process.env.REVIEW_SHOT) }
    // Drop only the first successful response after the real server has saved the job.
    await pcall("window.realFetch=window.fetch;window.dropAck=true;window.fetch=async(...args)=>{const r=await window.realFetch(...args);if(args[0]==='/camera/photos'&&r.ok&&window.dropAck){window.dropAck=false;throw TypeError('simulated lost acknowledgement')}return r};window.sentRequest={...reviewRequest,body:frame(reviewing)};document.getElementById('send').click()")
    await pwait("document.getElementById('send').textContent==='Gửi lại'&&!document.getElementById('send').disabled", 'retry after lost acknowledgement')
    assert.equal(await pcall("document.getElementById('review').hidden"),false)
    await waitFor(`document.querySelectorAll('[data-scan-inbox] article').length===${beforePhone + 1}`, 'saved despite lost response')
    await pcall("document.getElementById('send').click()")
    await pwait("document.getElementById('toast').textContent.includes('đã nhận')&&document.getElementById('review').hidden", 'phone sent photos')
    await waitFor(`document.querySelectorAll('[data-scan-inbox] article').length===${beforePhone + 1}`, 'phone photos reach the open sale', 20000)
    await waitFor("document.querySelector('[data-scan-inbox] article [data-scan-evidence]')?.querySelectorAll('img').length===2", 'computer card shows both photos', 20000)
    await waitFor("(t=>['Công ty quét được','Hiệu quét được','Chất liệu quét được','Giá quét được','Mã quét được'].every(x=>t.includes(x)))(document.querySelector('[data-scan-inbox] article [data-scan-fields]')?.innerText||'')", 'computer card shows 3 scanned fields', 20000)
    await pwait("(t=>(['Công ty:','Hiệu:','Chất liệu:','Giá:','Mã:'].every(x=>t.includes(x)))||t.includes('Ảnh chưa rõ'))(document.getElementById('result').innerText)", 'phone shows scan result', 90000)
    if (process.env.RESULT_SHOT) { await pcall("document.getElementById('toast').classList.remove('show')"); await snapshotPhone(process.env.RESULT_SHOT) }
    assert.equal(await pcall("document.getElementById('side').textContent"), 'Đã quét xong')
    results.push('after Send: computer card shows front/back photos + company/brand/material/price/code, and the phone shows the same result')
    assert.equal(await call("document.querySelectorAll('[data-scan-inbox] article').length"),beforePhone+1)
    results.push('lost acknowledgement retains both review photos; retry acknowledges the original job without creating a duplicate')

    // A second item must again require two deliberate captures; a rapid double click is only the first side.
    await nextItem()
    await pcall("document.getElementById('manualCapture').click();document.getElementById('manualCapture').click()")
    await pwait("document.getElementById('side').textContent==='Mặt sau'&&" + idle, 'second item first side')
    assert.equal(await pcall("document.getElementById('review').hidden"),true)
    await shoot()
    await pwait("!document.getElementById('review').hidden&&document.querySelectorAll('#shots img').length===2", 'second item second side')
    assert.equal(await call("document.querySelectorAll('[data-scan-inbox] article').length"),beforePhone+1)
    await pcall("document.getElementById('send').click()")
    await pwait("document.getElementById('review').hidden", 'second item sent')
    await waitFor(`document.querySelectorAll('[data-scan-inbox] article').length===${beforePhone+2}`, 'second item received')
    results.push('successive items each require front and back; rapid double taps cannot reuse the first frame as a second side')

    // Browser without hardware zoom: the displayed crop and actual photo have matching dimensions.
    const crop=await pcall("(async()=>{const previous=caps;caps={};setupZoom(stream.getVideoTracks()[0]);await applyZoom(2);const b=await takeShot(),im=await createImageBitmap(b),v=document.getElementById('preview'),value={width:im.width,height:im.height,expectedWidth:Math.round(v.videoWidth/2),expectedHeight:Math.round(v.videoHeight/2)};im.close();caps=previous;setupZoom(stream.getVideoTracks()[0]);return value})()")
    assert.equal(crop.width,crop.expectedWidth);assert.equal(crop.height,crop.expectedHeight)
    results.push('when native camera zoom is unavailable, 2× digital preview zoom is also applied to the captured JPEG')

    // Unsent photos must not follow a different Windows sale implicitly.
    await nextItem()
    await shoot()
    await pwait("document.getElementById('side').textContent==='Mặt sau'&&" + idle, 'old draft front')
    await shoot()
    await pwait("!document.getElementById('review').hidden", 'old draft review')
    await call("[...document.querySelectorAll('main button')].find(b=>b.textContent.includes('Bỏ đơn đang nhập')).click()")
    await call("new Promise((done,fail)=>{let n=0;const t=setInterval(()=>{const b=[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent==='Bỏ đơn');if(b){clearInterval(t);b.click();done()}else if(++n>50){clearInterval(t);fail(Error('discard question missing'))}},50)})")
    await pwait("document.getElementById('review').hidden&&document.getElementById('scanHint').textContent.includes('Đơn đã đổi')", 'changed draft on phone')
    assert.equal(await call("document.querySelectorAll('[data-scan-inbox] article').length"),0)
    assert.equal(await pcall("document.querySelectorAll('#shots img').length"),0)
    results.push('changing the Windows sale drops the old unsent photos and says so on the phone; nothing is attached to the new sale')
    await pwait("!document.getElementById('shutter').disabled", 'fresh capture ready')
    phone.setSize(844,390);await wait(500)
    const landscape=await pcall("(()=>{const b=document.getElementById('shutter').getBoundingClientRect();return {right:b.right,bottom:b.bottom,width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth>innerWidth}})()")
    assert(landscape.right<=landscape.width&&landscape.bottom<=landscape.height&&!landscape.overflow,JSON.stringify(landscape))
    if(process.env.LANDSCAPE_SHOT){await pcall("document.getElementById('toast').classList.remove('show')");await snapshotPhone(process.env.LANDSCAPE_SHOT)}
    phone.setSize(390,844);await wait(500)
    results.push('rotating to landscape preserves reachable capture controls without overflow')

    const savedToken = await pcall("JSON.parse(localStorage.getItem('sale-camera-token-v1')).token")
    await call("[...document.querySelectorAll('[data-live-camera] button')].find(b=>b.textContent.trim().endsWith('Tắt')).click()")
    await waitFor("(async()=>!(await window.api.camera.status()).running)()", 'camera stops after phone')
    const revoked = await pcall(`fetch('/camera/offer',{method:'POST',headers:{Authorization:'Bearer '+${JSON.stringify(savedToken)},'Content-Type':'application/sdp'},body:'v=0'}).then(r=>r.status)`)
    assert.equal(revoked, 401, 'tắt camera phải thu hồi iPhone đã ghép')
    results.push('turning the camera off revokes the paired iPhone token')
    phone.destroy()

    if(process.env.CAMERA_EVIDENCE_DIRECTORY){fs.mkdirSync(process.env.CAMERA_EVIDENCE_DIRECTORY,{recursive:true});fs.writeFileSync(path.join(process.env.CAMERA_EVIDENCE_DIRECTORY,'camera-tests.json'),JSON.stringify({runtime:process.versions.electron,dataPath,passed:results.length,results,physicalPhone:false},null,2))}

    clearTimeout(timeout)
    console.log(`PASS ${results.length} camera checks\n- ` + results.join('\n- '))
    app.exit(0)
  })().catch((e) => { clearTimeout(timeout); console.error('FAIL', e, results); app.exit(1) })
}
