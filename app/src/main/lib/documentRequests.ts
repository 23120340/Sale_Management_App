import type Database from 'better-sqlite3'
import { createHash } from 'node:crypto'

export const DOCUMENT_REQUEST_SCHEMA=`CREATE TABLE IF NOT EXISTS document_requests(
 request_key TEXT PRIMARY KEY,kind TEXT NOT NULL,payload_hash TEXT NOT NULL,target_id INTEGER NOT NULL,result_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT(datetime('now','localtime'))
);`
const stable=(value:unknown):unknown=>Array.isArray(value)?value.map(stable):value && typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,stable(item)])):value
export function documentRequest(db:Database.Database,kind:'sale'|'stock-in',payload:Record<string,unknown>):{key:string;hash:string;previous?:Record<string,unknown>}|null {
  if(payload.requestKey==null)return null
  if(typeof payload.requestKey!=='string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(payload.requestKey))throw Error('Mã yêu cầu lưu không hợp lệ')
  const data={...payload};delete data.requestKey
  const json=JSON.stringify(stable(data));if(json.length>2000000)throw Error('Nội dung chứng từ quá lớn')
  const hash=createHash('sha256').update(json).digest('hex')
  db.exec(DOCUMENT_REQUEST_SCHEMA)
  const previous=db.prepare('SELECT * FROM document_requests WHERE request_key=?').get(payload.requestKey) as {kind:string;payload_hash:string;target_id:number;result_json:string}|undefined
  if(previous){
    if(previous.kind!==kind || previous.payload_hash!==hash)throw Error('Lần lưu này đã được ghi nhận với nội dung khác. Kiểm tra lịch sử chứng từ trước khi tạo yêu cầu mới.')
    if(!db.prepare(`SELECT 1 FROM ${kind==='sale'?'invoices':'stock_in'} WHERE id=?`).get(previous.target_id))throw Error('Chứng từ của lần lưu này đã bị hủy/xóa; không tự tạo lại từ nháp cũ')
    return {key:payload.requestKey,hash,previous:JSON.parse(previous.result_json)}
  }
  return {key:payload.requestKey,hash}
}
export function finishDocumentRequest(db:Database.Database,kind:'sale'|'stock-in',request:ReturnType<typeof documentRequest>,result:{id:number}):void {
  if(request)db.prepare('INSERT INTO document_requests(request_key,kind,payload_hash,target_id,result_json) VALUES(?,?,?,?,?)').run(request.key,kind,request.hash,result.id,JSON.stringify(result))
}
