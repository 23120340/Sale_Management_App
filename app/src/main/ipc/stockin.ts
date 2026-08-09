import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { logActivity } from '../lib/activityLog'

export function registerStockIn(): void {
  ipcMain.handle('stockin:list', () =>
    rawDb()
      .prepare(
        `SELECT si.id, si.date, si.total, si.note, s.name AS supplierName,
                (SELECT COUNT(*) FROM stock_in_items WHERE stock_in_id = si.id) AS lines,
                (SELECT COALESCE(SUM(quantity),0) FROM stock_in_items WHERE stock_in_id = si.id) AS qty
         FROM stock_in si
         LEFT JOIN suppliers s ON s.id = si.supplier_id
         ORDER BY si.id DESC`
      )
      .all()
  )

  ipcMain.handle('stockin:get', (_e, id: number) => {
    const db = rawDb()
    const stockIn = db
      .prepare(
        `SELECT si.id, si.date, si.total, si.note, si.created_at AS createdAt,
                s.id AS supplierId, s.name AS supplierName
         FROM stock_in si
         LEFT JOIN suppliers s ON s.id = si.supplier_id
         WHERE si.id = ?`
      )
      .get(id)
    if (!stockIn) return null
    const items = db
      .prepare(
        `SELECT sii.id, sii.variant_id AS variantId, sii.quantity,
                sii.cost_price AS costPrice, sii.amount,
                sii.sph, sii.cyl, sii.add_power AS addPower, sii.eye,
                p.id AS productId, p.name AS productName,
                COALESCE(v.sku, p.sku) AS sku,
                b.name AS brandName, c.name AS categoryName,
                c.group_name AS categoryGroup
         FROM stock_in_items sii
         JOIN variants v ON v.id = sii.variant_id
         JOIN products p ON p.id = v.product_id
         LEFT JOIN brands b ON b.id = p.brand_id
         LEFT JOIN categories c ON c.id = p.category_id
         WHERE sii.stock_in_id = ?
         ORDER BY sii.id`
      )
      .all(id)
    return { stockIn, items }
  })

  ipcMain.handle('stockin:create', (_e, d) => {
    const db = rawDb()
    const run = db.transaction((p) => {
      const items: { variantId: number; quantity: number; costPrice: number }[] = p.items ?? []
      let total = 0
      for (const it of items) total += (Number(it.quantity) || 0) * (Number(it.costPrice) || 0)

      const r = db
        .prepare('INSERT INTO stock_in (date, supplier_id, note, total) VALUES (@date, @supplierId, @note, @total)')
        .run({ date: p.date ?? null, supplierId: p.supplierId ?? null, note: p.note ?? null, total })
      const stockInId = Number(r.lastInsertRowid)

      const insItem = db.prepare(
        'INSERT INTO stock_in_items (stock_in_id, variant_id, quantity, cost_price, amount) VALUES (?, ?, ?, ?, ?)'
      )
      const updInv = db.prepare('UPDATE inventory SET quantity = quantity + ? WHERE variant_id = ?')
      const updCost = db.prepare(
        'UPDATE products SET cost_price = ? WHERE id = (SELECT product_id FROM variants WHERE id = ?)'
      )
      const lineInfo = db.prepare(
        `SELECT p.id AS productId, p.name AS productName, COALESCE(v.sku, p.sku) AS sku,
                p.cost_price AS oldCost, COALESCE(i.quantity, 0) AS oldQty
         FROM variants v
         JOIN products p ON p.id = v.product_id
         LEFT JOIN inventory i ON i.variant_id = v.id
         WHERE v.id = ?`
      )
      const code = 'PN' + String(stockInId).padStart(5, '0')

      for (const it of items) {
        const qty = Number(it.quantity) || 0
        const cost = Number(it.costPrice) || 0
        const info = lineInfo.get(it.variantId) as
          | { productId: number; productName: string; sku: string | null; oldCost: number; oldQty: number }
          | undefined
        insItem.run(stockInId, it.variantId, qty, cost, qty * cost)
        updInv.run(qty, it.variantId)
        if (cost > 0) updCost.run(cost, it.variantId)
        if (info) {
          logActivity(db, {
            entityType: 'stock_in',
            entityId: stockInId,
            entityName: code,
            action: 'create',
            field: 'quantity',
            oldValue: info.oldQty,
            newValue: info.oldQty + qty,
            note: `${info.productName}${info.sku ? ` (${info.sku})` : ''}: nhập ${qty}, giá nhập ${cost}, thành tiền ${qty * cost}`
          })
          if (cost > 0 && Number(info.oldCost || 0) !== cost) {
            logActivity(db, {
              entityType: 'stock_in',
              entityId: stockInId,
              entityName: code,
              action: 'update',
              field: 'cost_price',
              oldValue: info.oldCost,
              newValue: cost,
              note: `Cập nhật giá nhập theo phiếu ${code}: ${info.productName}`
            })
          }
        }
      }

      if (p.supplierId) {
        db.prepare(
          'INSERT INTO supplier_debts (stock_in_id, supplier_id, payable, paid, remaining) VALUES (?, ?, ?, ?, ?)'
        ).run(stockInId, p.supplierId, total, 0, total)
      }

      logActivity(db, {
        entityType: 'stock_in',
        entityId: stockInId,
        entityName: code,
        action: 'create',
        note: `Tạo phiếu nhập ${code}: ${items.length} dòng, tổng SL ${items.reduce((s, it) => s + (Number(it.quantity) || 0), 0)}, tổng tiền ${total}`
      })

      return { id: stockInId, total }
    })
    return run(d)
  })
}
