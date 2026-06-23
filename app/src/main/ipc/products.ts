import { ipcMain } from 'electron'
import { rawDb } from '../db'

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

  ipcMain.handle('products:update', (_e, id, d) =>
    rawDb()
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
      })
  )

  ipcMain.handle('products:delete', (_e, id) => {
    rawDb().prepare('DELETE FROM products WHERE id=?').run(id)
    return { ok: true }
  })
}
