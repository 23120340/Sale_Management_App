import { createHash } from 'node:crypto'
import type Database from 'better-sqlite3'

export const RECONCILIATION_SCHEMA = `CREATE TABLE IF NOT EXISTS import_records (
 namespace TEXT NOT NULL, record_key TEXT NOT NULL, kind TEXT NOT NULL, content_hash TEXT NOT NULL,
 payload_json TEXT NOT NULL,target_json TEXT NOT NULL,snapshot_at TEXT,
 updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),PRIMARY KEY(namespace,record_key)
);`
export type ImportStrategy = 'sync' | 'append'
export interface ReconciliationRow { kind: string; sheet: string; row: number; status: 'new' | 'old' | 'update' | 'conflict'; reason: string; identity: string; interpreted?:string; before?: number; after?: number }
interface Previous { content_hash: string; payload_json: string; target_json: string; snapshot_at: string | null }
interface Ticket { key: string; hash: string; payload: Record<string, unknown>; previous?: Previous; report: ReconciliationRow }
export const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex')

/** Each source row has a stable business identity. Dates never replace product/document identity. */
export class ImportReconciliation {
  rows: ReconciliationRow[] = []
  private occurrences = new Map<string,number>()
  private claimed = new Set<number>()
  private existingProducts: Set<number>
  private initialEvents: {record_key:string;kind:string;payload_json:string}[]
  private observedKeys=new Set<string>()
  private newEvents: Ticket[]=[]
  private legacyAmbiguities: {ticket:Ticket;ids:number[]}[]=[]
  constructor(private db: Database.Database,readonly namespace: string,readonly strategy: ImportStrategy,readonly snapshotAt: string | null,readonly confirmBaseline: boolean) {
    db.exec(RECONCILIATION_SCHEMA)
    this.existingProducts=new Set((db.prepare('SELECT id FROM products').all() as {id:number}[]).map(row=>row.id))
    this.initialEvents=db.prepare("SELECT record_key,kind,payload_json FROM import_records WHERE namespace=? AND kind IN ('customers','xuat-gong','xuat-trong')").all(namespace) as typeof this.initialEvents
  }
  hadProduct(id: number): boolean {return this.existingProducts.has(id)}
  begin(kind: string,identity: unknown,payload: Record<string,unknown>,source: { sheet: string; row: number },repeat = false): Ticket {
    const base = digest([kind,identity]), occurrence = (this.occurrences.get(base) ?? 0)+1
    this.occurrences.set(base,occurrence)
    const key = repeat ? `${base}:${occurrence}` : base
    this.observedKeys.add(key)
    const previous = this.db.prepare('SELECT * FROM import_records WHERE namespace=? AND record_key=?').get(this.namespace,key) as Previous | undefined
    if(previous){const target=JSON.parse(previous.target_json) as {invoiceId?:number};if(target.invoiceId)this.claimed.add(target.invoiceId)}
    const hash = digest(payload)
    const report: ReconciliationRow = { kind,...source,status:!previous ? 'new' : previous.content_hash===hash ? 'old' : 'conflict',reason:!previous ? 'Chưa có dòng nguồn này' : previous.content_hash===hash ? 'Đã có, giữ nguyên' : 'Cùng mã/ngày nhưng nội dung đã thay đổi; cần đối chiếu',identity:JSON.stringify(identity) }
    report.interpreted=JSON.stringify(payload).slice(0,2000)
    this.rows.push(report)
    const ticket={ key,hash,payload,previous,report }
    if(!previous && ['customers','xuat-gong','xuat-trong'].includes(kind))this.newEvents.push(ticket)
    return ticket
  }
  conflict(ticket: Ticket,reason: string): void { ticket.report.status='conflict';ticket.report.reason=reason }
  claimLegacy(ids: number[]): number | undefined { const id=ids.find(id => !this.claimed.has(id));if(id)this.claimed.add(id);return id }
  watchLegacy(ticket: Ticket,ids: number[]): void {this.legacyAmbiguities.push({ticket,ids})}
  finalize(): void {
    const signature=(kind:string,p:Record<string,unknown>):string=>digest(kind==='customers' ? [p.name,p.phone,p.sku,p.productName] : kind==='xuat-gong' ? [p.company,p.brand,p.material,p.sku ?? null] : [p.name])
    for(const {ticket,ids} of this.legacyAmbiguities)if(ticket.report.status==='new' && !ticket.payload.document && ids.some(id=>!this.claimed.has(id)))this.conflict(ticket,'Có chứng từ cũ cùng người/mã hàng nhưng chưa khớp ngày hoặc nội dung. Cần mã giao dịch hoặc đối chiếu; không tự nạp thành giao dịch mới.')
    const missingSignatures=new Set(this.initialEvents.filter(old=>!this.observedKeys.has(old.record_key)).map(old=>digest([old.kind,signature(old.kind,JSON.parse(old.payload_json))])))
    for(const ticket of this.newEvents){
      if(ticket.report.status!=='new' || ticket.payload.document)continue
      const similar=missingSignatures.has(digest([ticket.report.kind,signature(ticket.report.kind,ticket.payload)]))
      if(similar)this.conflict(ticket,'Dòng giống người/mã cũ nhưng ngày/nội dung đổi và dòng cũ không còn trong file. Cần xác định chỉnh dòng cũ hay phát sinh mới; thêm mã giao dịch nguồn nếu là giao dịch mới.')
    }
  }
  old(ticket: Ticket,reason: string,target: Record<string,unknown>): void { ticket.report.status='old';ticket.report.reason=reason;this.finish(ticket,target) }
  snapshot(ticket: Ticket,current: number,incoming: number,exists: boolean): number | null {
    const t=ticket.report
    if (!this.snapshotAt) { this.conflict(ticket,'Cần thời điểm chốt tồn của file để đối chiếu cũ/mới');return null }
    if (ticket.previous?.snapshot_at && this.snapshotAt<ticket.previous.snapshot_at) { this.conflict(ticket,'File có thời điểm chốt tồn cũ hơn lần đã nhập; không ghi đè tồn');return null }
    const oldPayload=ticket.previous ? JSON.parse(ticket.previous.payload_json) as Record<string,unknown> : null
    if (oldPayload && digest({...oldPayload,quantity:0})!==digest({...ticket.payload,quantity:0})) { this.conflict(ticket,'Thông tin mã/loại/giá của hàng đã thay đổi; cần sửa hoặc xác nhận hồ sơ trước');return null }
    if (oldPayload && Number(oldPayload.quantity)===incoming) { t.status='old';t.reason='Số tồn nguồn không đổi; giữ các phát sinh trong app';t.before=current;t.after=current;return current }
    if(exists && !oldPayload && current===incoming){t.status='old';t.reason='Mã hàng và số tồn khớp; ghi nhận mốc nguồn, không cộng tồn';t.before=current;t.after=current;return current}
    if ((exists || oldPayload) && this.strategy==='append') { this.conflict(ticket,'Đây là số tồn tổng hợp của mã đã có, không phải lần nhập mới. Dùng Nạp lại/đối chiếu toàn bộ; không cộng số tồn lần nữa.');return null }
    if (exists && !oldPayload && current!==incoming && !this.confirmBaseline) { this.conflict(ticket,`Chưa có mốc nguồn: tồn app ${current}, file ${incoming}. Cần xác nhận file là số tồn kiểm kê ban đầu.`);return null }
    if (oldPayload && ticket.previous?.snapshot_at===this.snapshotAt && !this.confirmBaseline) { this.conflict(ticket,'Cùng thời điểm chốt nhưng số tồn thay đổi; cần xác nhận lại mốc kiểm kê.');return null }
    const next=oldPayload ? current+incoming-Number(oldPayload.quantity) : incoming
    if (!Number.isSafeInteger(next) || next<0 || next>10000000) { this.conflict(ticket,`Chênh lệch nguồn làm tồn thành ${next}; cần kiểm hàng thực tế`);return null }
    t.status=exists ? 'update' : 'new';t.reason=oldPayload ? 'Áp dụng phần chênh của nguồn; giữ phát sinh độc lập trong app' : exists ? 'Thiết lập mốc kiểm kê ban đầu từ file đã xác nhận' : 'Mã mới, ghi nhận tồn đầu';t.before=current;t.after=next
    return next
  }
  finish(ticket: Ticket,target: Record<string,unknown>): void {
    if (ticket.report.status==='conflict')return
    if(typeof target.invoiceId==='number')this.claimed.add(target.invoiceId)
    this.db.prepare(`INSERT INTO import_records(namespace,record_key,kind,content_hash,payload_json,target_json,snapshot_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(namespace,record_key) DO UPDATE SET content_hash=excluded.content_hash,payload_json=excluded.payload_json,target_json=excluded.target_json,
      snapshot_at=excluded.snapshot_at,updated_at=datetime('now','localtime')`).run(this.namespace,ticket.key,ticket.report.kind,ticket.hash,JSON.stringify(ticket.payload),JSON.stringify(target),this.snapshotAt)
  }
  summary(): Record<'new'|'old'|'update'|'conflict',number> {
    return this.rows.reduce((sum,row) => {sum[row.status]++;return sum},{new:0,old:0,update:0,conflict:0})
  }
}
