import { ipcMain } from 'electron'
import { rawDb } from '../db'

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

      for (const it of items) {
        const qty = Number(it.quantity) || 0
        const cost = Number(it.costPrice) || 0
        insItem.run(stockInId, it.variantId, qty, cost, qty * cost)
        updInv.run(qty, it.variantId)
        if (cost > 0) updCost.run(cost, it.variantId)
      }

      if (p.supplierId) {
        db.prepare(
          'INSERT INTO supplier_debts (stock_in_id, supplier_id, payable, paid, remaining) VALUES (?, ?, ?, ?, ?)'
        ).run(stockInId, p.supplierId, total, 0, total)
      }

      return { id: stockInId, total }
    })
    return run(d)
  })
}
