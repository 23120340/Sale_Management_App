import { ipcMain, dialog } from 'electron'
import * as XLSX from 'xlsx'
import { rawDb } from '../db'
import { parsePrescription } from '../lib/prescriptions'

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

/** Khóa so khớp công ty: bỏ dấu, bỏ "công ty", bỏ khoảng trắng & ký tự lạ → gộp biến thể chính tả/hoa thường. */
function normName(s: string): string {
  return noAccent(s)
    .replace(/\bcong ty\b/g, ' ')
    .replace(/[^a-z0-9]/g, '')
}

function makeUpserts(db = rawDb()) {
  const insSupplier = db.prepare('INSERT INTO suppliers (name, is_official) VALUES (?, ?)')
  const setOfficial = db.prepare('UPDATE suppliers SET is_official = 1 WHERE id = ?')
  const getBrand = db.prepare('SELECT id FROM brands WHERE name = ?')
  const insBrand = db.prepare('INSERT INTO brands (name, supplier_id) VALUES (?, ?)')
  const updBrandSupplier = db.prepare('UPDATE brands SET supplier_id = ? WHERE id = ? AND supplier_id IS NULL')
  const getCategory = db.prepare('SELECT id, group_name FROM categories WHERE name = ?')
  const insCategory = db.prepare('INSERT INTO categories (name, group_name) VALUES (?, ?)')
  const setCatGroup = db.prepare("UPDATE categories SET group_name = ? WHERE id = ? AND (group_name IS NULL OR group_name = '')")

  // Cache công ty theo tên chuẩn hóa để gộp biến thể chính tả/hoa thường
  const supCache = new Map<string, { id: number; official: number }>()
  for (const r of db.prepare('SELECT id, name, is_official FROM suppliers').all() as { id: number; name: string; is_official: number }[]) {
    supCache.set(normName(r.name), { id: r.id, official: r.is_official })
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
      const row = getBrand.get(name) as { id: number } | undefined
      if (row) {
        if (supplierId) updBrandSupplier.run(supplierId, row.id)
        return row.id
      }
      return Number(insBrand.run(name, supplierId).lastInsertRowid)
    },
    category(name: string | null, group?: string | null): number | null {
      if (!name) return null
      const row = getCategory.get(name) as { id: number; group_name: string | null } | undefined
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
    // Công ty: ưu tiên ép theo sheet (công ty chính), rồi cột, rồi mặc định
    const supplierName = opts.forceCompany || cleanStr(pick(rec, ['cong ty'], ['san pham'])) || opts.defaultCompany || null
    const brandName = cleanStr(pick(rec, ['thuong hieu']))
    // Chất liệu/loại: định dạng mới dùng "Tên sản phẩm" hoặc "Loại"
    const material = cleanStr(pick(rec, ['chat lieu', 'loai'])) || cleanStr(pick(rec, ['ten san pham'], ['2']))
    const fullName = cleanStr(pick(rec, ['ten '], ['san pham', 'thuong', 'khach', 'column']))
    const gender = cleanStr(pick(rec, ['nam/nu', 'nam nu', 'gioi']))
    const qty = cleanNum(pick(rec, ['so luong', 'sl']))
    const cost = cleanNum(pick(rec, ['gia nhap']))
    const sale = cleanNum(pick(rec, ['don gia', 'gia ban', 'gia'], ['nhap', 'thanh', 'column', 'ncc']))

    if (!brandName && !material && !fullName) {
      res.skipped++
      continue
    }
    const supplierId = up.supplier(supplierName, opts.official)
    const brandId = up.brand(brandName, supplierId)
    const categoryId = up.category(material, groupOf(material))
    // Mã gộp theo thương hiệu + chất liệu + giá (định dạng tổng hợp mới không có SKU riêng)
    const sku =
      cleanStr(pick(rec, ['ma'], ['ncc', 'ten', 'nam', 'column'])) ||
      [brandName, material, sale || ''].filter(Boolean).join('|')
    const name =
      fullName ||
      ([material, brandName].filter(Boolean).join(' ') + (sale ? ` ${Math.round(sale / 1000)}K` : '')).trim() ||
      'Sản phẩm'

    const existing = findProduct.get(sku, brandId, supplierId) as { id: number } | undefined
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
  // khớp sản phẩm gọng bằng mã gộp brand|material|price + công ty (Xuất gọng không có Mã riêng)
  const findBySku = db.prepare(
    'SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.sku = ? AND IFNULL(p.supplier_id,0) = IFNULL(?,0) LIMIT 1'
  )
  const findBySku2 = db.prepare(
    'SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.sku = ? LIMIT 1'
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
    const date = toISODate(pick(rec, ['ngay']))
    const qty = cleanNum(pick(rec, ['so luong', 'sl'])) || 1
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

    const note = [brand, material].filter(Boolean).join(' · ') || null
    const invoiceId = Number(insInvoice.run({ date, supplierId, total: amount, note }).lastInsertRowid)
    updCode.run('XK' + String(invoiceId).padStart(6, '0'), invoiceId)
    // mã gộp giống lúc nhập kho: brand|material|price
    const synthSku = brand ? [brand, material, price || ''].filter(Boolean).join('|') : ''
    let v = synthSku ? (findBySku.get(synthSku, supplierId) as { id: number } | undefined) : undefined
    if (!v && synthSku) v = findBySku2.get(synthSku) as { id: number } | undefined
    const variantId = v ? v.id : null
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
    // Chỉ gắn vào công ty ĐÃ CÓ (không tạo công ty mới từ cột tự do của danh bạ → tránh "công ty rác")
    const company = cleanStr(pick(rec, ['cong ty'], ['san pham']))
    const supplierId = up.supplier(company, false, false)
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

/* ------------------------------ tròng ------------------------------ */

function importTrong(records: Record<string, unknown>[]): { imported: number; updated: number; skipped: number } {
  const db = rawDb()
  const up = makeUpserts(db)
  const res = { imported: 0, updated: 0, skipped: 0 }
  const findProduct = db.prepare('SELECT id FROM products WHERE sku = ? AND IFNULL(supplier_id,0) = IFNULL(?,0)')
  const firstVariant = db.prepare('SELECT id FROM variants WHERE product_id = ? ORDER BY id LIMIT 1')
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
    const ton = cleanNum(pick(rec, ['ton cuoi'])) || cleanNum(pick(rec, ['ton kho']))
    const idx = (name.match(/1[.,]\d\d/) || [])[0]
    const material = idx ? `Tròng ${idx.replace(',', '.')}` : 'Tròng kính'
    const sku = name // mỗi loại tròng là 1 sản phẩm

    const ex = findProduct.get(sku, supplierId) as { id: number } | undefined
    if (ex) {
      const v = firstVariant.get(ex.id) as { id: number } | undefined
      if (v) setInv.run(ton, v.id)
      res.updated++
    } else {
      const pid = Number(
        insProduct.run({ sku, name, brandId: null, categoryId, supplierId, material, costPrice: cost, salePrice: sale })
          .lastInsertRowid
      )
      const vid = Number(insVariant.run(pid, sku).lastInsertRowid)
      insInventory.run(vid, ton)
      res.imported++
    }
  }
  return res
}

function importSalesTrong(records: Record<string, unknown>[]): { imported: number; updated: number; skipped: number } {
  const db = rawDb()
  const res = { imported: 0, updated: 0, skipped: 0 }
  const supplierId: number | null = null
  const findVariant = db.prepare('SELECT v.id FROM variants v JOIN products p ON p.id = v.product_id WHERE p.sku = ? LIMIT 1')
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
    const qty = cleanNum(pick(rec, ['so luong', 'sl'])) || 1
    // Doanh thu lấy đúng cột "Thành tiền" của file
    const amount = cleanNum(pick(rec, ['thanh tien']))
    const v = findVariant.get(name) as { id: number } | undefined
    const id = Number(insInvoice.run({ date, supplierId, total: amount, note: name }).lastInsertRowid)
    updCode.run('XT' + String(id).padStart(6, '0'), id)
    insItem.run(id, v ? v.id : null, 'Tròng', qty, qty ? amount / qty : amount, amount)
    res.imported++
  }
  return res
}

/* ----------------------- tròng theo số độ (ma trận) ----------------------- */

function numOrNull(v: unknown): number | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  const s = String(v).replace(',', '.').replace(/[^\d.-]/g, '')
  const n = parseFloat(s)
  return isNaN(n) ? null : n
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
function parseLensMatrix(ws: XLSX.WorkSheet): { sph: number; cyl: number; qty: number }[] | null {
  const M = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: true, defval: null })
  const out: { sph: number; cyl: number; qty: number }[] = []
  // Trạng thái: ma trận (sphByCol + labelCol) HOẶC danh sách phẳng (flatPairs)
  let sphByCol: { col: number; sph: number }[] | null = null
  let labelCol = 0
  let flatPairs: [number, number][] | null = null
  let found = false

  const isNum = (v: unknown): boolean => numOrNull(v) != null

  for (const rowRaw of M) {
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
        const sph = numOrNull(row[j])
        if (sph != null) sphByCol.push({ col: j, sph })
      }
      labelCol = labelIdx
      flatPairs = null
      found = true
      continue
    }

    // 3) Hàng dữ liệu
    if (sphByCol) {
      const cyl = numOrNull(row[labelCol])
      if (cyl == null) continue
      for (const { col, sph } of sphByCol) {
        const q = numOrNull(row[col])
        if (q != null && q > 0) out.push({ sph, cyl, qty: Math.round(q) })
      }
    } else if (flatPairs) {
      for (const [dc, qc] of flatPairs) {
        const sph = numOrNull(row[dc])
        const q = numOrNull(row[qc])
        if (sph != null && q != null && q > 0) out.push({ sph, cyl: 0, qty: Math.round(q) })
      }
    }
  }
  return found ? out : null
}

/** Khớp sheet ma trận với 1 loại tròng (theo từ khóa đặc trưng). */
function matchTrongProduct(sheet: string, products: { id: number; name: string }[]): { id: number; name: string } | null {
  const s = noAccent(sheet)
  for (const p of products) {
    const np = noAccent(p.name)
    if (s.includes('1.56') && s.includes('chong') && np.includes('chong') && np.includes('1.56')) return p
    if (s.includes('1.60') && s.includes('doi mau') && np.includes('doi mau') && np.includes('1.60')) return p
    if (s.includes('1.60') && s.includes('loc') && np.includes('loc') && np.includes('1.60')) return p
    if (s.includes('1.60') && s.includes('chong') && np.includes('chong') && np.includes('1.60') && !np.includes('doi mau') && !np.includes('loc')) return p
    if (s.includes('1.67') && np.includes('1.67')) return p
    if (s.includes('singapo') && np.includes('singapo')) return p
    if (s.includes('uv380') && np.includes('uv380')) return p
    if (s.includes('uv400') && np.includes('uv400')) return p
    if (s.includes('thai 1.60') && np.includes('thai 1.60')) return p
  }
  return null
}

function importLensMatrices(wb: XLSX.WorkBook): number {
  const db = rawDb()
  const products = db
    .prepare(
      "SELECT id, name FROM products WHERE category_id IN (SELECT id FROM categories WHERE group_name='Tròng') AND IFNULL(lens_type,'') <> 'multi'"
    )
    .all() as { id: number; name: string }[]
  const insLens = db.prepare(
    `INSERT INTO lens_stock (product_id, sph, cyl, add_power, eye, quantity) VALUES (?, ?, ?, '', '', ?)
     ON CONFLICT(product_id, sph, cyl, add_power, eye) DO UPDATE SET quantity = excluded.quantity`
  )
  let n = 0
  for (const name of wb.SheetNames) {
    const m = parseLensMatrix(wb.Sheets[name])
    if (!m) continue
    const p = matchTrongProduct(name, products)
    if (!p) continue
    for (const c of m) {
      insLens.run(p.id, String(c.sph), String(c.cyl), c.qty)
      n++
    }
  }
  // Đồng bộ tồn loại tròng = tổng tồn theo độ (với loại có ma trận)
  db.exec(
    `UPDATE inventory SET quantity = COALESCE(
       (SELECT SUM(ls.quantity) FROM lens_stock ls JOIN variants v ON v.id = inventory.variant_id WHERE ls.product_id = v.product_id),
       quantity)
     WHERE variant_id IN (SELECT v.id FROM variants v JOIN lens_stock ls ON ls.product_id = v.product_id)`
  )
  return n
}

/* -------------- tròng đa tròng / hai tròng (Cận × ADD, mắt L/R) -------------- */

/** Parse ma trận đa tròng/hai tròng: nhiều block [Độ, L, R, Tổng], Độ = "Cận/ADD". */
function parseMultiLensMatrix(
  ws: XLSX.WorkSheet
): { sph: string; add: string; eye: 'L' | 'R'; qty: number }[] | null {
  const M = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false })
  const out: { sph: string; add: string; eye: 'L' | 'R'; qty: number }[] = []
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
      const sph = numOrNull(parts[0])
      const add = numOrNull(parts[1])
      if (sph == null || add == null) continue
      const L = Math.max(0, Math.round(numOrNull(row[c + 1]) ?? 0))
      const R = Math.max(0, Math.round(numOrNull(row[c + 2]) ?? 0))
      if (L > 0) out.push({ sph: String(sph), add: String(add), eye: 'L', qty: L })
      if (R > 0) out.push({ sph: String(sph), add: String(add), eye: 'R', qty: R })
    }
  }
  return found ? out : null
}

/** Khớp sheet đa/hai tròng với 1 loại tròng (theo từ khóa đặc trưng). */
function matchMultifocalProduct(sheet: string, products: { id: number; name: string }[]): { id: number; name: string } | null {
  const s = noAccent(sheet)
  for (const p of products) {
    const np = noAccent(p.name)
    if (s.includes('seemax') && np.includes('seemax')) return p
    if (s.includes('cerato') && np.includes('cerato')) return p
    if (s.includes('hai trong') && s.includes('doi mau') && np.includes('2 trong') && np.includes('doi mau')) return p
    if (s.includes('hai trong') && s.includes('chong') && np.includes('2 trong') && np.includes('chong')) return p
    if (s.includes('hai trong') && (s.includes('thuong') || s.includes('thai')) && np.includes('2 trong') && np.includes('trang cung'))
      return p
  }
  return null
}

function importMultiLensMatrices(wb: XLSX.WorkBook): number {
  const db = rawDb()
  const products = db
    .prepare("SELECT id, name FROM products WHERE category_id IN (SELECT id FROM categories WHERE group_name='Tròng')")
    .all() as { id: number; name: string }[]
  const insLens = db.prepare(
    `INSERT INTO lens_stock (product_id, sph, cyl, add_power, eye, quantity) VALUES (?, ?, '', ?, ?, ?)
     ON CONFLICT(product_id, sph, cyl, add_power, eye) DO UPDATE SET quantity = excluded.quantity`
  )
  const markMulti = db.prepare("UPDATE products SET lens_type = 'multi' WHERE id = ?")
  let n = 0
  for (const name of wb.SheetNames) {
    const m = parseMultiLensMatrix(wb.Sheets[name])
    if (!m || !m.length) continue
    const p = matchMultifocalProduct(name, products)
    if (!p) continue
    markMulti.run(p.id)
    for (const c of m) {
      insLens.run(p.id, c.sph, c.add, c.eye, c.qty)
      n++
    }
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

const NON_TRONG = `(SELECT p.id FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE IFNULL(c.group_name,'') <> 'Tròng')`
const ONLY_TRONG = `(SELECT p.id FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE IFNULL(c.group_name,'') = 'Tròng')`

function clearGong(db = rawDb()): void {
  db.exec(`
    UPDATE invoice_items SET variant_id = NULL WHERE variant_id IN (SELECT id FROM variants WHERE product_id IN ${NON_TRONG});
    DELETE FROM stock_in_items;
    DELETE FROM stock_in;
    DELETE FROM supplier_debts;
    DELETE FROM inventory WHERE variant_id IN (SELECT id FROM variants WHERE product_id IN ${NON_TRONG});
    DELETE FROM variants WHERE product_id IN ${NON_TRONG};
    DELETE FROM products WHERE id IN ${NON_TRONG};
    DELETE FROM invoices WHERE source = 'xuat-gong';
  `)
}

function clearTrong(db = rawDb()): void {
  db.exec(`
    UPDATE invoice_items SET variant_id = NULL WHERE variant_id IN (SELECT id FROM variants WHERE product_id IN ${ONLY_TRONG});
    DELETE FROM inventory WHERE variant_id IN (SELECT id FROM variants WHERE product_id IN ${ONLY_TRONG});
    DELETE FROM variants WHERE product_id IN ${ONLY_TRONG};
    DELETE FROM products WHERE id IN ${ONLY_TRONG};
    DELETE FROM invoices WHERE source = 'xuat-trong';
  `)
}

function importInventoryWorkbook(wb: XLSX.WorkBook, clearFirst: boolean): { sheets: SheetResult[]; error?: string } {
  const db = rawDb()
  const out: SheetResult[] = []
  const run = db.transaction(() => {
    if (clearFirst) clearGong(db)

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
    // 4) Dọn công ty rác: không có sản phẩm và không có hóa đơn nào
    db.exec(
      `DELETE FROM suppliers WHERE id NOT IN (SELECT supplier_id FROM products WHERE supplier_id IS NOT NULL)
       AND id NOT IN (SELECT supplier_id FROM invoices WHERE supplier_id IS NOT NULL)`
    )
  })
  try {
    run()
    return { sheets: out }
  } catch (err) {
    return { sheets: [], error: String(err instanceof Error ? err.message : err) }
  }
}

function importTrongWorkbook(wb: XLSX.WorkBook, clearFirst: boolean): { sheets: SheetResult[]; error?: string } {
  const db = rawDb()
  const out: SheetResult[] = []
  const run = db.transaction(() => {
    if (clearFirst) clearTrong(db)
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
/** Cục bộ, không đụng DB — chỉ mở dialog + đọc file để xem trước sheet. */
export function registerImportLocal(): void {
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
}

/** Đụng DB thật — chỉ đăng ký ở nơi có DB (server/standalone). */
export function registerImportDb(): void {
  ipcMain.handle('import:run', (_e, args) => {
    const { path, sheetName, mode, clearFirst } = args as {
      path: string
      sheetName?: string
      mode: string
      clearFirst?: boolean
    }
    const wb = XLSX.readFile(path, { cellDates: true })

    if (mode === 'inventory') return importInventoryWorkbook(wb, !!clearFirst)
    if (mode === 'trong') return importTrongWorkbook(wb, !!clearFirst)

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
      const summary = db.transaction(() => importProducts(records, { official: false }))()
      return { ...summary, total: records.length }
    } catch (err) {
      return { error: String(err instanceof Error ? err.message : err) }
    }
  })
}