import { createServer, type Server } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomBytes } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import QRCode from 'qrcode'
import mobileHtml from './mobile.html?raw'
import mobileJs from './mobile.js?raw'
import cameraHtml from './camera.html?raw'
import cameraJs from './camera.js?raw'
import frameQualityJs from './frameQuality.js?raw'
import phoneCss from './phone.css?raw'
import fontLicense from '../../renderer/src/assets/fonts/OFL.txt?raw'
import montserrat400 from '../../renderer/src/assets/fonts/montserrat-400.ttf?asset'
import montserrat500 from '../../renderer/src/assets/fonts/montserrat-500.ttf?asset'
import montserrat600 from '../../renderer/src/assets/fonts/montserrat-600.ttf?asset'
import montserrat700 from '../../renderer/src/assets/fonts/montserrat-700.ttf?asset'
import { rawDb } from '../db'
import { isDatabaseMaintenanceActive, waitForDatabaseMaintenance } from '../lib/databaseMaintenance'
import { createScanJob, scanScope, scanId } from './store'
import { scanCertificate } from './tls'
import type { LabelFields, ScanSessionInfo } from '../../shared/scan'
import type { CameraPhotoRequest } from '../camera/captures'
import type { LiveScanRequest } from '../camera/liveScanner'
import type { RecognitionMode } from './engine'

let server:Server|undefined,worker:Worker|undefined,draining=false,generation=0
let drainingTask:Promise<void>|undefined
let origin='',certificatePath='',fingerprint=''
type Session={draftId:string;scope:string;expires:number;database:ReturnType<typeof rawDb>}
const pairs=new Map<string,Session>()
const tokens=new Map<string,Session>()
let pairAttempts=0,attemptReset=0
// Ghép iPhone làm camera quầy: độc lập với đơn nháp, không đụng dữ liệu bán hàng.
const cameraPairs=new Map<string,number>(),cameraTokens=new Map<string,number>()
export interface CameraHandlers {
  /** SDP từ iPhone → go2rtc. */
  offer:(sdp:string)=>Promise<string>
  /** Ảnh chụp trên iPhone (1 hoặc 2 mặt) → trang Bán hàng trên Windows. */
  photos:(images:Buffer[],request:CameraPhotoRequest)=>Promise<{id:string;jobId:string}>
  /** Cài đặt đang chọn trên Windows và kết quả đọc tem gần nhất, để iPhone hiện lại. */
  state:(clientId:string,captureId?:string)=>Promise<unknown>
  scan:(image:Buffer,request:LiveScanRequest)=>Promise<unknown>
  resetScan:(clientId:string,contextId:string,id:string,enabled:boolean)=>Promise<{id:string;jobId:string}|undefined>
}
let camera:CameraHandlers|undefined
const phoneFonts=new Map([
  ['/fonts/montserrat-400.ttf',montserrat400],['/fonts/montserrat-500.ttf',montserrat500],
  ['/fonts/montserrat-600.ttf',montserrat600],['/fonts/montserrat-700.ttf',montserrat700]
])
/** Phần camera đăng ký các hàm xử lý (tránh import vòng). */
export function setCameraHandlers(handlers:CameraHandlers):void{camera=handlers}
const LIMIT=8*1024*1024
export function scanHosts():string[]{return Object.values(networkInterfaces()).flatMap(v=>v??[]).filter(a=>a.family==='IPv4'&&!a.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map(a=>a.address)}
export function wakeScanQueue():void{if(!draining)drainingTask=drain()}
type Recognition={fields:LabelFields;image:Uint8Array;backImage:Uint8Array|null;engine:string}
let recognitionLane:Promise<unknown>=Promise.resolve(),waitingReads=0,releaseRequested=false
const retiringWorkers=new Set<Worker>()
function releaseIdleWorker():void{
  if(!releaseRequested||waitingReads)return
  releaseRequested=false;if(!worker)return
  const active=worker;worker=undefined;retiringWorkers.add(active)
  const timer=setTimeout(()=>{void active.terminate()},2000)
  active.once('exit',()=>{clearTimeout(timer);retiringWorkers.delete(active)})
  active.postMessage({release:true})
}
export function releaseRecognitionCache():void{releaseRequested=true;releaseIdleWorker()}
export async function recognizeFrame(image:Buffer,back:Buffer|null=null,mode:RecognitionMode='full'):Promise<Recognition>{
  if(waitingReads>=4)throw Error('Đang đọc tem khác. Giữ tem và đợi một chút.')
  waitingReads++;const stamp=generation
  const task=recognitionLane.then(()=>{if(stamp!==generation)throw Error('Phiên quét đã dừng');return recognize(image,back,mode)})
  recognitionLane=task.catch(()=>{})
  try{return await task}finally{waitingReads--;releaseIdleWorker()}
}
async function recognize(image:Buffer,back:Buffer|null,mode:RecognitionMode):Promise<Recognition>{
  if(!worker)worker=new Worker(join(__dirname,'scan-worker.js'),{resourceLimits:{maxOldGenerationSizeMb:512}})
  const active=worker
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>finish(Error('Đọc tem quá lâu. Chụp rõ hơn hoặc chọn sản phẩm bằng tay.')),45000)
    const failed=(e:Error):void=>finish(e)
    const exited=():void=>finish(Error('Bộ đọc tem đã dừng. Có thể thử lại ảnh.'))
    const message=(value:{ok:boolean;result?:Recognition;error?:string}):void=>value.ok?finish(undefined,value.result):finish(Error(value.error??'Không đọc được ảnh'))
    function finish(error?:Error,result?:Recognition):void{
      clearTimeout(timer);active.off('message',message);active.off('error',failed);active.off('exit',exited)
      if(error){if(worker===active)worker=undefined;void active.terminate();reject(error)}else resolve(result!)
    }
    active.once('message',message);active.once('error',failed);active.once('exit',exited);active.postMessage({image,back,mode})
  })
}
async function drain():Promise<void>{
  draining=true;const stamp=generation
  try{
    while(stamp===generation){
      await waitForDatabaseMaintenance();if(stamp!==generation)break
      const db=rawDb(),scope=scanScope(db)
      const row=db.prepare("SELECT id,original_image,back_original FROM scan_jobs WHERE status='queued' ORDER BY rowid LIMIT 1").get() as {id:string;original_image:Buffer;back_original:Buffer|null}|undefined
      if(!row)break
      db.prepare("UPDATE scan_jobs SET status='processing',error=NULL WHERE id=?").run(row.id)
      try{
        const result=await recognizeFrame(row.original_image,row.back_original)
        await waitForDatabaseMaintenance();if(stamp!==generation||rawDb()!==db||scanScope(rawDb())!==scope)break
        // Giữ ảnh gốc để xem lại trên thẻ tem; ảnh bị xóa khi bán xong hoặc bỏ tem (không lưu ảnh cắt).
        rawDb().prepare("UPDATE scan_jobs SET status='ready',fields_json=?,engine=?,image=NULL,back_image=NULL WHERE id=? AND status='processing'").run(JSON.stringify(result.fields),result.engine,row.id)
        releaseRecognitionCache()
      }catch(error){
        await waitForDatabaseMaintenance();if(stamp!==generation||rawDb()!==db||scanScope(rawDb())!==scope)break
        rawDb().prepare("UPDATE scan_jobs SET status='failed',error=?,image=NULL,back_image=NULL WHERE id=? AND status='processing'").run(error instanceof Error?error.message:'Không đọc được ảnh',row.id)
        releaseRecognitionCache()
      }
    }
  }catch(error){console.error('[Chụp tem]',error instanceof Error?error.message:'Không mở được hàng chờ')}
  finally{draining=false}
}
async function readBody(req:IncomingMessage,limit:number):Promise<Buffer>{
  const size=Number(req.headers['content-length']??0)
  if(!Number.isSafeInteger(size)||size<0||size>limit)throw Error('Ảnh/yêu cầu quá lớn')
  const parts:Buffer[]=[];let bytes=0
  for await(const part of req){bytes+=part.length;if(bytes>limit)throw Error('Ảnh/yêu cầu quá lớn');parts.push(Buffer.from(part))}
  return Buffer.concat(parts)
}
function json(res:ServerResponse,status:number,data:unknown):void{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))}
async function handle(req:IncomingMessage,res:ServerResponse):Promise<void>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src blob:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
  if(req.headers.host!==new URL(origin).host || (req.headers.origin&&req.headers.origin!==origin)){json(res,403,{error:'Sai địa chỉ quầy'});return}
  if(req.method==='GET'&&req.url==='/phone.css'){
    res.setHeader('Content-Type','text/css; charset=utf-8');res.end(phoneCss);return
  }
  if(req.method==='GET'&&req.url==='/fonts/OFL.txt'){
    res.setHeader('Content-Type','text/plain; charset=utf-8');res.end(fontLicense);return
  }
  const fontPath=phoneFonts.get(req.url??'')
  if(req.method==='GET'&&fontPath){
    const bytes=await readFile(fontPath);res.setHeader('Content-Type','font/ttf');res.end(bytes);return
  }
  if(req.method==='GET'&&(req.url==='/'||req.url==='/capture.js')){
    res.setHeader('Content-Type',req.url==='/'?'text/html; charset=utf-8':'text/javascript; charset=utf-8');res.end(req.url==='/'?mobileHtml:mobileJs);return
  }
  if(req.method==='GET'&&req.url==='/frame-quality.js'){
    res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(frameQualityJs);return
  }
  if(req.method==='GET'&&(req.url==='/camera'||req.url==='/camera.js')){
    res.setHeader('Content-Type',req.url==='/camera'?'text/html; charset=utf-8':'text/javascript; charset=utf-8');res.end(req.url==='/camera'?cameraHtml:cameraJs);return
  }
  if(req.method==='POST'&&['/camera/pair','/camera/offer','/camera/photos','/camera/state','/camera/scan','/camera/scan/reset'].includes(req.url??'')){await handleCamera(req,res);return}
  try{
    if(isDatabaseMaintenanceActive()){json(res,503,{error:'Quầy đang sao lưu hoặc nhập dữ liệu; gửi lại sau'});return}
    const stamp=generation,database=rawDb(),scope=scanScope(database)
    if(req.method==='POST'&&req.url==='/pair'){
      if(Date.now()>attemptReset){pairAttempts=0;attemptReset=Date.now()+60000}
      if(++pairAttempts>30){json(res,429,{error:'Thử ghép quá nhiều lần. Đợi một phút.'});return}
      const payload=JSON.parse((await readBody(req,1024)).toString()) as {code?:unknown}
      const pair=typeof payload.code==='string'?pairs.get(payload.code):undefined
      if(stamp!==generation||!pair||pair.database!==database||pair.expires<Date.now()||pair.scope!==scope){json(res,401,{error:'Mã ghép hết hạn. Mở QR mới trên Windows.'});return}
      pairs.delete(String(payload.code));const token=randomBytes(32).toString('hex')
      tokens.set(token,{...pair,expires:Date.now()+8*3600000});json(res,200,{token,session:pair.draftId});return
    }
    if(req.method==='POST'&&req.url==='/captures'){
      const session=tokens.get((req.headers.authorization??'').replace(/^Bearer /,''))
      if(!session||session.database!==database||session.expires<Date.now()||session.scope!==scope){json(res,401,{error:'Phiên chụp đã kết thúc. Giữ ảnh và ghép lại từ Windows.'});return}
      if(!['image/jpeg','image/png'].includes(String(req.headers['content-type']))){json(res,415,{error:'Chọn ảnh JPEG hoặc PNG'});return}
      const image=await readBody(req,LIMIT)
      if(stamp!==generation||rawDb()!==database||isDatabaseMaintenanceActive()||scanScope(rawDb())!==scope){json(res,409,{error:'Dữ liệu quầy đã thay đổi. Ghép lại trước khi gửi'});return}
      const id=createScanJob(rawDb(),session.draftId,req.headers['x-capture-id'],image,req.headers['x-back-of'],Number(req.headers['x-expected-sides']??1))
      wakeScanQueue();json(res,200,{id,status:'received'});return
    }
    json(res,404,{error:'Không có thao tác này'})
  }catch(error){json(res,400,{error:error instanceof Error?error.message:'Yêu cầu không hợp lệ'})}
}
async function handleCamera(req:IncomingMessage,res:ServerResponse):Promise<void>{
  try{
    if(Date.now()>attemptReset){pairAttempts=0;attemptReset=Date.now()+60000}
    if(req.url==='/camera/pair'){
      if(++pairAttempts>30){json(res,429,{error:'Thử ghép quá nhiều lần. Đợi một phút.'});return}
      const payload=JSON.parse((await readBody(req,1024)).toString()) as {code?:unknown}
      const expires=typeof payload.code==='string'?cameraPairs.get(payload.code):undefined
      if(!expires||expires<Date.now()){json(res,401,{error:'Mã ghép camera hết hạn. Bấm tạo QR mới trên Windows.'});return}
      cameraPairs.delete(String(payload.code))
      for(const [key,value] of cameraTokens)if(value<Date.now())cameraTokens.delete(key)
      if(cameraTokens.size>=3){json(res,429,{error:'Đã có 3 iPhone ghép làm camera. Tắt camera trên Windows rồi ghép lại.'});return}
      const token=randomBytes(32).toString('hex');cameraTokens.set(token,Date.now()+16*3600000)
      json(res,200,{token});return
    }
    const token=(req.headers.authorization??'').replace(/^Bearer /,''),expires=cameraTokens.get(token)
    if(!expires||expires<Date.now()){json(res,401,{error:'Phiên camera đã hết. Quét lại QR trên Windows.'});return}
    if(!camera){json(res,503,{error:'Máy tính chưa bật camera'});return}
    if(req.url==='/camera/state'){json(res,200,await camera.state(token,req.headers['x-capture-id']?scanId(req.headers['x-capture-id']):undefined));return}
    if(req.url==='/camera/scan/reset'){
      const body=JSON.parse((await readBody(req,2048)).toString()) as {contextId:unknown;scanId:unknown;enabled:unknown}
      if(typeof body.enabled!=='boolean')throw Error('Lượt quét không hợp lệ')
      const receipt=await camera.resetScan(token,scanId(body.contextId),scanId(body.scanId),body.enabled)
      const state=receipt?await camera.state(token,receipt.id) as {result:unknown}:undefined
      json(res,200,{ok:true,...(receipt?{receipt,result:state?.result}:{})});return
    }
    if(req.url==='/camera/scan'){
      if(req.headers['content-type']!=='image/jpeg'){json(res,415,{error:'Khung quét phải là JPEG'});return}
      const request={clientId:token,contextId:scanId(req.headers['x-camera-context']),scanId:scanId(req.headers['x-scan-id']),frameId:scanId(req.headers['x-frame-id'])}
      const stamp=generation,handler=camera,image=await readBody(req,8*1024*1024)
      if(stamp!==generation||camera!==handler||cameraTokens.get(token)!==expires||expires<Date.now())throw Error('Phiên quét đã thay đổi')
      json(res,200,await handler.scan(image,request));return
    }
    if(req.url==='/camera/photos'){
      // Ảnh gốc từ iPhone (giữ thông tin xoay): [4 byte độ dài][ảnh] lặp 1–2 lần.
      if(req.headers['content-type']!=='application/octet-stream'){json(res,415,{error:'Ảnh không hợp lệ'});return}
      const captureId=scanId(req.headers['x-capture-id']),contextId=scanId(req.headers['x-camera-context'])
      const backId=req.headers['x-back-capture-id']?scanId(req.headers['x-back-capture-id']):undefined
      const stamp=generation,handler=camera
      const body=await readBody(req,40*1024*1024),images:Buffer[]=[]
      for(let at=0;at<body.length;){
        if(at+4>body.length)throw Error('Ảnh không hợp lệ')
        const size=body.readUInt32BE(at);at+=4
        if(size<16||size>20*1024*1024||at+size>body.length)throw Error('Ảnh không hợp lệ')
        images.push(body.subarray(at,at+size));at+=size
        if(images.length>2)throw Error('Chỉ gửi một hoặc hai mặt của cùng tem')
      }
      if(![1,2].includes(images.length)){json(res,400,{error:'Cần 1 hoặc 2 ảnh'});return}
      if(stamp!==generation||camera!==handler||cameraTokens.get(token)!==expires||expires<Date.now())throw Error('Phiên camera đã thay đổi. Kết nối lại trên máy tính.')
      const accepted=await handler.photos(images,{id:captureId,contextId,clientId:token,captureIds:backId?[captureId,backId]:[captureId]})
      json(res,200,{status:'received',...accepted});return
    }
    if(String(req.headers['content-type'])!=='application/sdp'){json(res,415,{error:'Yêu cầu camera không hợp lệ'});return}
    const sdp=(await readBody(req,20000)).toString()
    const answer=await camera.offer(sdp)
    res.writeHead(200,{'Content-Type':'application/sdp'});res.end(answer)
  }catch(error){json(res,400,{error:error instanceof Error?error.message:'Yêu cầu camera không hợp lệ'})}
}
async function ensureServer(host:string):Promise<void>{
  if(!server){
    const cert=await scanCertificate(host)
    certificatePath=cert.certificatePath;fingerprint=cert.fingerprint
    const active=createServer({key:cert.key,cert:cert.cert,minVersion:'TLSv1.2'},(req,res)=>{void handle(req,res).catch(()=>{if(!res.writableEnded)res.destroy()})})
    active.requestTimeout=60000;active.headersTimeout=10000;active.maxConnections=8
    await new Promise<void>((resolve,reject)=>{active.once('error',reject);active.listen(0,host,()=>{active.off('error',reject);resolve()})})
    server=active;const address=active.address();origin=`https://${host}:${typeof address==='object'&&address?address.port:0}`
  }else if(new URL(origin).hostname!==host)throw Error('Đóng phiên chụp trước khi đổi địa chỉ mạng')
}
/** QR ghép iPhone làm camera. Dùng lại máy chủ HTTPS + chứng chỉ quầy; nếu máy chủ đã chạy thì giữ địa chỉ cũ. */
export async function startCameraPairing(host:string):Promise<{url:string;qr:string;expiresAt:number;host:string;fingerprint:string}>{
  const chosen=server&&origin?new URL(origin).hostname:host
  if(!scanHosts().includes(chosen))throw Error('Máy tính chưa vào Wi-Fi/LAN của cửa hàng')
  await ensureServer(chosen)
  for(const [key,value] of cameraPairs)if(value<Date.now())cameraPairs.delete(key)
  const code=randomBytes(24).toString('hex'),expires=Date.now()+2*60000
  cameraPairs.set(code,expires)
  const url=origin+'/camera#pair='+code
  return {url,qr:await QRCode.toDataURL(url,{width:300,margin:2}),expiresAt:expires,host:chosen,fingerprint}
}
/** Tắt camera trên Windows thì thu hồi mọi iPhone đã ghép. */
export function closeCameraPairings():void{cameraPairs.clear();cameraTokens.clear()}
export async function startScanSession(draft:unknown,host:unknown):Promise<ScanSessionInfo>{
  const draftId=scanId(draft)
  if(typeof host!=='string'||!scanHosts().includes(host))throw Error('Chọn địa chỉ Wi-Fi/LAN của máy này')
  await ensureServer(host)
  for(const [key,value] of pairs)if(value.expires<Date.now())pairs.delete(key)
  for(const [key,value] of tokens)if(value.expires<Date.now())tokens.delete(key)
  if(pairs.size+tokens.size>=8)throw Error('Đã có nhiều phiên chụp. Đóng các phiên cũ trước')
  const code=randomBytes(24).toString('hex'),expires=Date.now()+2*60000
  pairs.set(code,{draftId,scope:scanScope(rawDb()),expires,database:rawDb()})
  const url=origin+'/#pair='+code
  return {url,qr:await QRCode.toDataURL(url,{width:300,margin:2}),expiresAt:expires,certificatePath,fingerprint}
}
export function closeScanSessions(draft:string):void{
  for(const [key,value] of pairs)if(value.draftId===draft)pairs.delete(key)
  for(const [key,value] of tokens)if(value.draftId===draft)tokens.delete(key)
}
export async function stopScanService():Promise<void>{
  generation++;pairs.clear();tokens.clear();closeCameraPairings();origin=''
  const active=server;server=undefined
  if(active){active.closeAllConnections();await new Promise<void>(resolve=>active.close(()=>resolve()))}
  if(worker){const activeWorker=worker;worker=undefined;await activeWorker.terminate()}
  await Promise.all([...retiringWorkers].map(w=>w.terminate()));retiringWorkers.clear()
  await drainingTask
}
export function resumeScanJobs():void{
  const db=rawDb()
  db.prepare("UPDATE scan_jobs SET status='queued' WHERE status='processing'").run()
  // Dọn ảnh: tem đã bán / đã bỏ, hoặc tem cũ hơn 1 ngày chưa xử lý (đơn nháp bỏ dở). Ảnh cắt không còn lưu.
  db.prepare("UPDATE scan_jobs SET original_image=NULL,image=NULL,back_original=NULL,back_image=NULL WHERE (status IN ('committed','cancelled') OR (status NOT IN ('queued','awaiting_back') AND created_at<datetime('now','-1 day'))) AND (original_image IS NOT NULL OR image IS NOT NULL OR back_original IS NOT NULL OR back_image IS NOT NULL)").run()
  db.prepare("UPDATE scan_jobs SET image=NULL,back_image=NULL WHERE image IS NOT NULL OR back_image IS NOT NULL").run()
  wakeScanQueue()
}
