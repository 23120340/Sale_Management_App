import type Database from 'better-sqlite3'
import { finiteNumber, integerValue, recordInput, textValue } from './mutationValidation'
import { resyncTrongInventory } from './lens'
import { logActivity } from './activityLog'
import { createHash } from 'node:crypto'

export const STOCK_CHECK_SCHEMA = `
CREATE TABLE IF NOT EXISTS stock_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, client_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), note TEXT NOT NULL, applied INTEGER NOT NULL DEFAULT 0, request_hash TEXT
);
CREATE TABLE IF NOT EXISTS stock_check_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, check_id INTEGER NOT NULL REFERENCES stock_checks(id),
  source TEXT NOT NULL CHECK(source IN ('inventory','lens')), source_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id), product_name TEXT NOT NULL, sku TEXT,
  degree TEXT, expected_quantity INTEGER NOT NULL, actual_quantity INTEGER NOT NULL, difference INTEGER NOT NULL,
  UNIQUE(check_id,source,source_id)
);`

export function ensureStockCheckSchema(db: Database.Database): void {
  db.exec(STOCK_CHECK_SCHEMA)
  if(!(db.pragma('table_info(stock_checks)') as {name:string}[]).some(column => column.name==='request_hash'))db.exec('ALTER TABLE stock_checks ADD COLUMN request_hash TEXT')
}

export interface StockCheckItem {
  source: 'inventory' | 'lens'; sourceId: number; productId: number; name: string; sku: string | null
  supplier: string | null; category: string | null; degree: string | null; quantity: number; noDegree: number
}

export function stockCheckItems(db: Database.Database): StockCheckItem[] {
  return db.prepare(`SELECT 'inventory' source,v.id sourceId,p.id productId,p.name,v.sku,s.name supplier,c.group_name category,
    NULL degree,i.quantity,CASE WHEN c.group_name='Tròng' THEN 1 ELSE 0 END noDegree
    FROM inventory i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id
    LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN suppliers s ON s.id=p.supplier_id
    WHERE p.status<>'inactive' AND NOT EXISTS(SELECT 1 FROM lens_stock ls WHERE ls.product_id=p.id)
    UNION ALL SELECT 'lens',ls.id,p.id,p.name,p.sku,s.name,c.group_name,
    'SPH '||ls.sph||' / CYL '||ls.cyl||CASE WHEN ls.add_power<>'' THEN ' / ADD '||ls.add_power ELSE '' END||CASE WHEN ls.eye<>'' THEN ' / Mắt '||ls.eye ELSE '' END,
    ls.quantity,0 FROM lens_stock ls JOIN products p ON p.id=ls.product_id
    LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN suppliers s ON s.id=p.supplier_id
    WHERE p.status<>'inactive' ORDER BY productId,sourceId`).all() as StockCheckItem[]
}

export function saveStockCheck(db: Database.Database, value: unknown): { id: number; applied: boolean; duplicate?: boolean } {
  const input = recordInput(value, 'Phiếu kiểm hàng')
  const key = textValue(input.clientKey, 'Mã lần kiểm hàng', true)!
  if (!/^[a-zA-Z0-9-]{12,80}$/.test(key)) throw new Error('Mã lần kiểm hàng không hợp lệ')
  if (typeof input.apply !== 'boolean') throw new Error('Chọn lưu đối chiếu hoặc áp dụng tồn thực tế')
  const note = textValue(input.note, 'Lý do/ghi chú kiểm hàng', true)!
  if (note.length < 3 || note.length > 2000) throw new Error('Ghi chú kiểm hàng cần từ 3 đến 2.000 ký tự')
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 5000) throw new Error('Chọn từ 1 đến 5.000 dòng đã đếm thực tế')
  return db.transaction(() => {
    ensureStockCheckSchema(db)
    const requestHash=createHash('sha256').update(JSON.stringify({note,apply:input.apply,lines:input.lines})).digest('hex')
    const previous = db.prepare('SELECT id,applied,request_hash FROM stock_checks WHERE client_key=?').get(key) as { id: number; applied: number; request_hash: string | null } | undefined
    if (previous) {
      if(previous.request_hash!==requestHash)throw new Error('Mã lần kiểm này đã được lưu với nội dung khác; hãy mở phiếu cũ để đối chiếu')
      return { id: previous.id, applied: !!previous.applied, duplicate: true }
    }
    const items = new Map(stockCheckItems(db).map(row => [`${row.source}:${row.sourceId}`, row]))
    const seen = new Set<string>()
    const lines = (input.lines as unknown[]).map(value => {
      const row = recordInput(value), source = row.source, id = integerValue(row.sourceId, 'ID dòng tồn', 1)
      if (source !== 'inventory' && source !== 'lens') throw new Error('Nguồn tồn không hợp lệ')
      const rowKey = `${source}:${id}`, item = items.get(rowKey)
      if (!item || seen.has(rowKey)) throw new Error('Dòng tồn không còn tồn tại, đổi loại hoặc bị lặp; hãy tải lại')
      seen.add(rowKey)
      const expected = integerValue(row.expectedQuantity, 'Tồn đã tải', -10000000)
      const actual = integerValue(row.actualQuantity, 'Số đếm thực tế')
      if (actual > 10000000) throw new Error('Số đếm thực tế tối đa 10.000.000')
      if (integerValue(item.quantity, 'Tồn hiện tại', -10000000) !== expected) throw new Error(`Tồn ${item.name} vừa thay đổi (${expected} → ${item.quantity}); hãy tải lại và đếm lại`)
      return { ...item, actual, difference: actual - expected }
    })
    const id = Number(db.prepare('INSERT INTO stock_checks(client_key,note,applied,request_hash) VALUES (?,?,?,?)').run(key,note,input.apply ? 1 : 0,requestHash).lastInsertRowid)
    const insert = db.prepare(`INSERT INTO stock_check_lines(check_id,source,source_id,product_id,product_name,sku,degree,expected_quantity,actual_quantity,difference) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    const lensProducts = new Set<number>()
    for (const line of lines) {
      insert.run(id,line.source,line.sourceId,line.productId,line.name,line.sku,line.degree,line.quantity,line.actual,line.difference)
      if (input.apply && line.difference) {
        const product = db.prepare('SELECT cost_price,sale_price FROM products WHERE id=?').get(line.productId) as { cost_price: number; sale_price: number }
        finiteNumber(line.actual * finiteNumber(product.cost_price,'Giá vốn'),'Giá trị tồn sau kiểm hàng')
        finiteNumber(line.actual * finiteNumber(product.sale_price,'Giá bán'),'Giá trị bán sau kiểm hàng')
        if (line.source === 'lens') { db.prepare('UPDATE lens_stock SET quantity=? WHERE id=?').run(line.actual,line.sourceId); lensProducts.add(line.productId) }
        else db.prepare('UPDATE inventory SET quantity=? WHERE variant_id=?').run(line.actual,line.sourceId)
        logActivity(db,{ entityType:'inventory',entityId:line.productId,entityName:line.name,action:'adjust',field:line.degree || 'quantity',oldValue:line.quantity,newValue:line.actual,note:`Kiểm hàng #${id}: ${note}${line.noDegree ? ' (đếm tổng tròng cũ chưa có ma trận độ)' : ''}` })
      }
    }
    for (const productId of lensProducts) resyncTrongInventory(db,productId)
    logActivity(db,{ entityType:'stock_check',entityId:id,entityName:`Kiểm hàng #${id}`,action:'create',note:`${note}; ${lines.length} dòng; ${input.apply ? 'đã áp dụng tồn thực tế' : 'chỉ lưu đối chiếu, chưa đổi tồn'}` })
    return { id, applied: input.apply as boolean }
  })()
}
