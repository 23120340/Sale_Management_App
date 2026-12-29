import type Database from 'better-sqlite3'
import { integerValue, referenceId } from './mutationValidation'
import { normalizePowerInput } from '../../shared/lensPower'

export interface LensStockKeyInput {
  productId: number
  sph: unknown
  cyl?: unknown
  addPower?: unknown
  eye?: unknown
}

export interface LensStockKey {
  productId: number
  sph: string
  cyl: string
  addPower: string
  eye: string
}

export interface LensStockSummaryRow {
  sph: string
  cyl: string
  add_power: string
  eye: string
  quantity: number
}

interface LensStockDbRow {
  id: number
  sph: string
  cyl: string
  add_power: string
  eye: string
  quantity: number
}

function cleanPowerText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(',', '.')
    .replace(/\s+/g, '')
}

export function parseLensPower(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const raw = cleanPowerText(value)
  if (!raw) return null
  const s = raw.startsWith('+') ? raw.slice(1) : raw
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export function normalizeLensPower(value: unknown, emptyValue = ''): string {
  const raw = cleanPowerText(value)
  if (!raw) return emptyValue
  const n = parseLensPower(raw)
  if (n == null) return raw.startsWith('+') ? raw.slice(1) : raw
  if (n === 0 || Object.is(n, -0)) return '0'
  return String(n)
}

export function normalizeCylinderPower(value: unknown, emptyValue = '0'): string {
  const raw = cleanPowerText(value)
  if (!raw) return emptyValue
  const n = parseLensPower(raw)
  if (n == null) return raw.startsWith('+') ? raw.slice(1) : raw
  if (n === 0 || Object.is(n, -0)) return '0'
  return String(-Math.abs(n))
}

function normalizeEye(value: unknown): string {
  return String(value ?? '').trim().toUpperCase()
}

export function normalizeLensStockKey(input: LensStockKeyInput): LensStockKey {
  const addPower = normalizeLensPower(input.addPower, '')
  const eye = normalizeEye(input.eye)
  const isMulti = addPower !== '' || eye !== ''
  return {
    productId: Number(input.productId),
    sph: normalizeLensPower(input.sph, '0'),
    cyl: isMulti ? '' : normalizeCylinderPower(input.cyl ?? '0', '0'),
    addPower,
    eye
  }
}

function lensStockMapKey(key: Omit<LensStockKey, 'productId'>): string {
  return `${key.sph}|${key.cyl}|${key.addPower}|${key.eye}`
}

function rowMatchesKey(row: LensStockDbRow, key: LensStockKey): boolean {
  if (normalizeLensPower(row.sph, '0') !== key.sph) return false

  const rowAddPower = normalizeLensPower(row.add_power, '')
  const rowEye = normalizeEye(row.eye)
  if (key.addPower !== '' || key.eye !== '') {
    return rowAddPower === key.addPower && rowEye === key.eye
  }

  return rowAddPower === '' && rowEye === '' && normalizeCylinderPower(row.cyl ?? '0', '0') === key.cyl
}

function lensRowsForKey(db: Database.Database, key: LensStockKey): LensStockDbRow[] {
  const rows = db
    .prepare('SELECT id, sph, cyl, add_power, eye, quantity FROM lens_stock WHERE product_id = ?')
    .all(key.productId) as LensStockDbRow[]
  return rows.filter((row) => rowMatchesKey(row, key))
}

function writeLensStockQuantity(db: Database.Database, key: LensStockKey, qty: number): void {
  const deleteRow = db.prepare('DELETE FROM lens_stock WHERE id = ?')
  for (const row of lensRowsForKey(db, key)) deleteRow.run(row.id)

  if (qty <= 0) return
  db.prepare(
    `INSERT INTO lens_stock (product_id, sph, cyl, add_power, eye, quantity)
     VALUES (@productId, @sph, @cyl, @addPower, @eye, @qty)
     ON CONFLICT(product_id, sph, cyl, add_power, eye) DO UPDATE SET quantity = @qty`
  ).run({ ...key, qty })
}

export function getLensStockQuantity(db: Database.Database, input: LensStockKeyInput): number {
  const key = normalizeLensStockKey(input)
  return lensRowsForKey(db, key).reduce((sum, row) => sum + (Number(row.quantity) || 0), 0)
}

export function setLensStockQuantity(
  db: Database.Database,
  input: LensStockKeyInput,
  qty: number
): { key: LensStockKey; oldQty: number; newQty: number } {
  const key = validatedLensStockKey(db, input)
  const oldQty = lensRowsForKey(db, key).reduce((sum, row) => sum + (Number(row.quantity) || 0), 0)
  const newQty = integerValue(qty, 'Số lượng tồn tròng')
  writeLensStockQuantity(db, key, newQty)
  return { key, oldQty, newQty }
}

export function adjustLensStockQuantity(
  db: Database.Database,
  input: LensStockKeyInput,
  delta: number,
  allowInactive = false
): { key: LensStockKey; oldQty: number; newQty: number } {
  const key = validatedLensStockKey(db, input, allowInactive)
  const oldQty = lensRowsForKey(db, key).reduce((sum, row) => sum + (Number(row.quantity) || 0), 0)
  const change = integerValue(delta, 'Số lượng thay đổi', -Number.MAX_SAFE_INTEGER)
  const newQty = integerValue(oldQty + change, 'Tồn sau thay đổi')
  if (newQty < 0) throw new Error('Không đủ tồn tròng theo số độ')
  writeLensStockQuantity(db, key, newQty)
  return { key, oldQty, newQty }
}

/** Validation applies to new mutations; legacy normalization remains read-compatible. */
export function validatedLensStockKey(db: Database.Database, input: LensStockKeyInput, allowInactive = false): LensStockKey {
  referenceId(db, 'products', input.productId, 'sản phẩm tròng', false)
  const product = db.prepare(`SELECT p.status, p.lens_type AS lensType, c.group_name AS groupName
    FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=?`).get(input.productId) as {
    status: string; lensType: string | null; groupName: string | null
  }
  if (product.groupName !== 'Tròng') throw new Error('Sản phẩm không thuộc nhóm Tròng')
  if (!allowInactive && product.status === 'inactive') throw new Error('Sản phẩm tròng đã ngừng kinh doanh')
  if (input.sph == null || String(input.sph).trim() === '') throw new Error('Cần nhập SPH của tròng')
  for (const [label, value] of [['SPH', input.sph], ['CYL', input.cyl], ['ADD', input.addPower]] as const) {
    if (value == null || String(value).trim() === '') continue
    if ((typeof value !== 'string' && typeof value !== 'number') || parseLensPower(value) == null) {
      throw new Error(`${label} phải là số độ hợp lệ`)
    }
  }
  const key = normalizeLensStockKey(input)
  if (product.lensType === 'multi') {
    if (!key.addPower || (key.eye !== 'L' && key.eye !== 'R')) throw new Error('Tròng đa/hai tròng cần ADD và mắt L/R')
    if ((parseLensPower(key.addPower) ?? 0) <= 0) throw new Error('ADD phải lớn hơn 0')
    if (input.cyl != null && String(input.cyl).trim() !== '' && parseLensPower(input.cyl) !== 0) {
      throw new Error('Tồn đa/hai tròng dùng SPH, ADD và mắt; không nhận CYL')
    }
  } else if (key.addPower || key.eye) throw new Error('Đơn tròng không nhận ADD hoặc mắt L/R trong khóa tồn')
  return key
}

/** Interpret shorthand only at the new-entry boundary, never on saved stock keys. */
export function newLensStockKey(db: Database.Database, input: LensStockKeyInput): LensStockKey {
  return validatedLensStockKey(db, { ...input, sph: normalizePowerInput(input.sph),
    cyl: normalizePowerInput(input.cyl), addPower: normalizePowerInput(input.addPower) })
}

export function normalizeLensStockRows(rows: LensStockSummaryRow[]): LensStockSummaryRow[] {
  const grouped = new Map<string, LensStockSummaryRow>()
  for (const row of rows) {
    const key = normalizeLensStockKey({
      productId: 0,
      sph: row.sph,
      cyl: row.cyl,
      addPower: row.add_power,
      eye: row.eye
    })
    const mapKey = lensStockMapKey(key)
    const current = grouped.get(mapKey)
    if (current) current.quantity += Number(row.quantity) || 0
    else grouped.set(mapKey, { sph: key.sph, cyl: key.cyl, add_power: key.addPower, eye: key.eye, quantity: Number(row.quantity) || 0 })
  }

  return [...grouped.values()]
    .filter((row) => row.quantity !== 0)
    .sort(
      (a, b) =>
        (parseLensPower(a.add_power) ?? 0) - (parseLensPower(b.add_power) ?? 0) ||
        a.eye.localeCompare(b.eye) ||
        (parseLensPower(a.cyl) ?? 0) - (parseLensPower(b.cyl) ?? 0) ||
        (parseLensPower(a.sph) ?? 0) - (parseLensPower(b.sph) ?? 0)
    )
}

export function normalizeAllLensStockRows(db: Database.Database): number {
  const rows = db
    .prepare(
      `SELECT id, product_id AS productId, sph, cyl, add_power AS addPower, eye, quantity
       FROM lens_stock ls
       WHERE EXISTS (SELECT 1 FROM products p WHERE p.id = ls.product_id)`
    )
    .all() as {
    id: number
    productId: number
    sph: string
    cyl: string
    addPower: string
    eye: string
    quantity: number
  }[]

  const grouped = new Map<
    string,
    { key: LensStockKey; quantity: number }
  >()
  let needsRewrite = false

  for (const row of rows) {
    const key = normalizeLensStockKey({
      productId: row.productId,
      sph: row.sph,
      cyl: row.cyl,
      addPower: row.addPower,
      eye: row.eye
    })
    if (key.sph !== row.sph || key.cyl !== row.cyl || key.addPower !== row.addPower || key.eye !== row.eye) {
      needsRewrite = true
    }
    const mapKey = `${key.productId}|${key.sph}|${key.cyl}|${key.addPower}|${key.eye}`
    const current = grouped.get(mapKey)
    if (current) {
      current.quantity += Number(row.quantity) || 0
      needsRewrite = true
    } else {
      grouped.set(mapKey, { key, quantity: Number(row.quantity) || 0 })
    }
  }

  const normalized = [...grouped.values()]
  if (normalized.length !== rows.length) needsRewrite = true
  if (!needsRewrite) return 0

  const rewrite = db.transaction(() => {
    const deleteRow = db.prepare('DELETE FROM lens_stock WHERE id = ?')
    for (const row of rows) deleteRow.run(row.id)
    const insert = db.prepare(
      `INSERT INTO lens_stock (product_id, sph, cyl, add_power, eye, quantity)
       VALUES (@productId, @sph, @cyl, @addPower, @eye, @quantity)`
    )
    for (const row of normalized) insert.run({ ...row.key, quantity: row.quantity })
  })
  rewrite()
  return rows.length - normalized.length
}

/** Đồng bộ tồn của 1 loại tròng = tổng tồn theo độ (lens_stock), không cho âm. */
export function resyncTrongInventory(db: Database.Database, productId: number): void {
  const total = (
    db.prepare('SELECT COALESCE(SUM(MAX(quantity,0)),0) AS s FROM lens_stock WHERE product_id = ?').get(productId) as {
      s: number
    }
  ).s
  // The degree matrix belongs to the product, so carry its total once, on the
  // first variant. Writing it to every variant multiplied stock on startup.
  const variants = db.prepare('SELECT id FROM variants WHERE product_id = ? ORDER BY id').all(productId) as { id: number }[]
  if (!variants.length) throw new Error('Sản phẩm tròng thiếu biến thể để đồng bộ tồn')
  const write = db.transaction(() => {
    const upsert = db.prepare(`INSERT INTO inventory (variant_id, quantity) VALUES (?, ?)
      ON CONFLICT(variant_id) DO UPDATE SET quantity=excluded.quantity`)
    variants.forEach((variant, index) => upsert.run(variant.id, index === 0 ? total : 0))
  })
  write()
}

// ===== Kiểm tra số độ bị thiếu (dùng cho cảnh báo "Sắp hết hàng" của Tròng) =====

function keyOf(v: number): number {
  return Math.round(v * 100)
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

/** Dải Cận (không loạn): 0 → -10.00, bước 0.25. */
function canRange(): number[] {
  const vals: number[] = []
  for (let i = 0; i <= 40; i++) vals.push(round2(-i * 0.25))
  return vals
}

/** Dải Viễn (không loạn): 0.25 → 10.00, bước 0.25. (0.00 đã tính trong dải Cận) */
function vienRange(): number[] {
  const vals: number[] = []
  for (let i = 1; i <= 40; i++) vals.push(round2(i * 0.25))
  return vals
}

/** Dải Loạn: -0.25 → -2.00, bước 0.25. (0.00 không tính là loạn) */
function cylRange(): number[] {
  const vals: number[] = []
  for (let i = 1; i <= 8; i++) vals.push(round2(-i * 0.25))
  return vals
}

/** Độ cầu (trị tuyệt đối) cho Cận loạn/Viễn loạn: 0 → 5.00, bước 0.25. */
function sphAbsRangeForAstig(): number[] {
  const vals: number[] = []
  for (let i = 0; i <= 20; i++) vals.push(round2(i * 0.25))
  return vals
}

function fmtSphLabel(v: number): string {
  if (v === 0) return '0.00'
  const txt = Math.abs(v).toFixed(2)
  return v < 0 ? `Cận ${txt}` : `Viễn ${txt}`
}

export interface MissingSingleDegree {
  sph: number
  label: string
}

export interface MissingAstigDegree {
  sph: number
  cyl: number
  label: string
}

export interface MissingSingleResult {
  can: MissingSingleDegree[]
  vien: MissingSingleDegree[]
  canLoan: MissingAstigDegree[]
  vienLoan: MissingAstigDegree[]
}

/**
 * Đơn tròng: chia 4 nhóm — Cận, Viễn (không loạn, 0→10, bước 0.25),
 * Cận loạn, Viễn loạn (loạn 0→-2.00, độ cầu trị tuyệt đối 0→5.00, bước 0.25).
 * Trả về những độ có tồn = 0 hoặc chưa từng nhập, đã chia sẵn theo 4 nhóm.
 */
export function findMissingSingleDegrees(db: Database.Database, productId: number): MissingSingleResult {
  const rows = db
    .prepare(`SELECT sph, cyl, quantity FROM lens_stock WHERE product_id = ? AND add_power = ''`)
    .all(productId) as { sph: string; cyl: string; quantity: number }[]

  const haveNoAstig = new Map<number, number>()
  const haveAstig = new Map<string, number>() // key: sph|cyl

  for (const r of rows) {
    const cylNum = parseLensPower(normalizeCylinderPower(r.cyl)) ?? 0
    if (!cylNum) {
      const k = keyOf(parseLensPower(r.sph) ?? 0)
      haveNoAstig.set(k, (haveNoAstig.get(k) ?? 0) + r.quantity)
    } else {
      const key = `${keyOf(parseLensPower(r.sph) ?? 0)}|${keyOf(cylNum)}`
      haveAstig.set(key, (haveAstig.get(key) ?? 0) + r.quantity)
    }
  }

  const can: MissingSingleDegree[] = []
  for (const v of canRange()) {
    if ((haveNoAstig.get(keyOf(v)) ?? 0) <= 0) can.push({ sph: v, label: fmtSphLabel(v) })
  }

  const vien: MissingSingleDegree[] = []
  for (const v of vienRange()) {
    if ((haveNoAstig.get(keyOf(v)) ?? 0) <= 0) vien.push({ sph: v, label: fmtSphLabel(v) })
  }

  const canLoan: MissingAstigDegree[] = []
  const vienLoan: MissingAstigDegree[] = []
  for (const cyl of cylRange()) {
    for (const sphAbs of sphAbsRangeForAstig()) {
      // Cận loạn (sph <= 0)
      const sphCan = round2(-sphAbs)
      const keyCan = `${keyOf(sphCan)}|${keyOf(cyl)}`
      if ((haveAstig.get(keyCan) ?? 0) <= 0) {
        canLoan.push({ sph: sphCan, cyl, label: `${fmtSphLabel(sphCan)} / Loạn ${Math.abs(cyl).toFixed(2)}` })
      }
      // Viễn loạn (sph > 0, bỏ qua 0 để tránh trùng với Cận loạn)
      if (sphAbs > 0) {
        const sphVien = round2(sphAbs)
        const keyVien = `${keyOf(sphVien)}|${keyOf(cyl)}`
        if ((haveAstig.get(keyVien) ?? 0) <= 0) {
          vienLoan.push({ sph: sphVien, cyl, label: `${fmtSphLabel(sphVien)} / Loạn ${Math.abs(cyl).toFixed(2)}` })
        }
      }
    }
  }

  return { can, vien, canLoan, vienLoan }
}

export interface MissingMultiDegree {
  sph: string
  addPower: string
  eye: 'L' | 'R'
  label: string
}

/**
 * Đa tròng / Hai tròng: dựng lại ĐẦY ĐỦ lưới (mọi độ trên (sph) × mọi độ dưới (add_power) đã từng
 * xuất hiện ở sản phẩm này) × 2 mắt. Ô nào có tồn <= 0 đều báo thiếu — kể cả khi chỉ thiếu 1 bên mắt.
 * Sắp xếp tăng dần theo độ dưới (add_power); nếu trùng thì tăng dần theo độ trên (sph).
 */
export function findMissingMultiDegrees(db: Database.Database, productId: number): MissingMultiDegree[] {
  const rows = db
    .prepare(`SELECT sph, add_power AS addPower, eye, quantity FROM lens_stock WHERE product_id = ? AND add_power <> ''`)
    .all(productId) as { sph: string; addPower: string; eye: string; quantity: number }[]

  const sphSet = new Set<string>()
  const addSet = new Set<string>()
  const have = new Map<string, number>() // key: sph|addPower|eye

  for (const r of rows) {
    const sph = normalizeLensPower(r.sph, '0')
    const addPower = normalizeLensPower(r.addPower, '')
    const eye = normalizeEye(r.eye)
    if (eye !== 'L' && eye !== 'R') continue
    sphSet.add(sph)
    addSet.add(addPower)
    const key = `${sph}|${addPower}|${eye}`
    have.set(key, (have.get(key) ?? 0) + r.quantity)
  }

  const sphs = [...sphSet].sort((a, b) => (parseLensPower(a) ?? 0) - (parseLensPower(b) ?? 0))
  const adds = [...addSet].sort((a, b) => (parseLensPower(a) ?? 0) - (parseLensPower(b) ?? 0))

  const missing: MissingMultiDegree[] = []
  for (const addPower of adds) {
    for (const sph of sphs) {
      for (const eye of ['L', 'R'] as const) {
        const qty = have.get(`${sph}|${addPower}|${eye}`) ?? 0
        if (qty <= 0) {
          missing.push({ sph, addPower, eye, label: `${sph}/${addPower}` })
        }
      }
    }
  }
  return missing
}
