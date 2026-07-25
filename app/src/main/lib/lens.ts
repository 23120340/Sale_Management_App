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

/** Dải độ chuẩn: Cận 0 → -2.00 và Viễn 0 → +2.00, bước 0.25 (17 mức, không tính Loạn). */
function standardSphRange(): number[] {
  const vals: number[] = []
  for (let i = 0; i <= 8; i++) vals.push(-i * 0.25) // 0, -0.25, ..., -2.00
  for (let i = 1; i <= 8; i++) vals.push(i * 0.25) // 0.25, ..., 2.00
  return vals
}

function fmtDegLabel(v: number): string {
  if (v === 0) return '0.00'
  const txt = Math.abs(v).toFixed(2)
  return v < 0 ? `Cận ${txt}` : `Viễn ${txt}`
}

export interface MissingSingleDegree {
  sph: number
  label: string
}

export interface MissingMultiDegree {
  sph: string
  addPower: string
  eye: string
  label: string
}

/**
 * Đơn tròng: so dải độ chuẩn (Cận 0→-2.00, Viễn 0→+2.00, bước 0.25) với tồn thực tế.
 * Trả về những độ có tồn = 0 hoặc chưa từng nhập. (Không tính Loạn.)
 */
export function findMissingSingleDegrees(db: Database.Database, productId: number): MissingSingleDegree[] {
  const rows = db
    .prepare(
      `SELECT sph, quantity FROM lens_stock
       WHERE product_id = ? AND add_power = '' AND (cyl = '' OR cyl = '0')`
    )
    .all(productId) as { sph: string; quantity: number }[]

  const have = new Map<number, number>()
  for (const r of rows) {
    const k = keyOf(Number(r.sph))
    have.set(k, (have.get(k) ?? 0) + r.quantity)
  }

  const missing: MissingSingleDegree[] = []
  for (const v of standardSphRange()) {
    const qty = have.get(keyOf(v)) ?? 0
    if (qty <= 0) missing.push({ sph: v, label: fmtDegLabel(v) })
  }
  return missing
}

/**
 * Đa tròng / Hai tròng: dựng lại ĐẦY ĐỦ lưới (mọi Cận × mọi ADD đã từng xuất hiện ở sản phẩm này) × 2 mắt,
 * giống hệt cách LensStockModal dựng ma trận. Ô nào có tồn <= 0 (kể cả ô hoàn toàn chưa nhập / ô trống "·")
 * đều được báo là thiếu — kể cả khi chỉ thiếu 1 bên mắt (Trái hoặc Phải).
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
          missing.push({
            sph,
            addPower,
            eye,
            label: `Cận ${sph} · ADD ${addPower} (${eye === 'L' ? 'Trái' : 'Phải'})`
          })
        }
      }
    }
  }
  return missing
}