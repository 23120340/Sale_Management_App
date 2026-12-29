/* iPhone làm camera quầy qua Safari (HTTPS + chứng chỉ quầy). Không CDN, không Internet.
   - Phát hình WebRTC vào go2rtc để máy tính xem trực tiếp.
   - Chụp ngay trên iPhone: zoom (nút + chụm 2 ngón), đèn, khung 4:3 rộng như app Camera.
     Ảnh gửi lên máy chủ quầy → trang Bán hàng đưa vào đơn đang mở.
   Token ghép lưu trên máy này 16 giờ để tải lại trang không phải quét lại. */
'use strict';
const el = (id) => document.getElementById(id);
const KEY = 'sale-camera-token-v1';
let token = '', stream = null, pc = null, retryTimer = 0, wakeLock = null;
let twoSides = true, front = null, sending = false, taking = false;
let contextId = '', ready = false, reviewRequest = null, frontRequest = null, syncBusy = false;
let serverTwoSides = true;
let caps = {}, zoom = 1, torch = false;
let cameraWarm = false, nativePhotoHealthy = true;

function status(text, kind) { const s = el('status'); s.textContent = text; s.className = kind || ''; }
function toast(text, bad) {
  const t = el('toast'); t.textContent = text; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.className = bad ? 'bad' : ''; }, bad ? 3500 : 1400);
}

async function api(path, init) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), ['/camera/photos','/camera/scan'].includes(path) ? 65000 : 12000);
  let r;
  try { r = await fetch(path, { ...init, signal: controller.signal, headers: { Authorization: 'Bearer ' + token, ...(init && init.headers) } }); }
  finally { clearTimeout(timer); }
  if (r.status === 401) { try { localStorage.removeItem(KEY); } catch { /* bỏ qua */ } }
  return r;
}

async function pair() {
  const code = new URLSearchParams(location.hash.slice(1)).get('pair');
  history.replaceState(null, '', '/camera');
  if (code) {
    const r = await fetch('/camera/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    const p = await r.json();
    if (!r.ok) throw Error(p.error || 'Không ghép được');
    token = p.token;
    try { localStorage.setItem(KEY, JSON.stringify({ token, at: Date.now() })); } catch { /* vẫn dùng được lần này */ }
  } else {
    try { const saved = JSON.parse(localStorage.getItem(KEY) || 'null'); if (saved && Date.now() - saved.at < 16 * 3600000) token = saved.token; } catch { /* bỏ qua */ }
  }
  if (!token) throw Error('Quét lại mã QR trên máy tính');
}

/* ---------- Camera ---------- */
async function openCamera() {
  cameraWarm = false; nativePhotoHealthy = true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Error('Mở bằng Safari, cài chứng chỉ quầy');
  const id = el('device').value;
  // 4:3 = toàn bộ cảm biến, rộng như app Camera (16:9 bị cắt bớt).
  const portrait = innerHeight >= innerWidth;
  const video = { width: { ideal: portrait ? 1440 : 1920 }, height: { ideal: portrait ? 1920 : 1440 }, aspectRatio: { ideal: portrait ? 3 / 4 : 4 / 3 }, frameRate: { ideal: 30, max: 30 } };
  if (id) video.deviceId = { exact: id }; else video.facingMode = { ideal: 'environment' };
  if (stream) stream.getTracks().forEach((t) => t.stop());
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  } catch (e) {
    if (!e || e.name !== 'OverconstrainedError') throw e;
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  }
  el('preview').srcObject = stream;
  await el('preview').play();
  status('Đợi camera ổn định…');
  await warmCamera(stream);
  const track = stream.getVideoTracks()[0];
  caps = (track.getCapabilities && track.getCapabilities()) || {};
  setupZoom(track);
  el('torch').hidden = !caps.torch;
  if (torch) await setTorch(true);
  // Chỉ hiện ô chọn camera khi máy không tự đổi ống kính bằng zoom.
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  const current = track.getSettings().deviceId;
  const select = el('device');
  select.replaceChildren(...devices.map((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || 'Camera ' + (i + 1); o.selected = d.deviceId === current; return o; }));
  select.hidden = devices.length < 2 || !!(caps.zoom && caps.zoom.min < 1);
  fitPreview(); updateShutter();
}

function fitPreview() {
  const v = el('preview'), stage = el('stage'), box = el('frame');
  if (!v.videoWidth || !v.videoHeight) return;
  const scale = Math.min(stage.clientWidth / v.videoWidth, stage.clientHeight / v.videoHeight);
  box.style.width = Math.floor(v.videoWidth * scale) + 'px'; box.style.height = Math.floor(v.videoHeight * scale) + 'px';
}
el('preview').addEventListener('loadedmetadata', fitPreview);
el('preview').addEventListener('resize', fitPreview);
el('preview').addEventListener('playing', () => { fitPreview(); updateShutter(); });
addEventListener('resize', fitPreview);
if (window.visualViewport) visualViewport.addEventListener('resize', fitPreview);

function setupZoom(track) {
  const box = el('zoom');
  box.replaceChildren();
  const { min, max } = caps.zoom || { min: 1, max: 3 };
  zoom = track.getSettings().zoom || Math.max(min, Math.min(1, max));
  el('preview').style.setProperty('--digital-zoom', caps.zoom ? 1 : zoom);
  const levels = [0.5, 1, 2, 3, 5].filter((v) => v >= min - 0.01 && v <= max + 0.01);
  for (const v of levels) {
    const b = document.createElement('button');
    b.textContent = (v < 1 ? '.5' : v) + '×';
    b.dataset.zoom = v;
    b.onclick = () => { void applyZoom(v); };
    box.appendChild(b);
  }
  markZoom();
}
function markZoom() { for (const b of el('zoom').children) b.className = Math.abs(Number(b.dataset.zoom) - zoom) < 0.05 ? 'on' : ''; }
let zoomBusy = false, zoomWanted = null;
async function applyZoom(value) {
  if (!stream) return;
  const range = caps.zoom || { min: 1, max: 3 };
  zoom = Math.max(range.min, Math.min(range.max, value));
  markZoom();
  if (!caps.zoom) { el('preview').style.setProperty('--digital-zoom', zoom); return; }
  zoomWanted = zoom;
  if (zoomBusy) return;
  zoomBusy = true;
  try {
    while (zoomWanted !== null) {
      const v = zoomWanted; zoomWanted = null;
      await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: v }] });
    }
  } catch { /* máy không hỗ trợ: giữ nguyên */ } finally { zoomBusy = false; }
}
// Chụm 2 ngón để zoom như app Camera.
let pinch = null;
el('preview').addEventListener('touchstart', (e) => {
  if (e.touches.length === 2) pinch = { d: dist(e.touches), z: zoom };
}, { passive: true });
el('preview').addEventListener('touchmove', (e) => {
  if (pinch && e.touches.length === 2) void applyZoom(pinch.z * dist(e.touches) / pinch.d);
}, { passive: true });
el('preview').addEventListener('touchend', () => { pinch = null; }, { passive: true });
function dist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1; }
// Chạm để lấy nét: chỉ làm khi trình duyệt cho phép (Safari hiện tự lấy nét liên tục, ưu tiên giữa khung).
el('preview').addEventListener('click', (e) => {
  if (!stream || !caps.focusMode || !caps.focusMode.includes('single-shot')) return;
  const r = el('frame').getBoundingClientRect();
  const point = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  void stream.getVideoTracks()[0].applyConstraints({ advanced: [{ pointsOfInterest: [point], focusMode: 'single-shot' }] }).catch(() => {});
});

async function setTorch(on) {
  if (!stream || !caps.torch) return;
  try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); torch = on; } catch { torch = false; }
  el('torch').className = 'pill' + (torch ? ' on' : '');
}
el('torch').onclick = () => { void setTorch(!torch); };

/* ---------- Chụp, xem lại, gửi ---------- */
function blackPixels(source) {
  const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, 64, 64);
  const data = ctx.getImageData(0, 0, 64, 64).data, values = [];
  let sum = 0, squares = 0;
  for (let i = 0; i < data.length; i += 4) {
    const value = (data[i] * .2126 + data[i + 1] * .7152 + data[i + 2] * .0722) * data[i + 3] / 255;
    values.push(value); sum += value; squares += value * value;
  }
  values.sort((a, b) => a - b);
  const mean = sum / values.length, deviation = Math.sqrt(Math.max(0, squares / values.length - mean * mean));
  return mean < 12 && deviation < 8 && values[Math.floor(values.length * .99)] < 22;
}
async function usablePhoto(blob) {
  let bitmap, url;
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(blob);
      return bitmap.width >= 160 && bitmap.height >= 120 && !blackPixels(bitmap);
    }
    const image = new Image(); url = URL.createObjectURL(blob);
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
    return image.naturalWidth >= 160 && image.naturalHeight >= 120 && !blackPixels(image);
  } catch { return false; }
  finally { if (bitmap) bitmap.close(); if (url) URL.revokeObjectURL(url); }
}
function nextCameraFrame(expected) {
  return new Promise((resolve, reject) => {
    const video = el('preview'), start = video.currentTime;
    let callback = 0, poll = 0, settled = false;
    const finish = error => {
      if (settled) return; settled = true; clearTimeout(timeout); clearInterval(poll);
      if (callback && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(callback);
      if (error) reject(error); else resolve();
    };
    const check = () => {
      if (stream !== expected || expected.getVideoTracks()[0].readyState !== 'live') return finish(Error('Camera đã dừng. Mở lại rồi chụp.'));
      if (video.readyState >= 2 && video.videoWidth && video.currentTime > start) finish();
    };
    const timeout = setTimeout(() => finish(Error('Camera chưa có khung mới. Đợi một chút rồi chụp lại.')), 2500);
    if (video.requestVideoFrameCallback) callback = video.requestVideoFrameCallback(() => {
      if (stream !== expected) finish(Error('Camera đã thay đổi')); else finish();
    });
    else poll = setInterval(check, 40);
  });
}
async function warmCamera(expected) {
  cameraWarm = false; updateShutter();
  // Dimensions/play() alone do not mean Safari has delivered actual sensor pixels.
  await nextCameraFrame(expected); await nextCameraFrame(expected);
  await new Promise(resolve => setTimeout(resolve, 250));
  for (let attempt = 0; attempt < 5; attempt++) {
    await nextCameraFrame(expected);
    if (!blackPixels(el('preview'))) { cameraWarm = true; return; }
  }
  throw Error('Camera còn tối/đen. Mở ống kính, thêm ánh sáng rồi thử lại.');
}
// Ảnh gửi đi giữ nguyên thông tin chiều xoay (EXIF) để máy tính tự xoay đúng chiều trước khi đọc chữ.
async function takeShot(useNative = true) {
  const track = stream.getVideoTracks()[0];
  if (!cameraWarm) await warmCamera(stream);
  if (useNative && nativePhotoHealthy && typeof window.ImageCapture === 'function' && (caps.zoom || zoom === 1)) {
    let photo = null;
    let timer;
    try { photo = await Promise.race([new window.ImageCapture(track).takePhoto(), new Promise(resolve => { timer = setTimeout(() => resolve(null), 4000); })]); } catch { photo = null; }
    finally { clearTimeout(timer); }
    if (torch) void setTorch(true);
    if (photo && /^image\/(jpeg|png)$/.test(photo.type) && photo.size < 15 * 1024 * 1024 && await usablePhoto(photo)) return photo;
    nativePhotoHealthy = false; // A black native still must never become the saved first side.
  }
  // Không có ảnh tĩnh: cắt khung đang xem (khung video đã đúng chiều).
  const v = el('preview');
  if (!v.videoWidth || !v.videoHeight) throw Error('Chưa có hình');
  for (let attempt = 0; attempt < 4; attempt++) {
    await nextCameraFrame(stream);
    const canvas = document.createElement('canvas');
    const factor = caps.zoom ? 1 : zoom, width = Math.round(v.videoWidth / factor), height = Math.round(v.videoHeight / factor);
    canvas.width = width; canvas.height = height;
    canvas.getContext('2d').drawImage(v, (v.videoWidth - width) / 2, (v.videoHeight - height) / 2, width, height, 0, 0, width, height);
    if (blackPixels(canvas)) continue;
    const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.94));
    if (out && await usablePhoto(out)) return out;
  }
  throw Error('Ảnh còn đen, chưa lưu mặt này. Đợi camera rõ rồi chụp lại.');
}
function renderSide() {
  el('side').textContent = twoSides ? (front ? 'Mặt sau' : 'Mặt trước') : '';
  const label = twoSides ? (front ? 'Chụp mặt sau' : 'Chụp mặt trước') : 'Chụp tem';
  el('captureLabel').textContent = manualMode ? label : 'Chụp thủ công'; el('shutter').setAttribute('aria-label', 'Quét lại từ mặt trước');el('manualCapture').setAttribute('aria-label',manualMode?label:'Chụp thủ công');
  const thumb = el('thumb');
  if (thumb.getAttribute('src')) URL.revokeObjectURL(thumb.src);
  if (front) { thumb.src = URL.createObjectURL(front); thumb.hidden = false; el('retake').hidden = false; }
  else { thumb.removeAttribute('src'); thumb.hidden = true; el('retake').hidden = true; }
}
let reviewing = null; // ảnh đang xem lại trước khi gửi
function openReview(blobs) {
  reviewing = blobs;
  const box = el('shots');
  for (const img of box.querySelectorAll('img')) URL.revokeObjectURL(img.src);
  box.replaceChildren(...blobs.map((b, i) => {
    const fig = document.createElement('figure');
    const img = document.createElement('img'); img.src = URL.createObjectURL(b); img.alt = blobs.length > 1 ? (i ? 'Mặt sau' : 'Mặt trước') : 'Ảnh tem';
    img.tabIndex = 0; img.setAttribute('role', 'button'); img.setAttribute('aria-label', 'Xem lớn ' + img.alt.toLowerCase());
    img.onclick = () => viewPhoto(img.src, img.alt);
    img.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); viewPhoto(img.src, img.alt); } };
    const cap = document.createElement('figcaption'); cap.textContent = img.alt;
    fig.append(img, cap); return fig;
  }));
  el('send').disabled = false; el('send').textContent = 'Gửi';
  el('review').hidden = false;
  updateShutter();
}
function closeReview() {
  closeViewer();
  for (const img of el('shots').querySelectorAll('img')) URL.revokeObjectURL(img.src);
  el('shots').replaceChildren(); el('review').hidden = true; reviewing = null; reviewRequest = null;
  updateShutter();
}
function viewPhoto(url, label) { el('viewerImage').src = url; el('viewerImage').alt = label; el('viewerImage').className = ''; el('photoViewer').hidden = false; }
function closeViewer() { el('photoViewer').hidden = true; el('viewerImage').removeAttribute('src'); }
el('viewerClose').onclick = closeViewer;
el('viewerImage').onclick = () => el('viewerImage').classList.toggle('zoomed');
el('thumb').onclick = () => { if (!el('thumb').hidden) viewPhoto(el('thumb').src, 'Mặt trước'); };
function frame(blobs) {
  // [4 byte độ dài][ảnh] cho từng ảnh.
  const parts = [];
  for (const b of blobs) { const h = new Uint8Array(4); new DataView(h.buffer).setUint32(0, b.size); parts.push(h, b); }
  return new Blob(parts, { type: 'application/octet-stream' });
}
let lastCapture = '', waitingResult = false;
async function send() {
  if (!reviewing || !reviewRequest || sending) return;
  sending = true; el('send').disabled = true; el('again').disabled = true; el('send').textContent = 'Đang gửi…';
  const request = reviewRequest;
  try {
    const headers = { 'Content-Type': 'application/octet-stream', 'X-Capture-Id': request.ids[0], 'X-Camera-Context': request.contextId };
    if (request.ids[1]) headers['X-Back-Capture-Id'] = request.ids[1];
    const r = await api('/camera/photos', { method: 'POST', headers, body: frame(reviewing) });
    if (!r.ok) { let m = 'Chưa gửi được'; try { m = (await r.json()).error || m; } catch { /* giữ thông báo */ } throw Error(m); }
    const accepted = await r.json();
    if (accepted.id !== request.ids[0] || !accepted.jobId) throw Error('Máy tính chưa xác nhận đúng ảnh. Giữ ảnh và gửi lại.');
    lastCapture = request.ids[0]; closeReview();
    finishScan({receipt:{id:accepted.id,jobId:accepted.jobId},result:{status:'reading'}});
    toast('✓ Máy tính đã nhận');
    waitingResult = true; showResult({ status: 'reading' });
    void syncState();
  } catch (e) {
    toast((e && e.message) || 'Chưa gửi được', true);
    el('send').disabled = false; el('send').textContent = 'Gửi lại';
  } finally { sending = false; el('again').disabled = false; updateShutter(); }
}
el('send').onclick = () => { void send(); };
el('again').onclick = () => { if (sending) return; closeReview(); front = null; frontRequest = null; twoSides = serverTwoSides;scanPhase='front';scanHint('Chụp mặt trước, rồi chụp mặt sau nếu tem có hai mặt.');renderSide(); updateShutter(); };
async function captureManualShot() {
  if (taking || sending || reviewing || !stream || !ready || !contextId) return;
  if (frontRequest && frontRequest.contextId !== contextId) { toast('Đơn đã thay đổi. Bấm Chụp lại cho đơn hiện tại.', true); return; }
  taking = true; updateShutter();
  const active = stream, forContext = contextId;
  const f = el('flash'); f.className = 'on'; setTimeout(() => { f.className = ''; }, 60);
  let shot;
  try {
    if (el('preview').readyState < 2 || active.getVideoTracks()[0].readyState !== 'live') throw Error('Chưa có hình rõ. Đợi camera sẵn sàng.');
    shot = await takeShot();
    if (active !== stream || forContext !== contextId || !ready) throw Error('Đơn hoặc camera đã đổi. Chụp lại.');
  } catch (e) { toast((e && e.message) || 'Chưa chụp được', true); return; }
  finally { taking = false; updateShutter(); }
  el('result').hidden = true; waitingResult = false;
  if (twoSides && !front) { front = shot; frontRequest = { contextId: forContext, ids: [crypto.randomUUID()] };scanPhase='back';scanHint('Đã chụp mặt trước. Lật tem rồi bấm chụp mặt sau.');renderSide();updateShutter();return; }
  reviewRequest = frontRequest || { contextId: forContext, ids: [] };
  reviewRequest.ids.push(crypto.randomUUID());
  const blobs = twoSides ? [front, shot] : [shot];
  front = null; frontRequest = null; renderSide();
  openReview(blobs);
}
el('retake').onclick = () => { if (taking || sending) return; front = null; frontRequest = null; twoSides = serverTwoSides; renderSide(); updateShutter(); };
function updateShutter() {
  el('shutter').disabled = taking||sending||!!reviewing||manualSwitching||scanStarting||!ready||!cameraWarm||!stream||!el('preview').videoWidth;
  el('manualCapture').disabled=taking||sending||!!reviewing||manualSwitching||scanStarting||!ready||!cameraWarm||!stream||!el('preview').videoWidth;
  const done=scanPhase==='complete';el('shutter').hidden=done;el('scanNext').hidden=!done;el('captureRow').hidden=done;
  el('scanNext').disabled=manualSwitching||scanStarting||taking||sending||!ready||!cameraWarm||!stream;
}

/* ---------- Kết quả đọc tem (máy tính gửi lại) ---------- */
function showResult(r) {
  const box = el('resultBody');
  const line = (label, value, optional = false) => { const p = document.createElement('div'); p.append(label + ': '); const b = document.createElement('b'); b.textContent = value || (optional ? 'Chưa có thông tin' : 'Chưa đọc rõ'); p.append(b); return p; };
  if (r.status === 'reading') { box.replaceChildren('Đang đọc tem…'); }
  else if (r.status === 'failed') { box.replaceChildren('Ảnh chưa rõ — chụp lại'); }
  else {
    box.replaceChildren(line('Công ty', r.company), line('Hiệu', r.brand, true), line('Chất liệu', r.material, true), line('Giá', r.price), line('Mã', r.code, true));
    if(r.best){const p=document.createElement('p');p.className='best-result';p.textContent='Khớp nhất: '+r.best.name;box.prepend(p);}
  }
  el('result').hidden = false;
}
el('resultClose').onclick = () => { el('result').hidden = true; waitingResult = false; };

/* ---------- Phát hình cho máy tính xem ---------- */
async function connect() {
  clearTimeout(retryTimer);
  if (pc) { pc.close(); pc = null; }
  const peer = new RTCPeerConnection({ iceServers: [] });
  pc = peer;
  const track = stream.getVideoTracks()[0];
  track.contentHint = 'detail';
  const tx = peer.addTransceiver(track, { direction: 'sendonly', streams: [stream] });
  try {
    const c = RTCRtpSender.getCapabilities('video');
    const h264 = c ? c.codecs.filter((x) => /h264/i.test(x.mimeType)) : [];
    if (h264.length && tx.setCodecPreferences) tx.setCodecPreferences(h264);
  } catch { /* trình duyệt tự chọn */ }
  peer.onconnectionstatechange = () => {
    if (pc !== peer) return;
    if (peer.connectionState === 'connected') status('● Đã nối', 'ok');
    if (['failed', 'disconnected'].includes(peer.connectionState)) { status('Đang nối lại…', 'bad'); schedule(); }
  };
  await peer.setLocalDescription(await peer.createOffer());
  await new Promise((resolve) => {
    if (peer.iceGatheringState === 'complete') return resolve();
    peer.onicegatheringstatechange = () => { if (peer.iceGatheringState === 'complete') resolve(); };
    setTimeout(resolve, 2500);
  });
  const r = await api('/camera/offer', { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: peer.localDescription.sdp });
  const body = await r.text();
  if (!r.ok) { let m = 'Máy tính chưa bật camera'; try { m = JSON.parse(body).error || m; } catch { /* giữ */ } throw Error(m); }
  await peer.setRemoteDescription({ type: 'answer', sdp: body });
  try {
    const params = tx.sender.getParameters();
    params.encodings = params.encodings && params.encodings.length ? params.encodings : [{}];
    params.encodings[0].maxBitrate = 8000000;
    params.degradationPreference = 'maintain-resolution';
    await tx.sender.setParameters(params);
  } catch { /* giữ mặc định */ }
  if (peer.connectionState !== 'connected') status('Đang nối…');
}
function schedule() { clearTimeout(retryTimer); if (started) retryTimer = setTimeout(() => { void run(); }, 4000); }

async function keepAwake() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch { /* máy cũ: tắt Tự động khóa */ }
}
async function syncState() {
  if (syncBusy) return;
  syncBusy = true;
  try {
    const r = await api('/camera/state', { method: 'POST', headers: lastCapture ? { 'X-Capture-Id': lastCapture } : {} });
    if (!r.ok) { ready = false; updateShutter(); if (r.status === 401) status('Phiên hết hạn — kết nối lại trên máy tính', 'bad'); return; }
    const s = await r.json();
    ready = s.ready === true; contextId = s.contextId || ''; serverTwoSides = s.twoSides;
    const changed = (frontRequest && frontRequest.contextId !== contextId) || (reviewRequest && reviewRequest.contextId !== contextId);
    if (changed) status('Đơn đã đổi — kiểm tra lại ảnh', 'bad');
    else if (!ready) status('Mở đơn bán trên máy tính', 'bad');
    else if (started) status(cameraWarm ? 'Sẵn sàng quét' : 'Đợi camera ổn định…', cameraWarm ? 'ok' : '');
    if (s.twoSides !== twoSides && !front && !reviewing) { twoSides = s.twoSides; renderSide(); }
    if (s.result && s.result.id === lastCapture && waitingResult) {
      showResult(s.result); if (s.result.status !== 'reading') waitingResult = false;
    }
    updateShutter();
    syncScanner();
  } catch { ready = false; updateShutter(); status('Mất kết nối — giữ ảnh và thử gửi lại', 'bad'); }
  finally { syncBusy = false; }
}

let started = false, openingCamera = false;
async function run() {
  if (!started || openingCamera) return;
  openingCamera = true; el('start').disabled = true;
  try {
    if (!stream || stream.getVideoTracks()[0].readyState !== 'live') await openCamera();
    if (!cameraWarm) await warmCamera(stream);
    el('start').hidden = true; el('controls').hidden = false; el('stop').hidden = false;
    await keepAwake();
    await connect(); await syncState(); updateShutter();
    syncScanner();
  } catch (e) {
    status((e && e.name && e.name !== 'Error' ? e.name + ': ' : '') + ((e && e.message) || 'Chưa phát được'), 'bad');
    if (started) schedule();
  } finally { openingCamera = false; el('start').disabled = false; }
}

el('start').onclick = () => { started = true; void run(); };
el('stop').onclick = () => {
  stopScanning();
  started = false; clearTimeout(retryTimer);
  if (pc) { pc.close(); pc = null; }
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  cameraWarm = false;
  if (wakeLock) { void wakeLock.release().catch(() => {}); wakeLock = null; }
  el('controls').hidden = true; el('stop').hidden = true; el('torch').hidden = true; el('device').hidden = true;
  el('start').hidden = false; el('start').textContent = 'Mở camera'; status('Đã dừng camera'); updateShutter();
};
el('device').onchange = () => { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; void run(); };
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { cameraWarm = false; updateShutter(); }
  if (document.visibilityState === 'visible' && started) { void keepAwake(); void run(); }
});

pair().then(async () => {
  status('Sẵn sàng'); el('start').disabled = false;
  await syncState(); renderSide();
  setInterval(() => { void syncState(); }, 1500);
}).catch((e) => status(e.message, 'bad'));

/* ---------- Quét tự động: mặt trước ổn định → lật tem → mặt sau → một kết quả ---------- */
let scanId='',scanContext='',scanEpoch=0,scanPhase='front',scanActive=false,scanBusy=false,scanStarting=false,scanTimer=0,scanPending=null,scanRequiresRestart=false;
let manualMode=false,manualSwitching=false,autoFrontBlob=null;
function scanHint(text){el('scanHint').textContent=text;document.body.dataset.scanPhase=scanPhase;}
function scanNotify(text){toast(text,false);clearTimeout(toast.timer);toast.timer=setTimeout(()=>{el('toast').className='';},4000);try{navigator.vibrate?.([100,60,100]);}catch{}}
function stopScanning(){
  scanActive=false;scanEpoch++;clearTimeout(scanTimer);
  if(scanId&&scanContext)void api('/camera/scan/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contextId:scanContext,scanId,enabled:false})}).catch(()=>{});
  scanPending=null;scanId='';scanContext='';scanPhase='front';scanRequiresRestart=false;
  manualMode=false;autoFrontBlob=null;front=null;frontRequest=null;closeReview();
  const thumb=el('thumb');if(thumb.getAttribute('src'))URL.revokeObjectURL(thumb.src);thumb.removeAttribute('src');thumb.hidden=true;
}
async function beginScan(){
  if(!started||!ready||!cameraWarm||!stream||scanStarting||manualSwitching||taking||sending||reviewing)return;
  scanStarting=true;
  const epoch=++scanEpoch,id=crypto.randomUUID(),context=contextId;
  scanActive=false;clearTimeout(scanTimer);scanHint('Đang bắt đầu lượt quét…');
  try{
    if(scanId&&scanContext===context&&scanPhase!=='complete'){
      const stopped=await stopScanAttempt(scanId,context);
      if(epoch!==scanEpoch||context!==contextId||!started)return;
      if(stopped.receipt){finishScan(stopped);return;}
    }
    const r=await api('/camera/scan/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contextId:context,scanId:id,enabled:true})});
    const data=await r.json();if(!r.ok)throw Error(data.error||'Chưa bắt đầu được lượt quét');
    if(epoch!==scanEpoch||context!==contextId||!started)return;
    scanId=id;scanContext=context;scanPhase='front';scanActive=true;scanPending=null;scanRequiresRestart=false;
    manualMode=false;autoFrontBlob=null;
    front=null;frontRequest=null;closeReview();if(el('thumb').getAttribute('src'))URL.revokeObjectURL(el('thumb').src);el('thumb').removeAttribute('src');el('thumb').hidden=true;el('result').hidden=true;el('scanNext').hidden=true;
    el('side').textContent='Mặt trước';el('captureLabel').textContent='Chụp thủ công';
    scanHint('Giữ mặt có giá trong khung. Nếu quét lâu, có thể bấm chụp thủ công.');updateShutter();scheduleScan();
  }catch(e){scanHint(e.message||'Chưa bắt đầu được lượt quét. Bấm Quét lại.');scanRequiresRestart=true;}finally{scanStarting=false;updateShutter();}
}
function syncScanner(){
  if(scanId&&(!ready||scanContext!==contextId)){
    scanActive=false;scanRequiresRestart=true;scanEpoch++;scanPending=null;clearTimeout(scanTimer);
    front=null;frontRequest=null;autoFrontBlob=null;manualMode=false;closeReview();
    const thumb=el('thumb');if(thumb.getAttribute('src'))URL.revokeObjectURL(thumb.src);thumb.removeAttribute('src');thumb.hidden=true;
    scanHint('Đơn đã đổi hoặc đang bận. Bấm Quét lại khi máy tính sẵn sàng.');return;
  }
  if(manualMode||manualSwitching||scanStarting)return;
  if(!started||!ready||!cameraWarm||document.visibilityState==='hidden')return;
  if(!scanId&&!scanRequiresRestart){void beginScan();return;}
  if(!scanRequiresRestart&&scanPhase!=='complete'){scanActive=true;scheduleScan();}
}
function scheduleScan(){clearTimeout(scanTimer);if(scanActive)scanTimer=setTimeout(()=>{void scanTick();},250);}
async function takeScanFrame(){
  // Pick the clearest frame from a short live burst, before paying for JPEG,
  // LAN transfer and OCR. A moving/turning label never enters the OCR queue.
  const expected=stream,v=el('preview'),canvas=document.createElement('canvas'),best=document.createElement('canvas'),small=document.createElement('canvas');
  let previous=null,bestFocus=-1;
  try{
    const factor=caps.zoom?1:zoom,width=Math.round(v.videoWidth/factor),height=Math.round(v.videoHeight/factor);
    if(width<160||height<120)throw Error('Camera chưa có khung rõ. Đợi một chút.');
    canvas.width=best.width=width;canvas.height=best.height=height;small.width=96;small.height=72;
    const ctx=canvas.getContext('2d'),bestCtx=best.getContext('2d'),sample=small.getContext('2d',{willReadFrequently:true});
    for(let i=0;i<3;i++){
      if(i)await new Promise(resolve=>setTimeout(resolve,90));
      await nextCameraFrame(expected);
      if(stream!==expected)throw Error('Camera đã thay đổi');
      ctx.drawImage(v,(v.videoWidth-width)/2,(v.videoHeight-height)/2,width,height,0,0,width,height);
      sample.drawImage(canvas,0,0,96,72);
      const quality=LabelFrameQuality.measure(sample.getImageData(0,0,96,72).data,96,72);
      if(previous&&LabelFrameQuality.motion(previous,quality)<=12&&quality.focus>bestFocus&&!blackPixels(canvas)){
        bestFocus=quality.focus;bestCtx.drawImage(canvas,0,0);
      }
      previous=quality;
    }
    if(bestFocus<0)throw Error('Tem đang di chuyển. Giữ yên một chút để đọc rõ hơn.');
    const blob=await new Promise(resolve=>best.toBlob(resolve,'image/jpeg',.94));
    if(!blob||!await usablePhoto(blob))throw Error('Khung còn tối. Đưa tem ra chỗ sáng hơn.');
    return blob;
  }finally{
    previous=null;canvas.width=canvas.height=best.width=best.height=small.width=small.height=1;
  }
}
async function scanTick(){
  if(!scanActive||scanBusy||manualMode||manualSwitching||scanStarting||!started||!ready||!cameraWarm||document.visibilityState==='hidden')return;
  scanBusy=true;const epoch=scanEpoch,id=scanId,context=scanContext;
  try{
    if(!scanPending)scanPending={frameId:crypto.randomUUID(),blob:await takeScanFrame()};
    if(epoch!==scanEpoch||id!==scanId||context!==contextId)return;
    const pending=scanPending;
    const r=await api('/camera/scan',{method:'POST',headers:{'Content-Type':'image/jpeg','X-Camera-Context':context,'X-Scan-Id':id,'X-Frame-Id':pending.frameId},body:pending.blob});
    const data=await r.json();if(epoch!==scanEpoch||id!==scanId)return;
    if(!r.ok){scanPending=null;throw Error(data.error||'Chưa đọc rõ tem');}
    scanPending=null;scanPhase=data.phase;scanHint(data.hint);
    if(data.acceptedSide==='front'&&data.phase==='back'){
      autoFrontBlob=pending.blob;
      if(el('thumb').src)URL.revokeObjectURL(el('thumb').src);el('thumb').src=URL.createObjectURL(pending.blob);el('thumb').hidden=false;
      el('side').textContent='Mặt sau';scanNotify('Đã đọc mặt trước. Lật tem sang mặt sau.');
    }
    if(data.phase==='complete'){
      finishScan(data);
      scanNotify('Đã quét xong. Xác nhận sản phẩm trên máy tính.');
    }
  }catch(e){if(epoch===scanEpoch)scanHint(e.message||'Mất kết nối. App sẽ thử lại khung đang đọc.');}
  finally{scanBusy=false;scheduleScan();}
}
async function stopScanAttempt(id,context){
  const r=await api('/camera/scan/reset',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contextId:context,scanId:id,enabled:false})});
  const data=await r.json();if(!r.ok)throw Error(data.error||'Chưa dừng được lượt quét. Kiểm tra kết nối.');return data;
}
function finishScan(data){
  scanActive=false;scanPhase='complete';scanPending=null;autoFrontBlob=null;manualMode=false;front=null;frontRequest=null;
  el('side').textContent='Đã quét xong';const thumb=el('thumb');if(thumb.getAttribute('src'))URL.revokeObjectURL(thumb.src);thumb.removeAttribute('src');thumb.hidden=true;
  if(data.receipt){lastCapture=data.receipt.id;waitingResult=!data.result||data.result.status==='reading';}
  if(data.result)showResult(data.result);else showResult({status:'reading'});
  scanHint('Đã nhận tem. Xác nhận sản phẩm trên máy tính.');updateShutter();
}
el('manualCapture').onclick=async()=>{
  if(taking||sending||reviewing||manualSwitching||scanStarting||!ready||!stream||scanPhase==='complete')return;
  if(manualMode){await captureManualShot();return;}
  manualSwitching=true;updateShutter();const context=contextId,epoch=++scanEpoch,previousPhase=scanPhase;
  scanActive=false;clearTimeout(scanTimer);scanHint('Đang chuyển sang chụp thủ công…');
  try{
    if(scanId&&scanContext===context){
      const stopped=await stopScanAttempt(scanId,context);
      if(epoch!==scanEpoch||context!==contextId||!ready)return;
      if(stopped.receipt){finishScan(stopped);return;}
    }
    if(epoch!==scanEpoch||context!==contextId||!ready)return;
    manualMode=true;scanPending=null;twoSides=serverTwoSides;
    if(twoSides&&previousPhase==='back'&&autoFrontBlob){front=autoFrontBlob;frontRequest={contextId:context,ids:[crypto.randomUUID()]};}
    autoFrontBlob=null;renderSide();await captureManualShot();
  }catch(e){scanHint(e.message||'Chưa chuyển được chế độ. Thử lại sau.');}
  finally{manualSwitching=false;updateShutter();}
};
el('shutter').onclick=()=>{void beginScan();};el('scanNext').onclick=()=>{void beginScan();};
