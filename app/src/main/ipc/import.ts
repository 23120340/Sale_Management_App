import { ipcMain } from 'electron'
import * as XLSX from 'xlsx'
import { createHash, randomUUID } from 'node:crypto'
import Database from 'better-sqlite3'
import { open, realpath } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { rawDb as liveDb } from '../db'
import { createDatabaseBackup } from '../lib/backup'
import { resyncTrongInventory, setLensStockQuantity } from '../lib/lens'
import { parsePrescription } from '../lib/prescriptions'
import { importDate, importHeaderMatches, importKey, importMoney, importPhone, importQuantity, pickImportValue } from '../lib/importValidation'
import { validateWorkbookBuffer } from '../lib/workbookInput'
import { withDatabaseMaintenance } from '../lib/databaseMaintenance'
import { normalizePowerInput } from '../../shared/lensPower'
import { normalizePhone } from '../lib/customerData'
import { finiteNumber, integerValue } from '../lib/mutationValidation'
import { normalizeOpticalType } from '../../shared/opticalTypes'
import { productAlias, productPowerAlias } from '../lib/productAliases'
import { digest, ImportReconciliation, type ImportStrategy } from '../lib/importReconciliation'
import { applyCellEdits, correctionGrid, validateCellEdits, cellText, type CellEdit } from '../lib/workbookCorrections'
import { showOpenDialog } from '../lib/dialogs'

let stagedDb: Database.Database | null = null
let reconciliation: ImportReconciliation | null = null
const rawDb = (): Database.Database => stagedDb ?? liveDb()
const sourceOf = (record: Record<string,unknown>): { sheet: string; row: number } => rowSources.get(record) ?? { sheet:'',row:0 }

function eventTicket(kind: string,identity: unknown,payload: Record<string,unknown>,rec: Record<string,unknown>,legacy: number[] = [],similarLegacy: number[] = []): ReturnType<ImportReconciliation['begin']> | null {
  if (!reconciliation) return null
  const ticket=reconciliation.begin(kind,identity,payload,sourceOf(rec),true)
  if (ticket.report.status==='old' || ticket.report.status==='conflict') return ticket
  const date=payload.date as string | null
  const today=new Date(), localToday=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10)
  if (date && date>localToday) {reconciliation.conflict(ticket,'Ngày giao dịch sau ngày hiện tại; kiểm tra ngày gốc trước khi nhập');return ticket}
  const previousId=reconciliation.claimLegacy(legacy)
  if (previousId) {reconciliation.old(ticket,'Khớp chứng từ lịch sử đang có theo nguồn, ngày, người/mã hàng và số tiền; không tạo lại',{invoiceId:previousId});return ticket}
  reconciliation.watchLegacy(ticket,similarLegacy)
  if (!date && payload.hasSale) reconciliation.conflict(ticket,'Dòng bán thiếu ngày và chưa có mã giao dịch nguồn ổn định; chưa thể phân biệt cũ/mới')
  return ticket
}
const skipTicket = (ticket: ReturnType<ImportReconciliation['begin']> | null): boolean => !!ticket && (ticket.report.status==='old' || ticket.report.status==='conflict')

/* ------------------------------- helpers ------------------------------- */

function noAccent(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

function cleanStr(v: unknown): string | null {
  if (v == null) return null
  if (!['string', 'number', 'boolean'].includes(typeof v)) throw new Error('Ô dữ liệu phải là chữ hoặc số')
  const s = String(v).normalize('NFC').trim().replace(/\s+/g, ' ')
  if (s.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)) throw new Error('Ô dữ liệu quá dài hoặc chứa ký tự điều khiển')
  return s === '' ? null : s
}

const cleanNum = importMoney
const cleanPhone = importPhone
const toISODate = importDate
const worksheetNames = new WeakMap<XLSX.WorkSheet, string>()
const rowSources = new WeakMap<Record<string, unknown>, { sheet: string; row: number }>()
let activeSource = ''
let activeRow: {sheet:string;row:number}|undefined
let importBatch: { key: string; fileName: string; fileHash: string; recordedRows: Set<string> } | null = null

function readRecords(ws: XLSX.WorkSheet): Record<string, unknown>[] {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true, raw: true })
  const KEYWORDS = ['thuong hieu', 'ma', 'so luong', 'ten khach', 'sdt', 'ten san pham', 'ten trong', 'thanh tien', 'cong ty', 'chat lieu', 'ton cuoi', 'ton kho', 'don gia', 'gia nhap', 'gia ban', 'ngay']
  let headerRow = 0
  let best = 0
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const cells = (matrix[i] || []).map((c) => importKey(String(c ?? '')))
    const score = KEYWORDS.filter((k) => cells.some((cell) => importHeaderMatches(cell, [k]))).length
    if (score > best) {
      best = score
      headerRow = i
    }
  }
  if (!best) throw new Error(`Sheet ${worksheetNames.get(ws) ?? ''} không có tiêu đề cột được nhận diện`)
  const headers = (matrix[headerRow] || []).map((c) => String(c ?? '').trim())
  const seenHeaders = new Set<string>()
  for (const header of headers.filter(Boolean)) {
    const key = importKey(header)
    if (seenHeaders.has(key) || ['__proto__', 'constructor', 'prototype'].includes(header)) throw new Error(`Tiêu đề cột bị trùng/không hợp lệ: ${header}`)
    seenHeaders.add(key)
  }
  const records: Record<string, unknown>[] = []
  for (let i = headerRow + 1; i < matrix.length; i++) {
    const row = matrix[i] || []
    const obj: Record<string, unknown> = Object.create(null)
    let hasData = false
    headers.forEach((h, idx) => {
      if (!h) return
      obj[h] = row[idx] ?? null
      if (row[idx] != null && String(row[idx]).trim() !== '') hasData = true
    })
    if (hasData) {
      const source = { sheet: worksheetNames.get(ws) ?? '', row: i + 1 }
      rowSources.set(obj, source)
      if (importBatch) {
        const key = `${source.sheet}:${source.row}`
        if (!importBatch.recordedRows.has(key)) {
          rawDb().prepare('INSERT INTO import_row_sources (batch_key, sheet, row_number, raw_json) VALUES (?,?,?,?)')
            .run(importBatch.key, source.sheet, source.row, JSON.stringify(obj))
          importBatch.recordedRows.add(key)
        }
      }
      records.push(obj)
    }
  }
  return records
}

function pick(rec: Record<string, unknown>, keywords: string[], exclude: string[] = []): unknown {
  void exclude // retained call shape; matching now uses exact aliases, not substring exclusions
  const source = rowSources.get(rec)
  activeSource = source ? `Sheet ${source.sheet}, dòng ${source.row}: ` : ''
  activeRow=source
  return pickImportValue(rec, keywords)
}

function sourceNote(record: Record<string, unknown>): string {
  const source = rowSources.get(record)
  return importBatch && source ? `[Nguồn Excel: ${importBatch.fileName}; ${source.sheet}; dòng ${source.row}; SHA256 ${importBatch.fileHash}]` : ''
}

/* --------------------------- upsert utilities -------------------------- */

/** Khóa so khớp công ty: bỏ dấu, bỏ "công ty", bỏ khoảng trắng & ký tự lạ → gộp biến thể chính tả/hoa thường. */
function normName(s: string): string {
  return s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi')
}

function makeUpserts(db = rawDb()) {
  const insSupplier = db.prepare('INSERT INTO suppliers (name, is_official) VALUES (?, ?)')
  const setOfficial = db.prepare('UPDATE suppliers SET is_official = 1 WHERE id = ?')
  const getBrand = db.prepare('SELECT id FROM brands WHERE name = ? COLLATE NOCASE AND IFNULL(supplier_id,0)=IFNULL(?,0)')
  const insBrand = db.prepare('INSERT INTO brands (name, supplier_id) VALUES (?, ?)')
  const getCategory = db.prepare('SELECT id, group_name FROM categories WHERE name = ? COLLATE NOCASE AND IFNULL(group_name,\'\')=IFNULL(?,\'\')')
  const insCategory = db.prepare('INSERT INTO categories (name, group_name) VALUES (?, ?)')
  const setCatGroup = db.prepare("UPDATE categories SET group_name = ? WHERE id = ? AND (group_name IS NULL OR group_name = '')")

  // Cache công ty theo tên chuẩn hóa để gộp biến thể chính tả/hoa thường
  const supCache = new Map<string, { id: number; official: number }>()
  for (const r of db.prepare('SELECT id, name, is_official FROM suppliers').all() as { id: number; name: string; is_official: number }[]) {
    const key = normName(r.name)
    if (supCache.has(key)) throw new Error(`Nhà cung cấp trùng tên ${r.name}; cần xử lý trùng trước khi nhập`)
    supCache.set(key, { id: r.id, official: r.is_official })
  }

  return {
    /** Tìm/ tạo công ty. createIfMissing=false → chỉ khớp công ty đã có (dùng cho danh bạ để tránh tạo công ty rác). */
    supplier(name: string | null, official: boolean, createIfMissing = true): number | null {
      if (!name) return null
      const key = normName(name)
      if (!key) return null
      const hit = supCache.get(key)
      if (hit) {
        if (official && !hit.official) {
          setOfficial.run(hit.id)
          hit.official = 1
        }
        return hit.id
      }
      if (!createIfMissing) return null
      const id = Number(insSupplier.run(name, official ? 1 : 0).lastInsertRowid)
      supCache.set(key, { id, official: official ? 1 : 0 })
      return id
    },
    brand(name: string | null, supplierId: number | null): number | null {
      if (!name) return null
      const type=normalizeOpticalType(name)
      if((db.prepare('SELECT name FROM categories').all() as {name:string}[]).some(category=>normName(category.name)===normName(type)))return null
      const matches = getBrand.all(name, supplierId) as { id: number }[]
      if (matches.length > 1) throw new Error(`Thương hiệu ${name} có nhiều hồ sơ tại cùng nhà cung cấp`)
      if (matches[0]) return matches[0].id
      return Number(insBrand.run(name, supplierId).lastInsertRowid)
    },
    category(name: string | null, group?: string | null): number | null {
      if (!name) return null
      const matches = getCategory.all(name, group ?? null) as { id: number; group_name: string | null }[]
      if (matches.length > 1) throw new Error(`Danh mục ${name} có nhiều hồ sơ cùng nhóm`)
      const row = matches[0]
      if (row) {
        if (group) setCatGroup.run(group, row.id)
        return row.id
      }
      return Number(insCategory.run(name, group ?? null).lastInsertRowid)
    }
  }
}

/** Suy ra nhóm danh mục (Gọng / Tròng / Kính mát / Khác) từ tên loại/chất liệu. */
function groupOf(name: string | null): string {
  const n = noAccent(name ?? '')
  if (n.includes('trong')) return 'Tròng'
  if (n.includes('kinh mat') || n.includes('mat')) return 'Kính mát'
  if (n.includes('gong')) return 'Gọng'
  return 'Khác'
}

/* ------------------------------ importers ------------------------------ */

interface SheetResult {
  sheet: string
  action: string
  imported: number
  updated: number
  skipped: number
}

function importProducts(
  records: Record<string, unknown>[],
  opts: { forceCompany?: string; defaultCompany?: string; official: boolean }
): { imported: number; updated: number; skipped: number } {
  const db = rawDb()
  const up = makeUpserts(db)
  const res = { imported: 0, updated: 0, skipped: 0 }

  const findProduct = db.prepare(
    'SELECT id,cost_price,sale_price FROM products WHERE sku = ? AND IFNULL(brand_id,0) = IFNULL(?,0) AND IFNULL(supplier_id,0) = IFNULL(?,0)'
  )
  const firstVariant = db.prepare('SELECT v.id,i.quantity FROM variants v LEFT JOIN inventory i ON i.variant_id=v.id WHERE v.product_id = ? ORDER BY v.id')
  const insProduct = db.prepare(
    `INSERT INTO products (sku,name,brand_id,category_id,supplier_id,material,gender,cost_price,sale_price)
     VALUES (@sku,@name,@brandId,@categoryId,@supplierId,@material,@gender,@costPrice,@salePrice)`
  )
  const insVariant = db.prepare('INSERT INTO variants (product_id, sku) VALUES (?, ?)')
  const insInventory = db.prepare('INSERT INTO inventory (variant_id, quantity) VALUES (?, ?)')
  const setInventory = db.prepare('UPDATE inventory SET quantity = ? WHERE variant_id = ?')
  const grouped = new Map<string,{ rec: Record<string,unknown>; supplierName: string | null; brandName: string | null; material: string | null; fullName: string | null; gender: string | null; qty: number; cost: number; sale: number; sku: string }>()
  const categoryNames = new Set((db.prepare('SELECT name FROM categories').all() as {name:string}[]).map(c => c.name))

  for (const rec of records) {
    // Công ty: ưu tiên ép theo sheet (công ty chính), rồi cột, rồi mặc định
    const supplierName = opts.forceCompany || cleanStr(pick(rec, ['cong ty'], ['san pham'])) || opts.defaultCompany || null
    let brandName = cleanStr(pick(rec, ['thuong hieu']))
    // Chất liệu/loại: định dạng mới dùng "Tên sản phẩm" hoặc "Loại"
    const rawMaterial = cleanStr(pick(rec, ['chat lieu', 'loai'])) || cleanStr(pick(rec, ['ten san pham'], ['2']))
    let material = rawMaterial ? normalizeOpticalType(rawMaterial) : null
    if (brandName && categoryNames.has(normalizeOpticalType(brandName))) { material ||= normalizeOpticalType(brandName);brandName=null }
    const fullName = cleanStr(pick(rec, ['ten '], ['san pham', 'thuong', 'khach', 'column']))
    const gender = cleanStr(pick(rec, ['nam/nu', 'nam nu', 'gioi']))
    const qty = importQuantity(pick(rec, ['so luong', 'sl']))
    const cost = cleanNum(pick(rec, ['gia nhap']))
    const sale = cleanNum(pick(rec, ['don gia', 'gia ban', 'gia'], ['nhap', 'thanh', 'column', 'ncc']))
    finiteNumber(qty * cost, 'Giá trị tồn theo giá vốn'); finiteNumber(qty * sale, 'Giá trị tồn theo giá bán')
    if (qty && groupOf(material) === 'Tròng') throw new Error('Tồn tròng cần nhập bằng loại Kho tròng và số độ; không nhập vào Kho gọng')

    if (!brandName && !material && !fullName) {
      res.skipped++
      continue
    }
    // Mã gộp theo thương hiệu + chất liệu + giá (định dạng tổng hợp mới không có SKU riêng)
    const sku =
      cleanStr(pick(rec, ['ma'], ['ncc', 'ten', 'nam', 'column'])) ||
      [fullName, brandName, material, sale || ''].filter(Boolean).join('|')
    const key=digest([supplierName,sku])
    const previous=grouped.get(key)
    if (previous) {
      if (digest([previous.brandName,previous.material,previous.gender,previous.cost,previous.sale])!==digest([brandName,material,gender,cost,sale])) throw new Error(`Cùng mã ${sku} có nhiều loại/giá trong một file; cần phân biệt mã mẫu`)
      previous.qty=integerValue(previous.qty+qty,'Tổng tồn nguồn')
    } else grouped.set(key,{rec,supplierName,brandName,material,fullName,gender,qty,cost,sale,sku})
  }
  type ParsedProduct=NonNullable<ReturnType<typeof grouped.get>>
  type ExistingProduct={id:number;cost_price:number;sale_price:number;sku:string|null;brand_id:number|null;category_id:number|null}
  const resolved=new Map<string,{row:ParsedProduct;supplierId:number|null;brandId:number|null;categoryId:number|null;existing:ExistingProduct|undefined;aliased:boolean}>()
  for (const original of grouped.values()) {
    const row={...original}, { supplierName,brandName,material,sku }=row
    const supplierId = up.supplier(supplierName, opts.official)
    const alias=productAlias(db,sku,supplierId)
    const aliasedProduct=alias ? db.prepare('SELECT * FROM products WHERE id=?').get(alias.productId) as ExistingProduct : undefined
    const brandId = aliasedProduct ? aliasedProduct.brand_id : up.brand(brandName, supplierId)
    const categoryId = aliasedProduct ? aliasedProduct.category_id : up.category(material, groupOf(material))
    const matches = findProduct.all(sku, brandId, supplierId) as { id: number; cost_price: number; sale_price: number }[]
    if (matches.length > 1) throw new Error(`Mã sản phẩm ${sku} khớp nhiều sản phẩm; cần xử lý trùng trước khi nhập`)
    const existing = aliasedProduct ?? (matches[0] ? db.prepare('SELECT * FROM products WHERE id=?').get(matches[0].id) as ExistingProduct : undefined)
    const targetKey=existing ? `product:${existing.id}` : digest([supplierId,sku])
    const previous=resolved.get(targetKey)
    if(previous){previous.row.qty=integerValue(previous.row.qty+row.qty,'Tổng tồn của các mã đã gộp');previous.aliased ||= !!alias}
    else resolved.set(targetKey,{row,supplierId,brandId,categoryId,existing,aliased:!!alias})
  }
  for(const resolvedRow of resolved.values()){
    const {row,supplierId,brandId,categoryId,existing,aliased}=resolvedRow
    const {rec,supplierName,brandName,material,fullName,gender,qty}=row
    const sku=existing?.sku || row.sku, cost=aliased && existing ? existing.cost_price : row.cost, sale=aliased && existing ? existing.sale_price : row.sale
    const name=fullName || ([material,brandName].filter(Boolean).join(' ')+(sale ? ` ${Math.round(sale/1000)}K` : '')).trim() || 'Sản phẩm'
    const ticket=reconciliation?.begin('inventory',[supplierId,sku],{sku,supplierName,brandName,material,gender,cost,sale,quantity:qty},sourceOf(rec))
    if (existing) {
      const variants = firstVariant.all(existing.id) as { id: number; quantity: number | null }[]
      if (variants.length !== 1 || variants[0].quantity == null) throw new Error(`Sản phẩm #${existing.id} thiếu tồn hoặc có nhiều biến thể; cần chọn rõ trước khi nhập`)
      const v = variants[0]
      const total=ticket ? reconciliation!.snapshot(ticket,integerValue(v.quantity,'Tồn hiện tại',-10000000),qty,true) : integerValue(v.quantity,'Tồn hiện tại')+qty
      if (total==null) {res.skipped++;continue}
      integerValue(total, 'Tồn sau nhập')
      finiteNumber(total * existing.cost_price, 'Giá trị tồn theo giá vốn'); finiteNumber(total * existing.sale_price, 'Giá trị tồn theo giá bán')
      setInventory.run(total, v.id)
      if (ticket) reconciliation!.finish(ticket,{productId:existing.id,variantId:v.id})
      if (ticket?.report.status==='old')res.skipped++;else res.updated++
    } else {
      if (ticket && reconciliation!.snapshot(ticket,0,qty,false)==null) {res.skipped++;continue}
      const pid = Number(
        insProduct.run({ sku, name, brandId, categoryId, supplierId, material, gender, costPrice: cost, salePrice: sale })
          .lastInsertRowid
      )
      const vid = Number(insVariant.run(pid, sku).lastInsertRowid)
      insInventory.run(vid, qty)
      if (ticket)reconciliation!.finish(ticket,{productId:pid,variantId:vid})
      res.imported++
    }
  }
  return res
}

function importBrandReference(records: Record<string, unknown>[]): { imported: number; updated: number; skipped: number } {
  const up = makeUpserts()
  const res = { imported: 0, updated: 0, skipped: 0 }
  for (const rec of records) {
    const brandName = cleanStr(pick(rec, ['thuong hieu']))
    const companyName = cleanStr(pick(rec, ['cong ty']))
    if (!brandName) {
      res.skipped++
      continue
    }
    const supplierId = up.supplier(companyName, false)
    up.brand(brandName, supplierId)
    res.imported++
  }
  return res
}

function importSalesXuat(records: Record<string, unknown>[]): { imported: number; updated: number; skipped: number } {
  const db = rawDb()
  const up = makeUpserts(db)
  const res = { imported: 0, updated: 0, skipped: 0 }
  // khớp sản phẩm gọng bằng mã gộp brand|material|price + công ty (Xuất gọng không có Mã riêng)
  const findBySku = db.prepare(
    'SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.sku = ? AND IFNULL(p.supplier_id,0) = IFNULL(?,0)'
  )
  const insInvoice = db.prepare(
    `INSERT INTO invoices (code, date, supplier_id, total, discount, final_total, paid, payment_method, status, delivered, source, note)
     VALUES (NULL, @date, @supplierId, @total, 0, @total, @total, 'Tiền mặt', 'completed', 1, 'xuat-gong', @note)`
  )
  const updCode = db.prepare('UPDATE invoices SET code = ? WHERE id = ?')
  const insItem = db.prepare(
    `INSERT INTO invoice_items (invoice_id, variant_id, line_type, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?, ?)`
  )

  for (const rec of records) {
    const company = cleanStr(pick(rec, ['cong ty']))
    const brand = cleanStr(pick(rec, ['thuong hieu']))
    const materialRaw = cleanStr(pick(rec, ['chat lieu']))
    const material = materialRaw ? normalizeOpticalType(materialRaw) : null
    const date = toISODate(pick(rec, ['ngay']))
    const qty = importQuantity(pick(rec, ['so luong', 'sl']), 1)
    if (!qty) throw new Error('Số lượng bán phải lớn hơn 0')
    const price = cleanNum(pick(rec, ['don gia', 'gia ban']))
    // Doanh thu lấy đúng cột "Thành tiền" của file (khớp tổng người dùng đối chiếu)
    const amount = cleanNum(pick(rec, ['thanh tien']))
    // chỉ bỏ dòng rỗng hẳn; dòng có doanh thu/công ty vẫn tính (kể cả thiếu thương hiệu)
    if (!brand && !company && amount <= 0) {
      res.skipped++
      continue
    }
    const supplierId = up.supplier(company, false)
    if (brand) up.brand(brand, supplierId)

    const label=[brand,material].filter(Boolean).join(' · ')
    const relatedLegacy=(db.prepare(`SELECT i.id,i.date,i.note,i.total,ii.quantity FROM invoices i JOIN invoice_items ii ON ii.invoice_id=i.id
      WHERE i.source='xuat-gong' AND i.supplier_id IS ? AND i.status<>'cancelled' ORDER BY i.id`).all(supplierId) as {id:number;date:string|null;note:string|null;total:number;quantity:number}[])
      .filter(row => row.note===label || row.note?.startsWith(label+' · ') || row.note===[brand,material].filter(Boolean).join(' '))
    const legacy=relatedLegacy.filter(row=>row.date===date && row.total===amount && row.quantity===qty).map(row=>row.id)
    const document=cleanStr(pick(rec,['ma phieu','so phieu','ma hoa don','so hoa don']))
    const ticket=eventTicket('xuat-gong',[document ? ['code',document] : ['date',date],company,brand,material],{date,document,company,brand,material,price,quantity:qty,amount,hasSale:true},rec,legacy,relatedLegacy.map(row=>row.id))
    if (skipTicket(ticket)) {res.skipped++;continue}
    const note = [...[brand, material].filter(Boolean), sourceNote(rec)].filter(Boolean).join(' · ') || null
    const invoiceId = Number(insInvoice.run({ date, supplierId, total: amount, note }).lastInsertRowid)
    updCode.run('XK' + String(invoiceId).padStart(6, '0'), invoiceId)
    // mã gộp giống lúc nhập kho: brand|material|price
    const synthSku = brand ? [brand, material, price || ''].filter(Boolean).join('|') : ''
    const candidates = synthSku ? findBySku.all(synthSku, supplierId) as { id: number }[] : []
    if (candidates.length > 1) throw new Error(`Mã tổng hợp ${synthSku} khớp nhiều biến thể; cần xử lý trước khi nhập`)
    const variantId = candidates[0]?.id ?? null
    const lineType = noAccent(material ?? '').includes('trong') ? 'Tròng' : 'Gọng'
    insItem.run(invoiceId, variantId, lineType, qty, amount / qty, amount)
    if (ticket)reconciliation!.finish(ticket,{invoiceId})
    res.imported++
  }
  return res
}

function importCustomers(records: Record<string, unknown>[]): { imported: number; updated: number; skipped: number } {
  const db = rawDb()
  const up = makeUpserts(db)
  const res = { imported: 0, updated: 0, skipped: 0 }
  const identityCache = new Map<string, number[]>()
  const noPhoneNames = new Set<string>()
  const identityKey = (name: string, phone: string): string => JSON.stringify([normName(name), phone])
  for (const row of db.prepare('SELECT id,name,phone FROM customers').all() as { id: number; name: string; phone: string | null }[]) {
    if (!row.phone?.trim()) { noPhoneNames.add(normName(row.name)); continue }
    let normalized: string | null
    try { normalized = normalizePhone(row.phone) } catch { normalized = row.phone.trim() }
    const key = identityKey(row.name, normalized ?? row.phone), ids = identityCache.get(key) ?? []
    ids.push(row.id); identityCache.set(key, ids)
  }
  const insCust = db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)')
  const findVar = db.prepare(
    'SELECT v.id FROM variants v JOIN products p ON p.id=v.product_id WHERE v.sku = ? OR p.sku = ?'
  )
  const insInvoice = db.prepare(
    `INSERT INTO invoices (code, date, customer_id, supplier_id, total, discount, final_total, paid, payment_method, status, delivered, source, note)
     VALUES (NULL, @date, @customerId, @supplierId, @total, 0, @total, @total, 'Tiền mặt', 'completed', 1, 'danh-ba', @note)`
  )
  const updCode = db.prepare('UPDATE invoices SET code = ? WHERE id = ?')
  const insItem = db.prepare(
    `INSERT INTO invoice_items (invoice_id, variant_id, line_type, quantity, unit_price, amount, prescription_id)
     VALUES (?, ?, ?, 1, ?, ?, ?)`
  )
  const insRx = db.prepare(
    `INSERT INTO prescriptions (customer_id, date, sph_od, sph_os, cyl_od, cyl_os, axis_od, axis_os, add_od, add_os, pd, note, invoice_id)
     VALUES (@customerId, @date, @sphOd, @sphOs, @cylOd, @cylOs, @axisOd, @axisOs, @addOd, @addOs, @pd, @note, @invoiceId)`
  )
  const uCust = (name: string, phone: string | null): number => {
    if (phone) {
      const key = identityKey(name, phone), matches = identityCache.get(key) ?? []
      if (matches.length > 1) throw new Error(`Khách ${name} / ${phone} có nhiều hồ sơ trùng; cần gộp trước khi nhập`)
      if (matches[0]) return matches[0]
      // A family can share a telephone: a different name must remain a separate person.
      const id = Number(insCust.run(name, phone).lastInsertRowid)
      identityCache.set(key, [id])
      return id
    }
    // A name without a phone is not a stable identity. Never attach a new sale to it by guess.
    if (noPhoneNames.has(normName(name))) throw new Error(`Khách ${name} thiếu SĐT và trùng tên hồ sơ có sẵn; bổ sung SĐT hoặc xử lý hồ sơ trước khi nhập`)
    const id = Number(insCust.run(name, null).lastInsertRowid)
    noPhoneNames.add(normName(name))
    return id
  }

  for (const rec of records) {
    const name = cleanStr(pick(rec, ['ten khach', 'khach hang']))
    if (!name) {
      res.skipped++
      continue
    }
    const phone = cleanPhone(pick(rec, ['sdt', 'dien thoai', 'so dien thoai']))
    const date = toISODate(pick(rec, ['ngay']))
    const productName = cleanStr(pick(rec, ['ten san pham', 'ten sp']))
    const sku = cleanStr(pick(rec, ['ma san pham', 'ma sp', 'ma']))
    const rawRight=pick(rec,['do p','mat phai','od']),rawLeft=pick(rec,['do t','mat trai','os']),rawPd=pick(rec,['pd'])
    const separateRx=[rawRight==null ? '' : `P ${rawRight}`,rawLeft==null ? '' : `T ${rawLeft}`,rawPd==null ? '' : `PD ${rawPd}`].filter(Boolean).join(' ')
    const rawRx = pick(rec, ['so do', 'do khach', 'do kh']) ?? (separateRx || null)
    cleanStr(rawRx) // validate size/type; retain the original spacing in the raw history
    const rxText = rawRx == null ? null : String(rawRx)
    const rawAmount = pick(rec, ['thanh tien', 'tien'])
    const amount = cleanNum(rawAmount)
    // Chỉ gắn vào công ty ĐÃ CÓ (không tạo công ty mới từ cột tự do của danh bạ → tránh "công ty rác")
    const company = cleanStr(pick(rec, ['cong ty'], ['san pham']))
    const supplierId = up.supplier(company, false, false)
    const relatedLegacy=(db.prepare(`SELECT i.id,i.date,i.total,i.note,c.name,c.phone FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.source='danh-ba' AND i.status<>'cancelled' ORDER BY i.id`).all() as {id:number;date:string|null;total:number;note:string|null;name:string;phone:string|null}[])
      .filter(row => normName(row.name)===normName(name) && (row.phone ?? '')===(phone ?? '') && (!productName || row.note===productName || row.note?.startsWith(productName+' · ') || row.note?.startsWith(productName+' ')))
    const legacy=relatedLegacy.filter(row=>row.date===date && row.total===amount)
      .filter(row => !rxText || (db.prepare('SELECT note FROM prescriptions WHERE invoice_id=?').all(row.id) as {note:string|null}[]).some(rx => rx.note?.split('\n').includes(rxText))).map(row => row.id)
    const document=cleanStr(pick(rec,['ma phieu','so phieu','ma hoa don','so hoa don']))
    const ticket=eventTicket('customers',[document ? ['code',document] : ['date',date],normName(name),phone,sku,productName],{date,document,name:normName(name),phone,sku,productName,rx:rxText,amount,hasSale:rawAmount!=null},rec,legacy,relatedLegacy.map(row=>row.id))
    if (skipTicket(ticket)) {res.skipped++;continue}
    const customerId = uCust(name, phone)
    const note = [productName, sku, sourceNote(rec)].filter(Boolean).join(' · ') || null
    // A contact/Rx row without an explicit amount is not evidence of a sale.
    // Preserve its source text instead of manufacturing a zero-value invoice.
    const invoiceId = rawAmount == null ? null : Number(insInvoice.run({ date, customerId, supplierId, total: amount, note }).lastInsertRowid)
    if (invoiceId) updCode.run('HD' + String(invoiceId).padStart(6, '0'), invoiceId)
    let rxId: number | null = null
    if (rxText) {
      const p = parsePrescription(rxText)
      rxId = Number(insRx.run({ customerId, date, sphOd: p.sphOd, sphOs: p.sphOs,
        cylOd: p.cylOd, cylOs: p.cylOs, axisOd: p.axisOd, axisOs: p.axisOs,
        addOd: p.addOd, addOs: p.addOs, pd: p.pd,
        note: [p.note, sourceNote(rec), ...(p.warnings ?? []).map((w: string) => `Cần kiểm tra: ${w}`)].filter(Boolean).join('\n'), invoiceId }).lastInsertRowid)
      db.prepare("UPDATE customers SET note=CASE WHEN COALESCE(note,'')='' THEN ? ELSE note || char(10) || ? END WHERE id=?")
        .run([p.note, sourceNote(rec), ...(p.warnings ?? []).map((w: string) => `Cần kiểm tra: ${w}`)].filter(Boolean).join('\n'),
          [p.note, sourceNote(rec), ...(p.warnings ?? []).map((w: string) => `Cần kiểm tra: ${w}`)].filter(Boolean).join('\n'), customerId)
    }
    let vId: number | null = null
    if (sku) {
      const candidates = findVar.all(sku, sku) as { id: number }[]
      if (candidates.length > 1) throw new Error(`Mã ${sku} khớp nhiều biến thể; cần xác định đúng biến thể trước khi nhập`)
      vId = candidates[0]?.id ?? null
    }
    const lt = noAccent(productName ?? '').includes('trong') ? 'Tròng' : 'Gọng'
    if (invoiceId) insItem.run(invoiceId, vId, lt, amount, amount, rxId)
    else if (note) db.prepare("UPDATE customers SET note=CASE WHEN COALESCE(note,'')='' THEN ? ELSE note || char(10) || ? END WHERE id=?").run(note, note, customerId)
    if (ticket)reconciliation!.finish(ticket,{customerId,invoiceId,rxId})
    res.imported++
  }
  return res
}

/* ------------------------------ tròng ------------------------------ */

function importTrong(records: Record<string, unknown>[]): { imported: number; updated: number; skipped: number } {
  const db = rawDb()
  const up = makeUpserts(db)
  const res = { imported: 0, updated: 0, skipped: 0 }
  const findProduct = db.prepare('SELECT id FROM products WHERE sku = ? AND IFNULL(supplier_id,0) = IFNULL(?,0)')
  const firstVariant = db.prepare('SELECT v.id,i.quantity FROM variants v JOIN inventory i ON i.variant_id=v.id WHERE v.product_id = ? ORDER BY v.id')
  const insProduct = db.prepare(
    `INSERT INTO products (sku,name,brand_id,category_id,supplier_id,material,cost_price,sale_price)
     VALUES (@sku,@name,@brandId,@categoryId,@supplierId,@material,@costPrice,@salePrice)`
  )
  const insVariant = db.prepare('INSERT INTO variants (product_id, sku) VALUES (?, ?)')
  const insInventory = db.prepare('INSERT INTO inventory (variant_id, quantity) VALUES (?, ?)')
  const setInv = db.prepare('UPDATE inventory SET quantity = ? WHERE variant_id = ?')

  const supplierId: number | null = null // tròng là loại sản phẩm riêng, không thuộc "công ty"
  const categoryId = up.category('Tròng kính', 'Tròng')

  for (const rec of records) {
    const name = cleanStr(pick(rec, ['ten trong', 'ten tròng']))
    if (!name) {
      res.skipped++
      continue
    }
    const sale = cleanNum(pick(rec, ['don gia', 'gia ban'], ['nhap', 'thanh']))
    const cost = cleanNum(pick(rec, ['gia nhap']))
    const ton = importQuantity(pick(rec, ['ton cuoi']) ?? pick(rec, ['ton kho']))
    const idx = (name.match(/1[.,]\d\d/) || [])[0]
    const material = idx ? `Tròng ${idx.replace(',', '.')}` : 'Tròng kính'
    const sku = name // mỗi loại tròng là 1 sản phẩm

    const matches = findProduct.all(sku, supplierId) as { id: number }[]
    if (matches.length > 1) throw new Error(`Tên tròng ${name} khớp nhiều sản phẩm; cần xử lý trùng trước khi nhập`)
    const ex = matches[0]
    const ticket=reconciliation?.begin('trong-summary',[sku],{sku,cost,sale,quantity:ton},sourceOf(rec))
    if (ex) {
      const variants=firstVariant.all(ex.id) as {id:number;quantity:number}[]
      if (variants.length!==1)throw new Error(`Tròng #${ex.id} cần đúng một biến thể trước khi đồng bộ`)
      const v=variants[0], next=ticket ? reconciliation!.snapshot(ticket,v.quantity,ton,true) : ton
      if (next==null) {res.skipped++;continue}
      if (!db.prepare('SELECT 1 FROM lens_stock WHERE product_id=? LIMIT 1').get(ex.id))setInv.run(next,v.id)
      if (ticket)reconciliation!.finish(ticket,{productId:ex.id,variantId:v.id})
      if(ticket?.report.status==='old')res.skipped++;else res.updated++
    } else {
      if(ticket && reconciliation!.snapshot(ticket,0,ton,false)==null){res.skipped++;continue}
      const pid = Number(
        insProduct.run({ sku, name, brandId: null, categoryId, supplierId, material, costPrice: cost, salePrice: sale })
          .lastInsertRowid
      )
      const vid = Number(insVariant.run(pid, sku).lastInsertRowid)
      insInventory.run(vid, ton)
      if(ticket)reconciliation!.finish(ticket,{productId:pid,variantId:vid})
      res.imported++
    }
  }
  return res
}

function importSalesTrong(records: Record<string, unknown>[]): { imported: number; updated: number; skipped: number } {
  const db = rawDb()
  const res = { imported: 0, updated: 0, skipped: 0 }
  const supplierId: number | null = null
  const findVariant = db.prepare('SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.sku = ?')
  const insInvoice = db.prepare(
    `INSERT INTO invoices (code, date, supplier_id, total, discount, final_total, paid, payment_method, status, delivered, source, note)
     VALUES (NULL, @date, @supplierId, @total, 0, @total, @total, 'Tiền mặt', 'completed', 1, 'xuat-trong', @note)`
  )
  const updCode = db.prepare('UPDATE invoices SET code = ? WHERE id = ?')
  const insItem = db.prepare(
    `INSERT INTO invoice_items (invoice_id, variant_id, line_type, quantity, unit_price, amount) VALUES (?, ?, ?, ?, ?, ?)`
  )
  for (const rec of records) {
    const name = cleanStr(pick(rec, ['ten trong', 'ten tròng']))
    if (!name) {
      res.skipped++
      continue
    }
    const date = toISODate(pick(rec, ['ngay']))
    const qty = importQuantity(pick(rec, ['so luong', 'sl']), 1)
    if (!qty) throw new Error('Số lượng bán phải lớn hơn 0')
    // Doanh thu lấy đúng cột "Thành tiền" của file
    const amount = cleanNum(pick(rec, ['thanh tien']))
    const relatedLegacy=(db.prepare(`SELECT i.id,i.date,i.note,i.source,i.total,ii.quantity FROM invoices i JOIN invoice_items ii ON ii.invoice_id=i.id WHERE i.source IN ('xuat-trong','tra-ncc')
      AND i.status<>'cancelled' ORDER BY i.id`).all() as {id:number;date:string|null;note:string|null;source:string;total:number;quantity:number}[]).filter(row => row.note===name || row.note?.startsWith(name+'\n'))
    const document=cleanStr(pick(rec,['ma phieu','so phieu','ma hoa don','so hoa don']))
    const note=cleanStr(pick(rec,['ghi chu','note']))
    const isReturn=/^(?:tra hang|hang tra|doi tra|tra ncc|tra nha cung cap)(?:\b|:)/.test(noAccent(note ?? ''))
    const confirmedReturns=isReturn && db.prepare("SELECT 1 FROM sqlite_master WHERE name='invoice_source_evidence'").get()
      ? (db.prepare(`SELECT e.invoice_id AS id FROM invoice_source_evidence e JOIN invoices i ON i.id=e.invoice_id
          WHERE i.source='tra-ncc' AND i.status<>'cancelled' AND e.source_date=? AND e.product_name=? AND e.quantity=? AND e.amount=? AND e.source_note=?
          AND i.final_total=e.amount AND (SELECT COUNT(*) FROM invoice_items WHERE invoice_id=i.id)=1
          AND EXISTS(SELECT 1 FROM invoice_items ii WHERE ii.invoice_id=i.id AND ii.quantity=e.quantity AND ii.amount=e.amount)`)
          .all(date,name,qty,amount,note) as {id:number}[]) : []
    const legacy=isReturn ? confirmedReturns.map(row=>row.id) : relatedLegacy.filter(row=>
      row.source==='xuat-trong' && row.date===date && row.total===amount && row.quantity===qty).map(row=>row.id)
    const ticket=eventTicket('xuat-trong',[document ? ['code',document] : ['date',date],name],{date,document,name,amount,quantity:qty,note,hasSale:true},rec,legacy,relatedLegacy.map(row=>row.id))
    if(ticket && isReturn) {
      if(confirmedReturns.length===1 && ticket.report.status==='old')ticket.report.reason='Phiếu trả nhà cung cấp đã được xác nhận; giữ chứng từ, không tạo doanh thu hoặc đổi tồn lần nữa'
      else reconciliation!.conflict(ticket,'Nguồn ghi trả/đổi hàng; cần đối chiếu phiếu trả riêng, không nạp thành doanh thu bán')
    }
    if (skipTicket(ticket)) {res.skipped++;continue}
    const candidates = findVariant.all(name) as { id: number }[]
    if (candidates.length > 1) throw new Error(`Loại tròng ${name} khớp nhiều biến thể; cần xử lý trước khi nhập`)
    const id = Number(insInvoice.run({ date, supplierId, total: amount, note: [name, sourceNote(rec)].filter(Boolean).join('\n') }).lastInsertRowid)
    updCode.run('XT' + String(id).padStart(6, '0'), id)
    insItem.run(id, candidates[0]?.id ?? null, 'Tròng', qty, qty ? amount / qty : amount, amount)
    if (ticket)reconciliation!.finish(ticket,{invoiceId:id})
    res.imported++
  }
  return res
}

/* ----------------------- tròng theo số độ (ma trận) ----------------------- */

function numOrNull(v: unknown): number | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  const s = String(v).trim().replace(',', '.').replace(/[−–—]/g, '-')
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function powerOrNull(value: unknown): number | null {
  if (numOrNull(value) == null) return null
  const normalized = normalizePowerInput(value)
  return normalized == null ? null : Number(normalized)
}

/**
 * Parse toàn bộ tồn theo độ của 1 sheet tròng đơn tròng -> [{sph,cyl,qty}].
 * Mỗi sheet gồm tối đa 4 phần, đều quy về (Cận=sph, Loạn=cyl):
 *   • Ma trận "Cận loạn"  : cột = Cận (sph ≤ 0), hàng = Loạn (cyl < 0)
 *   • Ma trận "Viễn loạn" : cột = Cận (sph > 0), hàng = Loạn (cyl < 0)
 *   • Danh sách "Cận"     : Độ (sph ≤ 0) | Số lượng (cyl = 0)
 *   • Danh sách "Viễn"    : Độ (sph > 0) | Số lượng (cyl = 0)
 * Phân loại 4 nhóm được suy ra từ dấu của sph và cyl≠0 (xem lensGroup()).
 */
function parseLensMatrix(ws: XLSX.WorkSheet): { sph: number; cyl: number; qty: number; row: number }[] | null {
  const M = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true, defval: null })
  const out: { sph: number; cyl: number; qty: number; row: number }[] = []
  // Trạng thái: ma trận (sphByCol + labelCol) HOẶC danh sách phẳng (flatPairs)
  let sphByCol: { col: number; sph: number }[] | null = null
  let labelCol = 0
  let flatPairs: [number, number][] | null = null
  let found = false

  const isNum = (v: unknown): boolean => numOrNull(v) != null

  for (const [rowIndex,rowRaw] of M.entries()) {
    const row = rowRaw || []
    const naCells = row.map((c) => noAccent(String(c ?? '')))

    // 1) Hàng tiêu đề danh sách phẳng: "... Số lượng ..." -> Độ ở cột ngay trước
    const slCols: number[] = []
    naCells.forEach((c, i) => {
      if (c === 'so luong') slCols.push(i)
    })
    if (slCols.length) {
      flatPairs = slCols.map((c) => [c - 1, c] as [number, number])
      sphByCol = null
      found = true
      continue
    }

    // 2) Hàng tiêu đề ma trận: có ô bắt đầu bằng "do" (Độ / Độ loạn) + ≥3 ô số
    const labelIdx = naCells.findIndex((c) => c.startsWith('do'))
    const numCount = row.filter((c) => isNum(c)).length
    if (labelIdx >= 0 && numCount >= 3) {
      sphByCol = []
      for (let j = 0; j < row.length; j++) {
        if (j === labelIdx) continue
        const sph = powerOrNull(row[j])
        if (sph != null) sphByCol.push({ col: j, sph })
      }
      labelCol = labelIdx
      flatPairs = null
      found = true
      continue
    }

    // 3) Hàng dữ liệu
    if (sphByCol) {
      const cyl = powerOrNull(row[labelCol])
      if (cyl == null) continue
      for (const { col, sph } of sphByCol) {
        if (row[col] != null && String(row[col]).trim() !== '') out.push({ sph, cyl, qty: importQuantity(row[col]),row:rowIndex+1 })
      }
    } else if (flatPairs) {
      for (const [dc, qc] of flatPairs) {
        const sph = powerOrNull(row[dc])
        if (sph != null && row[qc] != null && String(row[qc]).trim() !== '') out.push({ sph, cyl: 0, qty: importQuantity(row[qc]),row:rowIndex+1 })
      }
    }
  }
  return found ? out : null
}

/** Khớp sheet ma trận với 1 loại tròng (theo từ khóa đặc trưng). */
function matchTrongProduct(sheet: string, products: { id: number; name: string }[]): { id: number; name: string } | null {
  const byId = sheet.trim().match(/^(?:#|ID\s+)(\d+)$/i)
  if (byId) return products.find((product) => product.id === Number(byId[1])) ?? null
  const matches = products.filter((p) => importKey(p.name) === importKey(sheet))
  if (matches.length > 1) throw new Error(`Sheet ${sheet} khớp nhiều sản phẩm tròng; cần xử lý trùng trước khi nhập`)
  return matches[0] ?? null
}

function importLensMatrices(wb: XLSX.WorkBook): number {
  const db = rawDb()
  const products = db
    .prepare(
      "SELECT id, name FROM products WHERE status<>'inactive' AND category_id IN (SELECT id FROM categories WHERE group_name='Tròng') AND IFNULL(lens_type,'') <> 'multi'"
    )
    .all() as { id: number; name: string }[]
  let n = 0
  const affected = new Set<number>()
  for (const name of wb.SheetNames) {
    const m = parseLensMatrix(wb.Sheets[name])
    if (!m || !m.length) continue
    const p = matchTrongProduct(name, products)
    if (!p) throw new Error(`Chưa xác định sản phẩm cho ma trận ${name}. Đặt tên sheet đúng tên tròng hoặc #mãID (ví dụ #844); không tự đoán theo từ khóa.`)
    affected.add(p.id)
    const cells=new Map<string,{sph:string;cyl:string;qty:number;row:number;aliased:boolean}>()
    for(const cell of m){
      const normalizedSph=normalizePowerInput(String(cell.sph)),normalizedCyl=normalizePowerInput(String(cell.cyl))
      if(normalizedSph==null || normalizedCyl==null)throw new Error(`Số độ trong ma trận ${name} không hợp lệ`)
      const corrected=productPowerAlias(db,p.id,normalizedSph,normalizedCyl)
      const key=`${corrected.sph}/${corrected.cyl}`,previous=cells.get(key)
      if(previous){
        if(!previous.aliased && !corrected.aliased)throw new Error(`Ma trận ${name} có số độ trùng ${key}`)
        previous.qty=integerValue(previous.qty+cell.qty,'Tổng số lượng cùng độ');previous.aliased ||= corrected.aliased
      }else cells.set(key,{...corrected,qty:cell.qty,row:cell.row})
    }
    for (const c of cells.values()) {
      const {sph,cyl}=c
      const existing=db.prepare("SELECT id,quantity FROM lens_stock WHERE product_id=? AND sph=? AND cyl=? AND add_power='' AND eye=''").get(p.id,sph,cyl) as {id:number;quantity:number} | undefined
      const ticket=reconciliation?.begin('lens-matrix',[p.id,sph,cyl,'',''],{productId:p.id,sph,cyl,add:'',eye:'',quantity:c.qty},{sheet:name,row:c.row})
      const next=ticket ? reconciliation!.snapshot(ticket,existing?.quantity ?? 0,c.qty,!!existing || reconciliation!.hadProduct(p.id)) : c.qty
      if(next==null)continue
      setLensStockQuantity(db, { productId: p.id, sph, cyl }, next)
      if(ticket)reconciliation!.finish(ticket,{productId:p.id,sph,cyl})
      n++
    }
  }
  for (const productId of affected) resyncTrongInventory(db, productId)
  return n
}

/* -------------- tròng đa tròng / hai tròng (Cận × ADD, mắt L/R) -------------- */

/** Parse ma trận đa tròng/hai tròng: nhiều block [Độ, L, R, Tổng], Độ = "Cận/ADD". */
function parseMultiLensMatrix(
  ws: XLSX.WorkSheet
): { sph: string; add: string; eye: 'L' | 'R'; qty: number; row: number }[] | null {
  const M = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true })
  const out: { sph: string; add: string; eye: 'L' | 'R'; qty: number; row: number }[] = []
  let blocks: number[] = [] // cột bắt đầu mỗi block (ô chứa "Độ")
  let found = false
  for (let i = 0; i < M.length; i++) {
    const row = M[i] || []
    // hàng tiêu đề: ô == "Độ" và ô kế bên == "L"
    const headerCols: number[] = []
    for (let j = 0; j < row.length; j++) {
      if (noAccent(String(row[j] ?? '')) === 'do' && noAccent(String(row[j + 1] ?? '')) === 'l') headerCols.push(j)
    }
    if (headerCols.length) {
      blocks = headerCols
      found = true
      continue
    }
    if (!blocks.length) continue
    for (const c of blocks) {
      const deg = cleanStr(row[c])
      if (!deg) continue
      const parts = String(deg).split('/')
      if (parts.length < 2) continue
      const sph = powerOrNull(parts[0])
      const add = powerOrNull(parts[1])
      if (sph == null || add == null) continue
      if (row[c + 1] != null && String(row[c + 1]).trim() !== '') out.push({ sph: String(sph), add: String(add), eye: 'L', qty: importQuantity(row[c + 1]),row:i+1 })
      if (row[c + 2] != null && String(row[c + 2]).trim() !== '') out.push({ sph: String(sph), add: String(add), eye: 'R', qty: importQuantity(row[c + 2]),row:i+1 })
    }
  }
  return found ? out : null
}

/** Khớp sheet đa/hai tròng với 1 loại tròng (theo từ khóa đặc trưng). */
function matchMultifocalProduct(sheet: string, products: { id: number; name: string }[]): { id: number; name: string } | null {
  return matchTrongProduct(sheet, products)
}

function importMultiLensMatrices(wb: XLSX.WorkBook): number {
  const db = rawDb()
  const products = db
    .prepare("SELECT id, name FROM products WHERE status<>'inactive' AND category_id IN (SELECT id FROM categories WHERE group_name='Tròng')")
    .all() as { id: number; name: string }[]
  const markMulti = db.prepare("UPDATE products SET lens_type = 'multi' WHERE id = ?")
  let n = 0
  for (const name of wb.SheetNames) {
    const m = parseMultiLensMatrix(wb.Sheets[name])
    if (!m || !m.length) continue
    const p = matchMultifocalProduct(name, products)
    if (!p) throw new Error(`Chưa xác định sản phẩm cho ma trận đa tròng ${name}. Đặt tên sheet đúng tên tròng hoặc #mãID (ví dụ #844).`)
    const type = (db.prepare('SELECT lens_type FROM products WHERE id=?').get(p.id) as { lens_type: string | null }).lens_type
    if (type !== 'multi') {
      const history = db.prepare(`SELECT 1 FROM lens_stock WHERE product_id=?
        UNION ALL SELECT 1 FROM invoice_items ii JOIN variants v ON v.id=ii.variant_id WHERE v.product_id=?
        UNION ALL SELECT 1 FROM stock_in_items si JOIN variants v ON v.id=si.variant_id WHERE v.product_id=? LIMIT 1`).get(p.id, p.id, p.id)
      if (history) throw new Error(`Tròng #${p.id} đã có tồn/lịch sử đơn tròng; không được đổi thành đa tròng khi nhập`)
    }
    markMulti.run(p.id)
    const keys = new Set<string>()
    for (const c of m) {
      const key = `${c.sph}/${c.add}/${c.eye}`
      if (keys.has(key)) throw new Error(`Ma trận ${name} có số độ/mắt trùng ${key}`)
      keys.add(key)
      const existing=db.prepare("SELECT id,quantity FROM lens_stock WHERE product_id=? AND sph=? AND cyl='' AND add_power=? AND eye=?").get(p.id,c.sph,c.add,c.eye) as {id:number;quantity:number} | undefined
      const ticket=reconciliation?.begin('lens-matrix',[p.id,c.sph,'',c.add,c.eye],{productId:p.id,sph:c.sph,cyl:'',add:c.add,eye:c.eye,quantity:c.qty},{sheet:name,row:c.row})
      const next=ticket ? reconciliation!.snapshot(ticket,existing?.quantity ?? 0,c.qty,!!existing || reconciliation!.hadProduct(p.id)) : c.qty
      if(next==null)continue
      setLensStockQuantity(db, { productId: p.id, sph: c.sph, addPower: c.add, eye: c.eye }, next)
      if(ticket)reconciliation!.finish(ticket,{productId:p.id,sph:c.sph,add:c.add,eye:c.eye})
      n++
    }
    resyncTrongInventory(db, p.id)
  }
  return n
}

/* -------------------- smart whole-workbook inventory ------------------- */

// Map sheet (không dấu) -> công ty chính
const OFFICIAL_SHEETS: Record<string, string> = {
  'cong ty 101': '101',
  'cong ty tuyet ha': 'Tuyết Hà',
  'cong ty anh cuong': 'Anh Cường',
  'one way': 'ONE WAY',
  'ar group': 'AR GROUP',
  'hao phat': 'Hào Phát'
}

function importInventoryWorkbook(wb: XLSX.WorkBook): { sheets: SheetResult[]; error?: string } {
  const db = rawDb()
  const out: SheetResult[] = []
  const run = db.transaction(() => {
    // 1) Bảng tham chiếu thương hiệu trước (để brand->company đúng)
    for (const name of wb.SheetNames) {
      if (noAccent(name) === 'danh sach gong') {
        const r = importBrandReference(readRecords(wb.Sheets[name]))
        out.push({ sheet: name, action: 'Tham chiếu thương hiệu', ...r })
      }
    }
    // 2) Tồn kho: công ty chính (sheet thô) + các công ty khác (gồm hàng tồn)
    for (const name of wb.SheetNames) {
      const na = noAccent(name)
      if (OFFICIAL_SHEETS[na]) {
        const company = OFFICIAL_SHEETS[na]
        const r = importProducts(readRecords(wb.Sheets[name]), { forceCompany: company, official: true })
        out.push({ sheet: name, action: `Kho chính: ${company}`, ...r })
      } else if (na === 'cac cong ty khac') {
        const r = importProducts(readRecords(wb.Sheets[name]), { defaultCompany: 'Công ty khác', official: false })
        out.push({ sheet: name, action: 'Công ty khác (gồm hàng tồn)', ...r })
      }
    }
    // 3) Xuất gọng -> doanh thu
    for (const name of wb.SheetNames) {
      if (noAccent(name) === 'xuat gong') {
        const r = importSalesXuat(readRecords(wb.Sheets[name]))
        out.push({ sheet: name, action: 'Doanh thu (xuất gọng)', ...r })
      }
    }
    if (!out.length) throw new Error('Không tìm thấy sheet kho gọng được hỗ trợ; chưa nhập dữ liệu')
  })
  try {
    run()
    return { sheets: out }
  } catch (err) {
    return { sheets: [], error: String(err instanceof Error ? err.message : err) }
  }
}

function importTrongWorkbook(wb: XLSX.WorkBook): { sheets: SheetResult[]; error?: string } {
  const db = rawDb()
  const out: SheetResult[] = []
  const run = db.transaction(() => {
    if (!wb.SheetNames.some((name) => ['tong hop trong', 'xuat trong'].includes(noAccent(name)))) {
      throw new Error('Không tìm thấy sheet Tổng hợp tròng/Xuất tròng được hỗ trợ')
    }
    for (const name of wb.SheetNames) {
      if (noAccent(name) === 'tong hop trong') {
        const r = importTrong(readRecords(wb.Sheets[name]))
        out.push({ sheet: name, action: 'Tồn kho tròng', ...r })
      }
    }
    // Đa tròng / hai tròng theo Cận × ADD (mắt L/R) — trước khi resync tồn
    const multiN = importMultiLensMatrices(wb)
    out.push({ sheet: '(đa tròng)', action: 'Tồn đa tròng theo Cận/ADD', imported: multiN, updated: 0, skipped: 0 })
    // Tồn theo số độ (ma trận Cận/Loạn) — sau khi đã có sản phẩm tròng
    const lensN = importLensMatrices(wb)
    out.push({ sheet: '(ma trận số độ)', action: 'Tồn tròng theo số độ', imported: lensN, updated: 0, skipped: 0 })
    for (const name of wb.SheetNames) {
      if (noAccent(name) === 'xuat trong') {
        const r = importSalesTrong(readRecords(wb.Sheets[name]))
        out.push({ sheet: name, action: 'Doanh thu (xuất tròng)', ...r })
      }
    }
  })
  try {
    run()
    return { sheets: out }
  } catch (err) {
    return { sheets: [], error: String(err instanceof Error ? err.message : err) }
  }
}

/* -------------------------------- IPC ---------------------------------- */
const selectedFiles = new Map<string, { hash: string; selectedAt: number }>()
interface ImportOptions { path: string; sheetName?: string; mode: 'inventory'|'trong'|'customers'; strategy: ImportStrategy; snapshotAt: string | null; confirmBaseline: boolean; previewToken?: string; edits:CellEdit[];focusRow?:{sheet:string;row:number} }
const previews = new Map<string,{ hash: string; database: string; options: string; expires: number }>()
function importOptions(value: unknown): ImportOptions {
  if (!value || typeof value!=='object' || Array.isArray(value))throw new Error('Yêu cầu nhập không hợp lệ')
  const args=value as Record<string,unknown>
  if(args.clearFirst!==undefined && args.clearFirst!==false)throw new Error('Không hỗ trợ xóa dữ liệu cũ khi nhập; dữ liệu bán hàng và đơn kính phải được giữ nguyên')
  if(typeof args.path!=='string' || args.path.length>1000 || !['inventory','trong','customers'].includes(String(args.mode)))throw new Error('Tệp hoặc loại nhập không hợp lệ')
  const strategy=args.strategy ?? 'sync'
  if(strategy!=='sync' && strategy!=='append')throw new Error('Cách nạp không hợp lệ')
  if(args.confirmBaseline!==undefined && typeof args.confirmBaseline!=='boolean')throw new Error('Xác nhận mốc kiểm kê không hợp lệ')
  const snapshotAt=typeof args.snapshotAt==='string' && args.snapshotAt ? args.snapshotAt : null
  if(snapshotAt){
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(snapshotAt))throw new Error('Thời điểm chốt tồn cần đủ ngày, giờ và phút')
    importDate(snapshotAt.slice(0,10))
    if(+snapshotAt.slice(11,13)>23 || +snapshotAt.slice(14)>59)throw new Error('Giờ chốt tồn không hợp lệ')
    const now=new Date(),localNow=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,16)
    if(snapshotAt>localNow)throw new Error('Thời điểm chốt tồn không được sau thời điểm hiện tại')
  }
  if(args.mode!=='customers' && !snapshotAt)throw new Error('Nhập thời điểm chốt số tồn trong file trước khi đối chiếu')
  const selection=selectedFiles.get(args.path)
  if(!selection || Date.now()-selection.selectedAt>30*60*1000)throw new Error('Vui lòng chọn lại tệp Excel qua nút Chọn file trên Máy chủ')
  let focusRow:ImportOptions['focusRow']
  if(args.focusRow!=null){const focus=args.focusRow as {sheet?:unknown;row?:unknown};if(typeof focus.sheet!=='string' || !Number.isSafeInteger(focus.row) || Number(focus.row)<1 || Number(focus.row)>100000)throw Error('Dòng cần xem không hợp lệ');focusRow={sheet:focus.sheet,row:Number(focus.row)}}
  return {path:args.path,mode:args.mode as ImportOptions['mode'],sheetName:typeof args.sheetName==='string' ? args.sheetName : undefined,strategy,snapshotAt,confirmBaseline:args.confirmBaseline===true,previewToken:typeof args.previewToken==='string' ? args.previewToken : undefined,edits:validateCellEdits(args.edits),focusRow}
}
const optionsDigest = (options: ImportOptions): string => digest({...options,previewToken:undefined})
function importWorkbook(wb: XLSX.WorkBook,options: ImportOptions): { sheets?: SheetResult[]; error?: string; imported?: number; updated?: number; skipped?: number; total?: number } {
  if(options.mode==='inventory')return importInventoryWorkbook(wb)
  if(options.mode==='trong')return importTrongWorkbook(wb)
  if(!options.sheetName || !wb.SheetNames.includes(options.sheetName))throw new Error('Chọn đúng sheet chứa danh bạ')
  const records=readRecords(wb.Sheets[options.sheetName])
  return {...importCustomers(records),total:records.length}
}

async function readWorkbook(path: string): Promise<{ path: string; hash: string; wb: XLSX.WorkBook }> {
  const canonical = await realpath(path)
  const handle = await open(canonical, 'r')
  let bytes: Buffer
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size < 8 || info.size > 16 * 1024 * 1024) throw new Error('Tệp Excel phải có dữ liệu và không vượt 16 MB')
    const buffer = Buffer.alloc(info.size + 1)
    let offset = 0
    while (offset < buffer.length) {
      const read = await handle.read(buffer, offset, buffer.length - offset, offset)
      if (!read.bytesRead) break
      offset += read.bytesRead
    }
    if (offset !== info.size) throw new Error('Tệp Excel thay đổi trong lúc đọc; vui lòng chọn lại')
    bytes = buffer.subarray(0, offset)
  } finally { await handle.close() }
  validateWorkbookBuffer(bytes, extname(canonical).toLowerCase())
  const wb = XLSX.read(bytes, { type: 'buffer', cellDates: true })
  if (!wb.SheetNames.length || wb.SheetNames.length > 100) throw new Error('Tệp Excel phải có từ 1 đến 100 sheet')
  let cells = 0
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name]
    if (!ws || typeof name !== 'string' || name.length > 100) throw new Error('Sheet không hợp lệ')
    worksheetNames.set(ws, name)
    // Formatting alone can extend a real customer workbook to column XFC. Bound actual data, not style-only cells.
    let lastRow=0,lastColumn=0,hasValues=false
    for(const [address,cell] of Object.entries(ws)) {
      if(address.startsWith('!') || !cell || typeof cell!=='object' || (!('v' in cell) || cell.v==null || cell.v==='') && !('f' in cell && cell.f))continue
      const coordinate=XLSX.utils.decode_cell(address)
      if(coordinate.r>=100000 || coordinate.c>=200)throw new Error(`Dữ liệu sheet ${name} vượt 100.000 dòng hoặc 200 cột`)
      lastRow=Math.max(lastRow,coordinate.r);lastColumn=Math.max(lastColumn,coordinate.c);hasValues=true
    }
    if(hasValues)ws['!ref']=XLSX.utils.encode_range({s:{r:0,c:0},e:{r:lastRow,c:lastColumn}})
    else delete ws['!ref']
    if (ws['!ref']) {
      const range = XLSX.utils.decode_range(ws['!ref'])
      if (!Number.isSafeInteger(range.e.r) || !Number.isSafeInteger(range.e.c) || range.s.r < 0 || range.s.c < 0 || range.e.r >= 100000 || range.e.c >= 200) {
        throw new Error(`Sheet ${name} vượt 100.000 dòng hoặc 200 cột`)
      }
      cells += (range.e.r + 1) * (range.e.c + 1)
      if (cells > 2000000) throw new Error('Tệp Excel vượt 2.000.000 ô')
    }
    for (const [address, cell] of Object.entries(ws)) {
      if (address.startsWith('!')) continue
      if (cell && typeof cell === 'object' && 'v' in cell && typeof cell.v === 'string' && cell.v.length > 10000) throw new Error(`Ô ${name}!${address} quá dài`)
      if (cell && typeof cell === 'object' && 'f' in cell && cell.f && cell.v == null) throw new Error(`Ô công thức ${name}!${address} chưa có kết quả; mở và lưu lại bằng Excel trước khi nhập`)
    }
  }
  return { path: canonical, hash: createHash('sha256').update(bytes).digest('hex'), wb }
}

/** Cục bộ, không đụng DB — chỉ mở dialog + đọc file để xem trước sheet. */
export function registerImportLocal(): void {
  ipcMain.handle('import:openFile', async () => {
    const res = await showOpenDialog({
      title: 'Chọn file Excel để nhập',
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx', 'xls'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    const { path, hash, wb } = await readWorkbook(res.filePaths[0])
    selectedFiles.clear()
    previews.clear()
    selectedFiles.set(path, { hash, selectedAt: Date.now() })
    const sheets = wb.SheetNames.map((name) => {
      const ws = wb.Sheets[name]
      const ref = ws['!ref']
      const rows = ref ? XLSX.utils.decode_range(ref).e.r + 1 : 0
      return { name, rows }
    })
    return { path, sheets }
  })
}

/** Đụng DB thật — chỉ đăng ký ở nơi có DB (server/standalone). */
export function registerImportDb(): void {
  ipcMain.handle('import:preview',async(_e,args) => {
    try {
      const options=importOptions(args)
      return await withDatabaseMaintenance(async() => {
        const {wb,hash}=await readWorkbook(options.path)
        if(hash!==selectedFiles.get(options.path)?.hash)throw new Error('Tệp đã thay đổi sau khi chọn; vui lòng chọn lại')
        const allowedSheets=options.mode==='customers' ? [options.sheetName??''] : wb.SheetNames
        const original=structuredClone(wb)
        const grid=(references:{sheet:string;row:number}[]):unknown[]=>correctionGrid(original,options.edits,allowedSheets,activeRow?[activeRow,...references]:references,options.focusRow)
        applyCellEdits(wb,options.edits,allowedSheets)
        const snapshot=liveDb().serialize()
        const database=createHash('sha256').update(snapshot).digest('hex')
        // sqlite3_deserialize cannot open WAL images. Only the in-memory copy switches to rollback format.
        // https://www.sqlite.org/c3ref/deserialize.html
        snapshot[18]=1;snapshot[19]=1
        const clone=new Database(snapshot)
        clone.pragma('foreign_keys=ON')
        stagedDb=clone;activeSource='';activeRow=undefined
        const review=new ImportReconciliation(clone,options.mode,options.strategy,options.snapshotAt,options.confirmBaseline)
        reconciliation=review
        try {
          const result=importWorkbook(wb,options);review.finalize();const summary=review.summary()
          const canImport=!result.error && !summary.conflict && review.rows.length>0
          const token=canImport ? randomUUID() : undefined
          if(token){previews.clear();previews.set(token,{hash,database,options:optionsDigest(options),expires:Date.now()+10*60*1000})}
          const references=[...review.rows].sort((a,b)=>Number(b.status==='conflict')-Number(a.status==='conflict'))
          return {summary,rows:references.slice(0,500),grid:grid(references),totalRows:review.rows.length,canImport,previewToken:token,error:result.error}
        } catch(error){return {summary:review.summary(),rows:review.rows.slice(0,500),grid:grid(review.rows),totalRows:review.rows.length,canImport:false,error:activeSource+(error instanceof Error ? error.message : String(error))}}
        finally {reconciliation=null;stagedDb=null;activeSource='';clone.close()}
      })
    }catch(error){return {canImport:false,error:error instanceof Error ? error.message : String(error)}}
  })
  ipcMain.handle('import:run', async (_e, args) => {
    let backupPath: string | undefined
    try {
      const options=importOptions(args),{path,sheetName,mode}=options
      // Check the exact dialog-returned capability before any filesystem lookup.
      // Even realpath on an arbitrary UNC path could contact an untrusted server.
      const canonical = path
      const selection = selectedFiles.get(canonical)
      if (!selection || Date.now() - selection.selectedAt > 30 * 60 * 1000) throw new Error('Vui lòng chọn lại tệp Excel qua nút Chọn file trên Máy chủ')
      return await withDatabaseMaintenance(async () => {
        const { wb, hash } = await readWorkbook(canonical)
        if (hash !== selection.hash) throw new Error('Tệp Excel đã thay đổi sau khi chọn; vui lòng chọn lại để kiểm tra')
        const preview=options.previewToken ? previews.get(options.previewToken) : null
        if(!preview || preview.expires<Date.now() || preview.hash!==hash || preview.options!==optionsDigest(options))throw new Error('Hãy xem trước kết quả đối chiếu hợp lệ trước khi nạp')
        if(preview.database!==createHash('sha256').update(liveDb().serialize()).digest('hex'))throw new Error('Dữ liệu app vừa thay đổi sau khi xem trước; hãy đối chiếu lại')
        previews.delete(options.previewToken!)
        if (mode === 'customers' && (typeof sheetName !== 'string' || !wb.SheetNames.includes(sheetName))) throw new Error('Chọn đúng sheet chứa danh bạ')
        const sourceSheets = mode === 'customers' ? [sheetName as string] : wb.SheetNames
        const sourceRows: { sheet: string; row: number; raw: string }[] = []
        const logicalHash = createHash('sha256').update(`${mode}|${mode === 'customers' ? sheetName : '*'}|`)
        let sourceSize = 0
        for (const sheet of sourceSheets) {
          logicalHash.update(JSON.stringify(sheet))
          const matrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheet], { header: 1, blankrows: true, raw: true, defval: null })
          for (let i = 0; i < matrix.length; i++) {
            const raw = JSON.stringify(matrix[i] ?? [])
            sourceSize += Buffer.byteLength(raw)
            if (sourceSize > 32 * 1024 * 1024) throw new Error('Dữ liệu Excel sau đọc vượt 32 MB')
            logicalHash.update(`${i}:`).update(raw)
            sourceRows.push({ sheet, row: i + 1, raw })
          }
        }
        if(options.edits.length)logicalHash.update(JSON.stringify(options.edits))
        const key = logicalHash.digest('hex')
        const db = rawDb()
        if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='import_batches'").get()) {
          const previous = db.prepare('SELECT result_json FROM import_batches WHERE batch_key=?').get(key) as { result_json: string } | undefined
          if (previous) return { duplicate: true, imported: 0, updated: 0, skipped: sourceRows.length, total: sourceRows.length,
            message: 'Nội dung tệp này đã được nhập trước đó; không thêm dữ liệu lần nữa.' }
        }
        backupPath = (await createDatabaseBackup(`before-import-${mode}`)).path
        const run = db.transaction(() => {
          db.exec(`CREATE TABLE IF NOT EXISTS import_batches (
            batch_key TEXT PRIMARY KEY, file_name TEXT NOT NULL, file_sha256 TEXT NOT NULL,
            mode TEXT NOT NULL, sheet_name TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), result_json TEXT NOT NULL
          ); CREATE TABLE IF NOT EXISTS import_row_sources (
            batch_key TEXT NOT NULL REFERENCES import_batches(batch_key) ON DELETE CASCADE,
            sheet TEXT NOT NULL, row_number INTEGER NOT NULL, raw_json TEXT NOT NULL,
            PRIMARY KEY (batch_key,sheet,row_number)
          );`)
          db.prepare('INSERT INTO import_batches (batch_key,file_name,file_sha256,mode,sheet_name,result_json) VALUES (?,?,?,?,?,?)')
            .run(key, basename(canonical), hash, mode, typeof sheetName === 'string' ? sheetName : null, '{}')
          db.exec(`CREATE TABLE IF NOT EXISTS import_cell_corrections(batch_key TEXT NOT NULL REFERENCES import_batches(batch_key) ON DELETE CASCADE,sheet TEXT NOT NULL,address TEXT NOT NULL,original_json TEXT NOT NULL,value_json TEXT NOT NULL,PRIMARY KEY(batch_key,sheet,address))`)
          for(const edit of options.edits)db.prepare('INSERT INTO import_cell_corrections VALUES(?,?,?,?,?)').run(key,edit.sheet,edit.address,JSON.stringify(cellText(wb.Sheets[edit.sheet]?.[edit.address]?.v)),JSON.stringify(edit.value))
          applyCellEdits(wb,options.edits,sourceSheets)
          importBatch = { key, fileName: basename(canonical), fileHash: hash, recordedRows: new Set() }
          const trace = db.prepare('INSERT INTO import_row_sources (batch_key,sheet,row_number,raw_json) VALUES (?,?,?,?)')
          for (const source of sourceRows) {
            trace.run(key, source.sheet, source.row, source.raw)
            importBatch.recordedRows.add(`${source.sheet}:${source.row}`)
          }
          reconciliation=new ImportReconciliation(db,mode,options.strategy,options.snapshotAt,options.confirmBaseline)
          const result=importWorkbook(wb,options)
          if (result.error) throw new Error(result.error)
          reconciliation.finalize()
          if(reconciliation.summary().conflict)throw new Error('Có dòng xung đột cũ/mới; đã hủy lần nạp')
          const changed = result.sheets ? result.sheets.reduce((sum, s) => sum + s.imported + s.updated, 0) : (result.imported ?? 0) + (result.updated ?? 0)
          if (!changed && !reconciliation.rows.length) throw new Error('Không tìm thấy dòng dữ liệu phù hợp; chưa ghi dữ liệu')
          if ((db.pragma('foreign_key_check') as unknown[]).length) throw new Error('Nhập dữ liệu làm hỏng liên kết; đã hủy toàn bộ lần nhập')
          db.prepare('UPDATE import_batches SET result_json=? WHERE batch_key=?').run(JSON.stringify(result), key)
          db.prepare("INSERT INTO activity_log (entity_type,entity_name,action,note) VALUES ('import',?,'create',?)")
            .run(basename(canonical), `Lần nhập ${key}; SHA256 ${hash}; loại ${mode}; số dòng nguồn ${sourceRows.length}. ${JSON.stringify(result)}`)
          return { ...result, backupPath, reconciliation:reconciliation.summary() }
        })
        try { return run() }
        catch (error) { throw new Error(activeSource + String(error instanceof Error ? error.message : error)) }
        finally { importBatch = null; activeSource = '';reconciliation=null }
      })
    } catch (err) {
      return { error: activeSource + String(err instanceof Error ? err.message : err), backupPath }
    }
  })
}
