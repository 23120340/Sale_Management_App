import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { logFieldChanges } from '../lib/activityLog'

export function registerProducts(): void {
  ipcMain.handle('products:list', () =>
    rawDb()
      .prepare(
        `SELECT p.id, p.sku, p.name, p.material, p.gender, p.lens_type AS lensType,
                p.cost_price AS costPrice, p.sale_price AS salePrice, p.status,
                p.brand_id AS brandId, p.category_id AS categoryId, p.supplier_id AS supplierId,
                b.name AS brandName, c.name AS categoryName, c.group_name AS categoryGroup, s.name AS supplierName,
                COALESCE((SELECT SUM(i.quantity) FROM variants v
                          JOIN inventory i ON i.variant_id = v.id
                          WHERE v.product_id = p.id), 0) AS stock,
                COALESCE((SELECT SUM(i.min_quantity) FROM variants v
                          JOIN inventory i ON i.variant_id = v.id
                          WHERE v.product_id = p.id), 0) AS minStock
        FROM products p
        LEFT JOIN brands b ON b.id = p.brand_id
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN suppliers s ON s.id = p.supplier_id
        WHERE p.status <> 'inactive'
        ORDER BY p.id DESC`
      )
      .all()
  )

  ipcMain.handle('products:create', (_e, d) => {
    const db = rawDb()
    const run = db.transaction((p) => {
      const r = db
        .prepare(
          `INSERT INTO products
             (sku, name, brand_id, category_id, supplier_id, material, gender, lens_type, cost_price, sale_price, description)
           VALUES
             (@sku, @name, @brandId, @categoryId, @supplierId, @material, @gender, @lensType, @costPrice, @salePrice, @description)`
        )
        .run({
          sku: p.sku ?? null,
          name: p.name,
          brandId: p.brandId ?? null,
          categoryId: p.categoryId ?? null,
          supplierId: p.supplierId ?? null,
          material: p.material ?? null,
          gender: p.gender ?? null,
          lensType: p.lensType ?? null,
          costPrice: p.costPrice ?? 0,
          salePrice: p.salePrice ?? 0,
          description: p.description ?? null
        })
      const productId = Number(r.lastInsertRowid)
      const v = db
        .prepare('INSERT INTO variants (product_id, color, size, sku) VALUES (?, ?, ?, ?)')
        .run(productId, p.color ?? null, p.size ?? null, p.sku ?? null)
      const variantId = Number(v.lastInsertRowid)
      db.prepare('INSERT INTO inventory (variant_id, quantity, min_quantity) VALUES (?, ?, ?)').run(
        variantId,
        p.quantity ?? 0,
        p.minQuantity ?? 0
      )
      return { productId, variantId }
    })
    const out = run(d)
    return { id: out.productId, variantId: out.variantId }
  })

  ipcMain.handle('products:update', (_e, id, d) =>{
    const db = rawDb()
    const run = db.transaction(() => {
      const before = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined
      const after = db
        .prepare(
          `UPDATE products SET
             sku=@sku, name=@name, brand_id=@brandId, category_id=@categoryId, supplier_id=@supplierId,
             material=@material, gender=@gender, cost_price=@costPrice, sale_price=@salePrice, description=@description
           WHERE id=@id RETURNING *`
        )
        .get({
          id,
          sku: d.sku ?? null,
          name: d.name,
          brandId: d.brandId ?? null,
          categoryId: d.categoryId ?? null,
          supplierId: d.supplierId ?? null,
          material: d.material ?? null,
          gender: d.gender ?? null,
          costPrice: d.costPrice ?? 0,
          salePrice: d.salePrice ?? 0,
          description: d.description ?? null
        }) as Record<string, unknown> | undefined

      if (before && after) {
        logFieldChanges(db, 'product', id, String(after.name ?? before.name ?? ''), before, after, [
          'name',
          'sku',
          'cost_price',
          'sale_price',
          'material',
          'gender'
        ])
      }
      return after
    })
    return run()
  })

  ipcMain.handle('products:delete', (_e, id: number) => {
    const db = rawDb()
    const hist = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM invoice_items ii JOIN variants v ON v.id = ii.variant_id WHERE v.product_id = @id) AS salesCount,
          (SELECT COUNT(*) FROM stock_in_items si JOIN variants v ON v.id = si.variant_id WHERE v.product_id = @id) AS stockInCount`
      )
      .get({ id }) as { salesCount: number; stockInCount: number }

    if (hist.salesCount > 0 || hist.stockInCount > 0) {
      // Đã có lịch sử bán/nhập -> không xóa hẳn (sẽ vỡ báo cáo), chuyển ngừng kinh doanh
      db.prepare("UPDATE products SET status = 'inactive' WHERE id = ?").run(id)
      return { ok: true, softDeleted: true }
    }

    const run = db.transaction(() => {
      db.prepare('DELETE FROM inventory WHERE variant_id IN (SELECT id FROM variants WHERE product_id = ?)').run(id)
      db.prepare('DELETE FROM lens_stock WHERE product_id = ?').run(id)
      db.prepare('DELETE FROM variants WHERE product_id = ?').run(id)
      db.prepare('DELETE FROM products WHERE id = ?').run(id)
    })
    run()
    return { ok: true, softDeleted: false }
  })

  ipcMain.handle('products:restore', (_e, id: number) => {
    rawDb().prepare("UPDATE products SET status = 'active' WHERE id = ?").run(id)
    return { ok: true }
  })
}
