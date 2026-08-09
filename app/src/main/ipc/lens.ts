import { ipcMain } from 'electron'
import type Database from 'better-sqlite3'
import { rawDb } from '../db'
import { logStockOutAdjustment } from '../lib/adjust'
import { logActivity } from '../lib/activityLog'
import {
  adjustLensStockQuantity,
  findMissingMultiDegrees,
  findMissingSingleDegrees,
  normalizeLensStockRows,
  parseLensPower,
  resyncTrongInventory,
  setLensStockQuantity
} from '../lib/lens'

function fmtDeg(sph: string, cyl: string, addPower: string, eye: string): string {
  if (addPower) return `Cận ${sph} · ADD ${addPower}${eye ? ` (${eye})` : ''}`
  return `Cận ${sph} / Loạn ${cyl || '0'}`
}

interface LensStockBatchEntry {
  sph: string
  cyl?: string
  addPower?: string
  eye?: string
  delta: number
}

interface LensStockInProduct {
  productName: string
  costPrice: number
  variantId: number
}

function localISODate(): string {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

function getLensStockInProduct(db: Database.Database, productId: number): LensStockInProduct {
  const product = db
    .prepare(
      `SELECT p.name AS productName, p.cost_price AS costPrice, v.id AS variantId
       FROM products p
       JOIN variants v ON v.product_id = p.id
       WHERE p.id = ?
       ORDER BY v.id
       LIMIT 1`
    )
    .get(productId) as LensStockInProduct | undefined
  if (!product) throw new Error('Không tìm thấy sản phẩm tròng hoặc biến thể sản phẩm')
  return product
}

function addLensStockInForSetIncrease(
  db: Database.Database,
  args: {
    productId: number
    key: { sph: string; cyl: string; addPower: string; eye: string }
    oldQty: number
    newQty: number
  }
): { stockInId: number | null; total: number } {
  const deltaQty = args.newQty - args.oldQty
  if (deltaQty <= 0) return { stockInId: null, total: 0 }

  const product = getLensStockInProduct(db, Number(args.productId))
  const cost = Number(product.costPrice) || 0
  const total = deltaQty * cost
  const r = db
    .prepare('INSERT INTO stock_in (date, supplier_id, note, total) VALUES (?, NULL, ?, ?)')
    .run(localISODate(), `Đặt tồn tăng tròng theo độ: ${product.productName}`, total)
  const stockInId = Number(r.lastInsertRowid)
  const code = 'PN' + String(stockInId).padStart(5, '0')

  db.prepare(
    `INSERT INTO stock_in_items
       (stock_in_id, variant_id, quantity, cost_price, amount, sph, cyl, add_power, eye)
     VALUES
       (@stockInId, @variantId, @quantity, @costPrice, @amount, @sph, @cyl, @addPower, @eye)`
  ).run({
    stockInId,
    variantId: product.variantId,
    quantity: deltaQty,
    costPrice: cost,
    amount: total,
    sph: args.key.sph,
    cyl: args.key.cyl || null,
    addPower: args.key.addPower || null,
    eye: args.key.eye || null
  })

  logActivity(db, {
    entityType: 'stock_in',
    entityId: stockInId,
    entityName: code,
    action: 'create',
    field: 'quantity',
    oldValue: args.oldQty,
    newValue: args.newQty,
    note: `${product.productName}: đặt tồn ${args.oldQty} → ${args.newQty}, nhập bù ${deltaQty} - ${fmtDeg(args.key.sph, args.key.cyl, args.key.addPower, args.key.eye)}`
  })
  logActivity(db, {
    entityType: 'stock_in',
    entityId: stockInId,
    entityName: code,
    action: 'create',
    note: `Tạo phiếu nhập tròng ${code} từ đặt tồn: 1 dòng độ, tổng SL ${deltaQty}, tổng tiền ${total}`
  })

  return { stockInId, total }
}

function addLensStockBatch(
  db: Database.Database,
  args: { productId: number; entries: LensStockBatchEntry[]; note?: string | null }
): { ok: boolean; stockInId: number | null; total: number } {
  const productId = Number(args.productId)
  const entries = (args.entries ?? [])
    .map((entry) => ({ ...entry, delta: Math.round(Number(entry.delta) || 0) }))
    .filter((entry) => entry.delta !== 0)
  if (!entries.length) return { ok: true, stockInId: null, total: 0 }

  const product = getLensStockInProduct(db, productId)

  const positiveEntries = entries.filter((entry) => entry.delta > 0)
  const cost = Number(product.costPrice) || 0
  const total = positiveEntries.reduce((sum, entry) => sum + entry.delta * cost, 0)
  let stockInId: number | null = null
  let code = ''
  if (positiveEntries.length) {
    const r = db
      .prepare('INSERT INTO stock_in (date, supplier_id, note, total) VALUES (?, NULL, ?, ?)')
      .run(localISODate(), args.note ?? `Nhập tròng theo độ: ${product.productName}`, total)
    stockInId = Number(r.lastInsertRowid)
    code = 'PN' + String(stockInId).padStart(5, '0')
  }

  const insItem = db.prepare(
    `INSERT INTO stock_in_items
       (stock_in_id, variant_id, quantity, cost_price, amount, sph, cyl, add_power, eye)
     VALUES
       (@stockInId, @variantId, @quantity, @costPrice, @amount, @sph, @cyl, @addPower, @eye)`
  )

  let totalQty = 0
  for (const entry of entries) {
    const result = adjustLensStockQuantity(db, {
      productId,
      sph: entry.sph,
      cyl: entry.cyl,
      addPower: entry.addPower,
      eye: entry.eye
    }, entry.delta)
    if (stockInId && entry.delta > 0) {
      totalQty += entry.delta
      insItem.run({
        stockInId,
        variantId: product.variantId,
        quantity: entry.delta,
        costPrice: cost,
        amount: entry.delta * cost,
        sph: result.key.sph,
        cyl: result.key.cyl || null,
        addPower: result.key.addPower || null,
        eye: result.key.eye || null
      })
      logActivity(db, {
        entityType: 'stock_in',
        entityId: stockInId,
        entityName: code,
        action: 'create',
        field: 'quantity',
        oldValue: result.oldQty,
        newValue: result.newQty,
        note: `${product.productName}: nhập ${entry.delta} - ${fmtDeg(result.key.sph, result.key.cyl, result.key.addPower, result.key.eye)}`
      })
    }
  }

  resyncTrongInventory(db, productId)
  if (stockInId) {
    logActivity(db, {
      entityType: 'stock_in',
      entityId: stockInId,
      entityName: code,
      action: 'create',
      note: `Tạo phiếu nhập tròng ${code}: ${positiveEntries.length} dòng độ, tổng SL ${totalQty}, tổng tiền ${total}`
    })
  }

  return { ok: true, stockInId, total }
}

export function registerLens(): void {
  // Tồn theo số độ của 1 loại tròng.
  //  • Đơn tròng: trả về sph (Cận) + cyl (Loạn).
  //  • Đa/hai tròng: trả về sph (Cận) + add_power (ADD) + eye (L/R).
  ipcMain.handle('lens:byProduct', (_e, productId) =>
    normalizeLensStockRows(
      rawDb()
        .prepare(
          `SELECT sph, cyl, add_power AS add_power, eye, quantity FROM lens_stock
           WHERE product_id = ? AND quantity <> 0`
        )
        .all(productId) as { sph: string; cyl: string; add_power: string; eye: string; quantity: number }[]
    )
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
      const sph = parseLensPower(o.sph)
      if (sph != null) {
        where.push('CAST(sph AS REAL) = @sph')
        params.sph = sph
      }
    }
    if (o.cyl != null && String(o.cyl).trim() !== '') {
      const cyl = parseLensPower(o.cyl)
      if (cyl != null) {
        where.push('CAST(cyl AS REAL) = @cyl')
        params.cyl = cyl
      }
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
    const run = db.transaction(() => {
      const deltaQty = Math.round(Number(delta) || 0)
      const result = adjustLensStockQuantity(db, {
        productId,
        sph,
        cyl,
        addPower,
        eye
      }, deltaQty)
      resyncTrongInventory(db, productId)
      if (deltaQty > 0) {
        const pname = (db.prepare('SELECT name FROM products WHERE id = ?').get(productId) as { name: string } | undefined)?.name ?? ''
        logActivity(db, {
          entityType: 'stock_in',
          entityId: productId,
          entityName: pname,
          action: 'adjust',
          field: 'quantity',
          oldValue: result.oldQty,
          newValue: result.newQty,
          note: `Nhập tồn tròng theo độ: ${pname} - ${fmtDeg(result.key.sph, result.key.cyl, result.key.addPower, result.key.eye)}; +${deltaQty}`
        })
      }
      return { ok: true }
    })
    return run()
  })

  // Nhập thêm nhiều độ trong một phiếu nhập.
  ipcMain.handle('lens:addStockBatch', (_e, args) => {
    const { productId, entries, note } = args as { productId: number; entries: LensStockBatchEntry[]; note?: string | null }
    const db = rawDb()
    const run = db.transaction(() => addLensStockBatch(db, { productId, entries, note }))
    return run()
  })

  // Đặt tồn tuyệt đối cho 1 độ. Nếu tăng thì ghi phiếu nhập phần chênh lệch, nếu giảm thì ghi xuất kho điều chỉnh.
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
      const result = setLensStockQuantity(db, {
        productId,
        sph,
        cyl,
        addPower,
        eye
      }, Number(qty) || 0)
      const { key, oldQty: oldQ, newQty: nq } = result
      resyncTrongInventory(db, productId)
      if (nq > oldQ) {
        addLensStockInForSetIncrease(db, {
          productId,
          key,
          oldQty: oldQ,
          newQty: nq
        })
      } else if (nq < oldQ) {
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
