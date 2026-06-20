import { ipcMain, dialog } from 'electron'
import * as XLSX from 'xlsx'
import { rawDb } from '../db'
import { parsePrescription } from '../lib/prescription'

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
  const s = String(v).trim()
  return s === '' ? null : s
}

function cleanNum(v: unknown): number {
  if (v == null) return 0
  if (typeof v === 'number') return v
  const s = String(v).trim()
  if (!s) return 0
  if (s.includes('+')) return s.split('+').reduce((acc, p) => acc + cleanNum(p), 0)
  const neg = s.startsWith('-')
  const m = s.match(/\d[\d.,]*/)
  if (!m) return 0
  const digits = m[0].replace(/[^\d]/g, '')
  if (!digits) return 0
  return (neg ? -1 : 1) * parseInt(digits, 10)
}

function cleanPhone(v: unknown): string | null {
  if (v == null) return null
  let s = String(v).trim().replace(/[^\d]/g, '')
  if (!s) return null
  if (s.length === 9) s = '0' + s
  return s
}

function toISODate(v: unknown): string | null {
  if (v == null || v === '') return null
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10)
  const d = new Date(String(v))
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10)
}

function readRecords(ws: XLSX.WorkSheet): Record<string, unknown>[] {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false, raw: true })
  const KEYWORDS = ['thuong hieu', 'ma', 'so luong', 'ten khach', 'sdt', 'ten san pham', 'thanh tien', 'cong ty', 'chat lieu']
  let headerRow = 0
  let best = 0
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const cells = (matrix[i] || []).map((c) => noAccent(String(c ?? '')))
    const score = KEYWORDS.filter((k) => cells.some((c) => c.includes(k))).length
    if (score > best) {
      best = score
      headerRow = i
    }
  }
  const headers = (matrix[headerRow] || []).map((c) => String(c ?? '').trim())
  const records: Record<string, unknown>[] = []
  for (let i = headerRow + 1; i < matrix.length; i++) {
    const row = matrix[i] || []
    const obj: Record<string, unknown> = {}
    let hasData = false
    headers.forEach((h, idx) => {
      if (!h) return
      obj[h] = row[idx] ?? null
      if (row[idx] != null && String(row[idx]).trim() !== '') hasData = true
    })
    if (hasData) records.push(obj)
  }
  return records
}

function pick(rec: Record<string, unknown>, keywords: string[], exclude: string[] = []): unknown {
  for (const key of Object.keys(rec)) {
    const nk = noAccent(key)
    if (exclude.some((e) => nk.includes(e))) continue
    if (keywords.some((k) => nk.includes(k))) return rec[key]
  }
  return null
}

/* --------------------------- upsert utilities -------------------------- */

function makeUpserts(db = rawDb()) {
  const getSupplier = db.prepare('SELECT id, is_official FROM suppliers WHERE name = ?')
  const insSupplier = db.prepare('INSERT INTO suppliers (name, is_official) VALUES (?, ?)')
  const setOfficial = db.prepare('UPDATE suppliers SET is_official = 1 WHERE id = ?')
  const getBrand = db.prepare('SELECT id FROM brands WHERE name = ?')
  const insBrand = db.prepare('INSERT INTO brands (name, supplier_id) VALUES (?, ?)')
  const updBrandSupplier = db.prepare('UPDATE brands SET supplier_id = ? WHERE id = ? AND supplier_id IS NULL')
  const getCategory = db.prepare('SELECT id FROM categories WHERE name = ?')
  const insCategory = db.prepare('INSERT INTO categories (name, group_name) VALUES (?, ?)')

  return {
    supplier(name: string | null, official: boolean): number | null {
      if (!name) return null
      const row = getSupplier.get(name) as { id: number; is_official: number } | undefined
      if (row) {
        if (official && !row.is_official) setOfficial.run(row.id)
        return row.id
      }
      return Number(insSupplier.run(name, official ? 1 : 0).lastInsertRowid)
    },
    brand(name: string | null, supplierId: number | null): number | null {
      if (!name) return null
      const row = getBrand.get(name) as { id: number } | undefined
      if (row) {
        if (supplierId) updBrandSupplier.run(supplierId, row.id)
        return row.id
      }
      return Number(insBrand.run(name, supplierId).lastInsertRowid)
    },
    category(name: string | null): number | null {
      if (!name) return null
      const row = getCategory.get(name) as { id: number } | undefined
      if (row) return row.id
      return Number(insCategory.run(name, null).lastInsertRowid)
    }
  }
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
  opts: { defaultCompany?: string; official: boolean }
): { imported: number; updated: number; skipped: number } {
  const db = rawDb()
  const up = makeUpserts(db)
  const res = { imported: 0, updated: 0, skipped: 0 }

  const findProduct = db.prepare(
    'SELECT id FROM products WHERE sku = ? AND IFNULL(brand_id,0) = IFNULL(?,0) AND IFNULL(supplier_id,0) = IFNULL(?,0)'
  )
  const firstVariant = db.prepare('SELECT id FROM variants WHERE product_id = ? ORDER BY id LIMIT 1')
  const insProduct = db.prepare(
    `INSERT INTO products (sku,name,brand_id,category_id,supplier_id,material,gender,cost_price,sale_price)
     VALUES (@sku,@name,@brandId,@categoryId,@supplierId,@material,@gender,@costPrice,@salePrice)`
  )
  const insVariant = db.prepare('INSERT INTO variants (product_id, sku) VALUES (?, ?)')
  const insInventory = db.prepare('INSERT INTO inventory (variant_id, quantity) VALUES (?, ?)')
  const addInventory = db.prepare('UPDATE inventory SET quantity = quantity + ? WHERE variant_id = ?')

  for (const rec of records) {
    const supplierName = cleanStr(pick(rec, ['cong ty'], ['san pham'])) || opts.defaultCompany || null
    const brandName = cleanStr(pick(rec, ['thuong hieu']))
    const material = cleanStr(pick(rec, ['chat lieu', 'loai']))
    const productName = cleanStr(pick(rec, ['ten san pham', 'ten sp']))
    const sku = cleanStr(pick(rec, ['ma'], ['ten', 'ncc']))
    const gender = cleanStr(pick(rec, ['nam/nu', 'nam nu', 'gioi']))
    const qty = cleanNum(pick(rec, ['so luong', 'sl']))
    // "Giá nhập" = giá vốn; "Đơn giá"/"Giá bán" = giá bán
    const cost = cleanNum(pick(rec, ['gia nhap']))
    const sale = cleanNum(pick(rec, ['don gia', 'gia ban']))

    if (!sku && !productName) {
      res.skipped++
      continue
    }
    const supplierId = up.supplier(supplierName, opts.official)
    const brandId = up.brand(brandName, supplierId)
    const categoryId = up.category(material)
    const name = productName || [material, brandName, sku].filter(Boolean).join(' ') || 'Sản phẩm'

    const existing = sku ? (findProduct.get(sku, brandId, supplierId) as { id: number } | undefined) : undefined
    if (existing) {
      const v = firstVariant.get(existing.id) as { id: number } | undefined
      if (v) addInventory.run(qty, v.id)
      res.updated++
    } else {
      const pid = Number(
        insProduct.run({ sku, name, brandId, categoryId, supplierId, material, gender, costPrice: cost, salePrice: sale })
          .lastInsertRowid
      )
      const vid = Number(insVariant.run(pid, sku).lastInsertRowid)
      insInventory.run(vid, qty)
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
  const findVariant = db.prepare(
    'SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE v.sku = ? OR p.sku = ? LIMIT 1'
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
    const material = cleanStr(pick(rec, ['chat lieu']))
    const sku = cleanStr(pick(rec, ['ma'], ['ten', 'ncc']))
    const date = toISODate(pick(rec, ['ngay']))
    const qty = cleanNum(pick(rec, ['so luong', 'sl'])) || 1
    const price = cleanNum(pick(rec, ['don gia', 'gia ban']))
    const amount = cleanNum(pick(rec, ['thanh tien'])) || qty * price
    if (!sku && !brand) {
      res.skipped++
      continue
    }
    // gắn công ty vào hóa đơn để báo cáo doanh thu theo công ty (kể cả khi không khớp sản phẩm)
    const supplierId = up.supplier(company, false)
    up.brand(brand, supplierId)

    const note = [brand, material, sku].filter(Boolean).join(' · ') || null
    const invoiceId = Number(insInvoice.run({ date, supplierId, total: amount, note }).lastInsertRowid)
    updCode.run('XK' + String(invoiceId).padStart(6, '0'), invoiceId)
    let variantId: number | null = null
    if (sku) {
      const v = findVariant.get(sku, sku) as { id: number } | undefined
      variantId = v ? v.id : null
    }
    const lineType = noAccent(material ?? '').includes('trong') ? 'Tròng' : 'Gọng'
    insItem.run(invoiceId, variantId, lineType, qty, amount / qty, amount)
    res.imported++
  }
  return res
}

function importCustomers(records: Record<string, unknown>[]): { imported: number; updated: number; skipped: number } {
  const db = rawDb()
  const up = makeUpserts(db)
  const res = { imported: 0, updated: 0, skipped: 0 }
  const getByPhone = db.prepare('SELECT id FROM customers WHERE phone = ?')
  const getByName = db.prepare('SELECT id FROM customers WHERE name = ? AND phone IS NULL')
  const insCust = db.prepare('INSERT INTO customers (name, phone) VALUES (?, ?)')
  const findVar = db.prepare(
    'SELECT v.id FROM variants v JOIN products p ON p.id=v.product_id WHERE v.sku = ? OR p.sku = ? LIMIT 1'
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
    `INSERT INTO prescriptions (customer_id, date, sph_od, sph_os, note, invoice_id) VALUES (?, ?, ?, ?, ?, ?)`
  )
  const uCust = (name: string, phone: string | null): number => {
    if (phone) {
      const r = getByPhone.get(phone) as { id: number } | undefined
      if (r) return r.id
      return Number(insCust.run(name, phone).lastInsertRowid)
    }
    const r2 = getByName.get(name) as { id: number } | undefined
    if (r2) return r2.id
    return Number(insCust.run(name, null).lastInsertRowid)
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
    const rxText = cleanStr(pick(rec, ['so do', 'do khach', 'do kh']))
    const amount = cleanNum(pick(rec, ['thanh tien', 'tien']))
    const company = cleanStr(pick(rec, ['cong ty'], ['san pham']))
    const supplierId = up.supplier(company, false)
    const customerId = uCust(name, phone)
    const note = [productName, sku].filter(Boolean).join(' · ') || null
    const invoiceId = Number(insInvoice.run({ date, customerId, supplierId, total: amount, note }).lastInsertRowid)
    updCode.run('HD' + String(invoiceId).padStart(6, '0'), invoiceId)
    let rxId: number | null = null
    if (rxText) {
      const p = parsePrescription(rxText)
      rxId = Number(insRx.run(customerId, date, p.sphOd, p.sphOs, p.note, invoiceId).lastInsertRowid)
    }
    let vId: number | null = null
    if (sku) {
      const v = findVar.get(sku, sku) as { id: number } | undefined
      vId = v ? v.id : null
    }
    const lt = noAccent(productName ?? '').includes('trong') ? 'Tròng' : 'Gọng'
    insItem.run(invoiceId, vId, lt, amount, amount, vId ? null : rxId)
    res.imported++
  }
  return res
}

/* -------------------- smart whole-workbook inventory ------------------- */

const OFFICIAL_COMPANIES = ['tuyet ha', '101', 'anh cuong', 'one way', 'ar group', 'hao phat']

function clearInventory(db = rawDb()): void {
  db.exec(`
    DELETE FROM stock_in_items;
    DELETE FROM stock_in;
    DELETE FROM supplier_debts;
    UPDATE invoice_items SET variant_id = NULL;
    DELETE FROM inventory;
    DELETE FROM variants;
    DELETE FROM products;
    DELETE FROM invoices WHERE source = 'xuat-gong';
  `)
}

function importInventoryWorkbook(wb: XLSX.WorkBook, clearFirst: boolean): { sheets: SheetResult[]; error?: string } {
  const db = rawDb()
  const out: SheetResult[] = []
  const run = db.transaction(() => {
    if (clearFirst) clearInventory(db)

    // 1) Bảng tham chiếu thương hiệu trước (để brand->company đúng)
    for (const name of wb.SheetNames) {
      if (noAccent(name) === 'danh sach gong') {
        const r = importBrandReference(readRecords(wb.Sheets[name]))
        out.push({ sheet: name, action: 'Tham chiếu thương hiệu', ...r })
      }
    }
    // 2) Tồn kho từng công ty + hàng tồn
    for (const name of wb.SheetNames) {
      const na = noAccent(name)
      if (na === 'danh sach gong') continue
      if (na.startsWith('cong ty ')) continue // log nhập thô -> bỏ qua tránh đếm trùng
      if (na === 'xuat gong') continue

      if (na.startsWith('danh sach gong ')) {
        const suffix = na.slice('danh sach gong '.length).trim()
        if (suffix === 'cac cty khac') {
          const r = importProducts(readRecords(wb.Sheets[name]), { official: false })
          out.push({ sheet: name, action: 'Hàng tồn (cty khác)', ...r })
        } else if (OFFICIAL_COMPANIES.includes(suffix)) {
          const defaultCompany = name.slice('Danh sách gọng '.length).trim()
          const r = importProducts(readRecords(wb.Sheets[name]), { defaultCompany, official: true })
          out.push({ sheet: name, action: `Kho chính: ${defaultCompany}`, ...r })
        }
      } else if (na === 'nhap gong') {
        const r = importProducts(readRecords(wb.Sheets[name]), { defaultCompany: 'Hàng tồn', official: false })
        out.push({ sheet: name, action: 'Hàng tồn (nhập gọng)', ...r })
      }
    }
    // 3) Xuất gọng -> doanh thu
    for (const name of wb.SheetNames) {
      if (noAccent(name) === 'xuat gong') {
        const r = importSalesXuat(readRecords(wb.Sheets[name]))
        out.push({ sheet: name, action: 'Doanh thu (xuất gọng)', ...r })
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

export function registerImport(): void {
  ipcMain.handle('import:openFile', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Chọn file Excel để nhập',
      properties: ['openFile'],
      filters: [{ name: 'Excel', extensions: ['xlsx', 'xls'] }]
    })
    if (res.canceled || !res.filePaths[0]) return null
    const path = res.filePaths[0]
    const wb = XLSX.readFile(path, { cellDates: true })
    const sheets = wb.SheetNames.map((name) => {
      const ws = wb.Sheets[name]
      const ref = ws['!ref']
      const rows = ref ? XLSX.utils.decode_range(ref).e.r + 1 : 0
      return { name, rows }
    })
    return { path, sheets }
  })

  ipcMain.handle('import:run', (_e, args) => {
    const { path, sheetName, mode, clearFirst } = args as {
      path: string
      sheetName?: string
      mode: string
      clearFirst?: boolean
    }
    const wb = XLSX.readFile(path, { cellDates: true })

    if (mode === 'inventory') {
      return importInventoryWorkbook(wb, !!clearFirst)
    }

    const ws = sheetName ? wb.Sheets[sheetName] : wb.Sheets[wb.SheetNames[0]]
    if (!ws) return { error: 'Không tìm thấy sheet' }
    const records = readRecords(ws)
    try {
      const db = rawDb()
      if (mode === 'customers') {
        if (clearFirst) db.exec(`DELETE FROM invoices WHERE source='danh-ba'; DELETE FROM prescriptions; DELETE FROM customers;`)
        const summary = db.transaction(() => importCustomers(records))()
        return { ...summary, total: records.length }
      }
      // mặc định: nhập sản phẩm cho 1 sheet bất kỳ
      const summary = db.transaction(() => importProducts(records, { official: false }))()
      return { ...summary, total: records.length }
    } catch (err) {
      return { error: String(err instanceof Error ? err.message : err) }
    }
  })
}
