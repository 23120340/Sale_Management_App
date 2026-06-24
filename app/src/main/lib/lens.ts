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
