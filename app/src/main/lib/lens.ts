import type Database from 'better-sqlite3'

/** Đồng bộ tồn của 1 loại tròng = tổng tồn theo độ (lens_stock), không cho âm. */
export function resyncTrongInventory(db: Database.Database, productId: number): void {
  const total = (
    db.prepare('SELECT COALESCE(SUM(MAX(quantity,0)),0) AS s FROM lens_stock WHERE product_id = ?').get(productId) as {
      s: number
    }
  ).s
  db.prepare('UPDATE inventory SET quantity = ? WHERE variant_id IN (SELECT id FROM variants WHERE product_id = ?)').run(
    total,
    productId
  )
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
    const cylNum = r.cyl ? Number(r.cyl) : 0
    if (!cylNum) {
      const k = keyOf(Number(r.sph))
      haveNoAstig.set(k, (haveNoAstig.get(k) ?? 0) + r.quantity)
    } else {
      const key = `${keyOf(Number(r.sph))}|${keyOf(cylNum)}`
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
    sphSet.add(r.sph)
    addSet.add(r.addPower)
    const key = `${r.sph}|${r.addPower}|${r.eye}`
    have.set(key, (have.get(key) ?? 0) + r.quantity)
  }

  const sphs = [...sphSet].sort((a, b) => parseFloat(a) - parseFloat(b))
  const adds = [...addSet].sort((a, b) => parseFloat(a) - parseFloat(b))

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