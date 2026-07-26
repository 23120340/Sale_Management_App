import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { logStockOutAdjustment } from '../lib/adjust'
import { resyncTrongInventory, findMissingSingleDegrees, findMissingMultiDegrees } from '../lib/lens'

function fmtDeg(sph: string, cyl: string, addPower: string, eye: string): string {
  if (addPower) return `Cận ${sph} · ADD ${addPower}${eye ? ` (${eye})` : ''}`
  return `Cận ${sph} / Loạn ${cyl || '0'}`
}

export function registerLens(): void {
  // Tồn theo số độ của 1 loại tròng.
  //  • Đơn tròng: trả về sph (Cận) + cyl (Loạn).
  //  • Đa/hai tròng: trả về sph (Cận) + add_power (ADD) + eye (L/R).
  ipcMain.handle('lens:byProduct', (_e, productId) =>
    rawDb()
      .prepare(
        `SELECT sph, cyl, add_power AS add_power, eye, quantity FROM lens_stock
         WHERE product_id = ? AND quantity <> 0
         ORDER BY CAST(add_power AS REAL), eye, CAST(cyl AS REAL), CAST(sph AS REAL)`
      )
      .all(productId)
  )

  // Lọc loại tròng theo nhóm độ + (tùy chọn) Cận/Loạn cụ thể -> danh sách product_id
  ipcMain.handle('lens:matchProducts', (_e, opts) => {
    const o = (opts ?? {}) as { group?: string; sph?: string; cyl?: string }
    const where: string[] = ['quantity > 0', "add_power = ''"]
    const params: Record<string, unknown> = {}
    if (o.group === 'can') where.push('CAST(sph AS REAL) <= 0 AND CAST(cyl AS REAL) = 0')
    else if (o.group === 'vien') where.push('CAST(sph AS REAL) > 0 AND CAST(cyl AS REAL) = 0')
    else if (o.group === 'can_loan') where.push('CAST(sph AS REAL) <= 0 AND CAST(cyl AS REAL) <> 0')
    else if (o.group === 'vien_loan') where.push('CAST(sph AS REAL) > 0 AND CAST(cyl AS REAL) <> 0')
    if (o.sph != null && String(o.sph).trim() !== '') {
      where.push('CAST(sph AS REAL) = CAST(@sph AS REAL)')
      params.sph = String(o.sph).trim()
    }
    if (o.cyl != null && String(o.cyl).trim() !== '') {
      where.push('CAST(cyl AS REAL) = CAST(@cyl AS REAL)')
      params.cyl = String(o.cyl).trim()
    }
    return (
      rawDb()
        .prepare(`SELECT DISTINCT product_id AS id FROM lens_stock WHERE ${where.join(' AND ')}`)
        .all(params) as { id: number }[]
    ).map((r) => r.id)
  })

  // Nhập thêm (delta > 0) hoặc điều chỉnh tồn 1 độ
  ipcMain.handle('lens:addStock', (_e, args) => {
    const { productId, sph, cyl, addPower, eye, delta } = args as {
      productId: number
      sph: string
      cyl?: string
      addPower?: string
      eye?: string
      delta: number
    }
    const db = rawDb()
    db.prepare(
      `INSERT INTO lens_stock (product_id, sph, cyl, add_power, eye, quantity)
       VALUES (@productId, @sph, @cyl, @addPower, @eye, @delta)
       ON CONFLICT(product_id, sph, cyl, add_power, eye) DO UPDATE SET quantity = quantity + @delta`
    ).run({
      productId,
      sph: String(sph),
      cyl: String(cyl ?? ''),
      addPower: String(addPower ?? ''),
      eye: String(eye ?? ''),
      delta: Number(delta) || 0
    })
    resyncTrongInventory(db, productId)
    return { ok: true }
  })

  // Đặt tồn tuyệt đối cho 1 độ. Nếu GIẢM so với tồn cũ -> ghi vào Xuất kho.
  ipcMain.handle('lens:setStock', (_e, args) => {
    const { productId, sph, cyl, addPower, eye, qty } = args as {
      productId: number
      sph: string
      cyl?: string
      addPower?: string
      eye?: string
      qty: number
    }
    const db = rawDb()
    const run = db.transaction(() => {
      const key = {
        productId,
        sph: String(sph),
        cyl: String(cyl ?? ''),
        addPower: String(addPower ?? ''),
        eye: String(eye ?? '')
      }
      const cur = db
        .prepare(
          `SELECT quantity AS q FROM lens_stock
           WHERE product_id=@productId AND sph=@sph AND cyl=@cyl AND add_power=@addPower AND eye=@eye`
        )
        .get(key) as { q: number } | undefined
      const oldQ = cur ? cur.q : 0
      const nq = Math.max(0, Number(qty) || 0)
      db.prepare(
        `INSERT INTO lens_stock (product_id, sph, cyl, add_power, eye, quantity)
         VALUES (@productId, @sph, @cyl, @addPower, @eye, @qty)
         ON CONFLICT(product_id, sph, cyl, add_power, eye) DO UPDATE SET quantity = @qty`
      ).run({ ...key, qty: nq })
      resyncTrongInventory(db, productId)
      if (nq < oldQ) {
        const v = db.prepare('SELECT id FROM variants WHERE product_id = ? ORDER BY id LIMIT 1').get(productId) as
          | { id: number }
          | undefined
        const pname = (db.prepare('SELECT name FROM products WHERE id = ?').get(productId) as { name: string } | undefined)?.name ?? ''
        logStockOutAdjustment(db, {
          variantId: v ? v.id : null,
          lineType: 'Tròng',
          quantity: oldQ - nq,
          note: `Điều chỉnh tồn tròng: ${pname} — ${fmtDeg(key.sph, key.cyl, key.addPower, key.eye)} (${oldQ} → ${nq})`,
          sph: key.sph,
          cyl: key.cyl || null,
          addPower: key.addPower || null,
          eye: key.eye || null
        })
      }
      return { ok: true }
    })
    return run()
  })

  // Danh sách độ bị thiếu của 1 loại tròng cụ thể
  ipcMain.handle('lens:missingDegrees', (_e, args) => {
    const { productId, lensType } = args as { productId: number; lensType: string | null }
    const db = rawDb()
    if (lensType === 'multi') {
      return { kind: 'multi' as const, items: findMissingMultiDegrees(db, productId) }
    }
    return { kind: 'single' as const, groups: findMissingSingleDegrees(db, productId) }
  })

  // Danh sách product_id (tròng) hiện có ít nhất 1 độ bị thiếu — dùng cho nút "Sắp hết hàng"
  ipcMain.handle('lens:productsWithMissingDegrees', () => {
    const db = rawDb()
    const products = db
      .prepare(
        `SELECT p.id, p.lens_type AS lensType FROM products p
         JOIN categories c ON c.id = p.category_id WHERE c.group_name = 'Tròng'`
      )
      .all() as { id: number; lensType: string | null }[]
    const ids: number[] = []
    for (const p of products) {
      if (p.lensType === 'multi') {
        if (findMissingMultiDegrees(db, p.id).length > 0) ids.push(p.id)
      } else {
        const g = findMissingSingleDegrees(db, p.id)
        if (g.can.length + g.vien.length + g.canLoan.length + g.vienLoan.length > 0) ids.push(p.id)
      }
    }
    return ids
  })
}
