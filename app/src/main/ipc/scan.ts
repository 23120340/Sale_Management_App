import { ipcMain } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { randomUUID, X509Certificate } from 'node:crypto'
import sharp from 'sharp'
import { normalizeLabelImage } from '../scan/normalizeImage'
export { normalizeLabelImage } from '../scan/normalizeImage'
import { rawDb } from '../db'
import { getScanJobs, createScanJob, scanId, scanScope, labelFacts, scanVariant, matchLabel, selectScan, type ScanRow } from '../scan/store'
import { startScanSession, scanHosts, wakeScanQueue, closeScanSessions, recognizeFrame, releaseRecognitionCache } from '../scan/service'
import { ScanProofs } from '../scan/proofs'
import { mergeLabelSides, normalizeLabelFields } from '../../shared/scan'
import { isDatabaseMaintenanceActive } from '../lib/databaseMaintenance'
import { logActivity } from '../lib/activityLog'
import { recordInput } from '../lib/mutationValidation'
import { showOpenDialog, showSaveDialog } from '../lib/dialogs'
sharp.cache(false)
const proofs=new ScanProofs()
function frameBytes(value:unknown):Buffer {
  if(typeof value!=='string'||value.length>660000||!/^[/+a-zA-Z0-9=]+$/.test(value))throw Error('Khung quét không hợp lệ hoặc quá lớn')
  return Buffer.from(value,'base64')
}

export function registerScanLocal():void{
  ipcMain.handle('scan:chooseImages',async(_e,twoSides:unknown)=>{
    if(typeof twoSides!=='boolean')throw Error('Chọn một hoặc hai mặt tem')
    const choice=await showOpenDialog({title:twoSides?'Chọn đúng 2 ảnh của cùng một tem':'Chọn một ảnh tem',properties:['openFile',...(twoSides?['multiSelections' as const]:[])],filters:[{name:'Ảnh tem',extensions:['jpg','jpeg','png']}]})
    if(choice.canceled)return null
    if(choice.filePaths.length!==(twoSides?2:1))throw Error(twoSides?'Cần đúng hai ảnh của một món':'Chọn một ảnh tem')
    const images:string[]=[]
    for(const path of choice.filePaths){
      if((await stat(path)).size>8*1024*1024)throw Error('Ảnh phải dưới 8 MB')
      images.push(await normalizeLabelImage(await readFile(path)))
    }
    return {images,captureIds:images.map(()=>randomUUID())}
  })
  ipcMain.handle('scan:exportCertificate',async(_e,value:unknown)=>{
    if(typeof value!=='string'||value.length>16000)throw Error('Chứng chỉ không hợp lệ')
    const cert=Buffer.from(value,'base64');if(!new X509Certificate(cert).ca)throw Error('Chứng chỉ không phải CA của quầy')
    const choice=await showSaveDialog({defaultPath:'SaleManagementApp-Scan-CA.cer',filters:[{name:'Chứng chỉ công khai',extensions:['cer']}]})
    if(choice.canceled||!choice.filePath)return {ok:false}
    await writeFile(choice.filePath,cert);return {ok:true}
  })
}
export function registerScan():void{
  ipcMain.handle('scan:forgetProbes',(_e,data)=>{
    const p=recordInput(data);if(!Array.isArray(p.ids)||p.ids.length>64)throw Error('Danh sách lượt đọc không hợp lệ')
    proofs.forget(p.ids.map(scanId));if(p.release===true)releaseRecognitionCache();return {ok:true}
  })
  ipcMain.handle('scan:probe',async(_e,data)=>{
    const p=recordInput(data),draft=scanId(p.draftId),image=frameBytes(p.image),db=rawDb(),scope=scanScope(db)
    if(isDatabaseMaintenanceActive())throw Error('Dữ liệu đang cập nhật. Đợi một chút.')
    if(p.mode!==undefined&&!['full','front','back','front-full','back-full'].includes(p.mode as string))throw Error('Chế độ đọc tem không hợp lệ')
    const read=await recognizeFrame(image,null,p.mode as import('../scan/engine').RecognitionMode|undefined)
    if(isDatabaseMaintenanceActive()||db!==rawDb()||scope!==scanScope(db))throw Error('Dữ liệu đã đổi. Quét lại tem.')
    const fields=normalizeLabelFields({...read.fields,...labelFacts(db,read.fields)})
    const proofId=proofs.put(draft,scope,image,fields,read.engine)
    return {proofId,fields,engine:read.engine,candidates:matchLabel(db,fields)}
  })
  ipcMain.handle('scan:hosts',()=>scanHosts())
  ipcMain.handle('scan:pair',async(_e,data)=>{
    const p=recordInput(data),scope=rawDb().prepare("SELECT value FROM settings WHERE key='_draft_scope'").get() as {value:string}
    const result=await startScanSession(p.draftId,p.host)
    if(isDatabaseMaintenanceActive()||(rawDb().prepare("SELECT value FROM settings WHERE key='_draft_scope'").get() as {value:string}).value!==scope.value)throw Error('Dữ liệu quầy đã đổi, ghép lại phiên mới')
    return {...result,certificateData:(await readFile(result.certificatePath)).toString('base64')}
  })
  ipcMain.handle('scan:endSession',(_e,draft)=>{closeScanSessions(scanId(draft));return {ok:true}})
  ipcMain.handle('scan:list',(_e,draft)=>getScanJobs(rawDb(),draft))
  ipcMain.handle('scan:upload',(_e,data)=>{
    const p=recordInput(data),draft=scanId(p.draftId)
    if(!Array.isArray(p.images)||![1,2].includes(p.images.length)||!Array.isArray(p.captureIds)||p.captureIds.length!==p.images.length)throw Error('Chọn một hoặc hai mặt của cùng một tem')
    const images=p.images.map(frameBytes),captureIds=p.captureIds.map(scanId)
    const ids=rawDb().transaction(()=>{
      const ids=images.map((image,i)=>createScanJob(rawDb(),draft,captureIds[i],image,i===1?captureIds[0]:undefined,images.length))
      if(p.proofIds!=null){
        const existing=rawDb().prepare('SELECT fields_json FROM scan_jobs WHERE id=?').get(ids[0]) as {fields_json:string|null}
        if(!existing.fields_json){
          if(!Array.isArray(p.proofIds)||p.proofIds.length!==images.length)throw Error('Thiếu kết quả quét đã xác nhận')
          const readings=p.proofIds.map((id,i)=>proofs.get(scanId(id),draft,scanScope(rawDb()),images[i]))
          const fields=mergeLabelSides(readings.map(r=>r.fields))
          rawDb().prepare("UPDATE scan_jobs SET status='ready',fields_json=?,engine=?,error=NULL WHERE id=? AND status='queued'").run(JSON.stringify(fields),readings.map(r=>r.engine).join(' / '),ids[0])
        }
      }
      return ids
    })()
    if(Array.isArray(p.proofIds)){proofs.forget(p.proofIds.map(scanId));releaseRecognitionCache()}
    wakeScanQueue();return {id:ids[0]}
  })
  ipcMain.handle('scan:search',(_e,data)=>{
    const p=recordInput(data)
    if(typeof p.keyword!=='string'||p.keyword.length>160)throw Error('Nội dung tìm quá dài')
    const job=rawDb().prepare('SELECT fields_json FROM scan_jobs WHERE id=? AND draft_id=?').get(scanId(p.id),scanId(p.draftId)) as {fields_json:string|null}|undefined
    if(!job?.fields_json)throw Error('Chưa đọc được tem')
    const companyId=p.companyId==null?undefined:Number(p.companyId),labelPrice=p.labelPrice==null?undefined:Number(p.labelPrice)
    if(companyId!==undefined&&(!Number.isSafeInteger(companyId)||companyId<1))throw Error('Công ty không hợp lệ')
    if(labelPrice!==undefined&&(!Number.isSafeInteger(labelPrice)||labelPrice<0||labelPrice>1000000000))throw Error('Giá tem để lọc không hợp lệ')
    return matchLabel(rawDb(),JSON.parse(job.fields_json),p.keyword,{companyId,labelPrice})
  })
  ipcMain.handle('scan:images',async(_e,id,thumbnail=false)=>{
    if(typeof thumbnail!=='boolean')throw Error('Cỡ ảnh không hợp lệ')
    // Ảnh mặt trước, mặt sau đúng như đã chụp (còn đến khi bán xong hoặc bỏ tem).
    const r=rawDb().prepare('SELECT original_image,back_original FROM scan_jobs WHERE id=?').get(scanId(id)) as {original_image:Buffer|null;back_original:Buffer|null}|undefined
    const images=r?[r.original_image,r.back_original].filter((b):b is Buffer=>!!b):[]
    return Promise.all(images.map(async b=>'data:image/jpeg;base64,'+(thumbnail?await sharp(b,{limitInputPixels:20000000}).rotate().resize({width:320,height:320,fit:'inside',withoutEnlargement:true}).jpeg({quality:70}).toBuffer():b).toString('base64')))
  })
  ipcMain.handle('scan:invoiceEvidence',(_e,id)=>{
    if(!Number.isSafeInteger(id)||id<1)throw Error('Hóa đơn không hợp lệ')
    return (rawDb().prepare('SELECT j.id,j.fields_json,j.invoice_code,COALESCE(l.quantity,1) quantity,CASE WHEN j.back_hash IS NULL THEN 1 ELSE 2 END sides FROM scan_jobs j LEFT JOIN scan_invoice_links l ON l.job_id=j.id WHERE j.invoice_id=? ORDER BY j.rowid LIMIT 500').all(id) as {id:string;fields_json:string|null;invoice_code:string;sides:number;quantity:number}[])
      .map(row=>({id:row.id,fields:row.fields_json?JSON.parse(row.fields_json):null,invoiceCode:row.invoice_code,sides:row.sides,quantity:row.quantity}))
  })
  ipcMain.handle('scan:select',(_e,data)=>rawDb().transaction(()=>{
    const p=recordInput(data)
    const result=selectScan(rawDb(),p as unknown as Parameters<typeof selectScan>[1])
    logActivity(rawDb(),{entityType:'system',entityId:null,entityName:String(p.id),action:'update',note:`Tem: xác nhận biến thể ${result.variantId}; nhớ mã: ${p.remember===true?'có':'không'}`})
    return result
  })())
  ipcMain.handle('scan:cancel',(_e,data)=>{
    const p=recordInput(data)
    const r=rawDb().prepare("UPDATE scan_jobs SET status='cancelled',selected_variant=NULL,selected_snapshot=NULL,original_image=NULL,image=NULL,back_original=NULL,back_image=NULL WHERE id=? AND draft_id=? AND status NOT IN ('committed','processing','accepted')").run(scanId(p.id),scanId(p.draftId))
    if(!r.changes)throw Error('Ảnh đang xử lý, nằm trong giỏ hoặc đã bán; bỏ khỏi giỏ trước hoặc đợi đọc xong')
    return {ok:true}
  })
  ipcMain.handle('scan:retry',(_e,data)=>{
    const p=recordInput(data)
    const r=rawDb().prepare("UPDATE scan_jobs SET status='queued',error=NULL WHERE id=? AND draft_id=? AND status='failed' AND original_image IS NOT NULL").run(scanId(p.id),scanId(p.draftId))
    if(!r.changes)throw Error('Chỉ đọc lại được tem bị lỗi còn ảnh gốc. Bỏ tem và chụp lại nếu ảnh không còn.')
    wakeScanQueue();return {ok:true}
  })
}
