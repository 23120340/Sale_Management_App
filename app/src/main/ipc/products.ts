import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { adjustProductInventory } from '../lib/inventoryAdjustment'
import { logActivity, logFieldChanges } from '../lib/activityLog'
import type Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { finiteNumber, integerValue, nameKey, recordInput, referenceId, textValue } from '../lib/mutationValidation'

function productInput(db: Database.Database, data: unknown, excludeId?: number): Record<string, unknown> {
  const p = recordInput(data)
  const previous=excludeId==null ? null : db.prepare('SELECT material,lens_type,description,category_id FROM products WHERE id=?').get(excludeId) as {material:string|null;lens_type:string|null;description:string|null;category_id:number|null} | undefined
  const name = textValue(p.name, 'Tên sản phẩm', true)!
  const sku = textValue(p.sku, 'Mã sản phẩm')
  const categoryId = referenceId(db, 'categories', p.categoryId, 'danh mục', false)!
  const brandId = referenceId(db, 'brands', p.brandId, 'thương hiệu')
  const supplierId = referenceId(db, 'suppliers', p.supplierId, 'nhà cung cấp')
  const category=db.prepare('SELECT name,group_name FROM categories WHERE id=?').get(categoryId) as {name:string;group_name:string|null}
  const group=category.group_name
  const lensType = textValue(p.lensType===undefined ? previous?.lens_type : p.lensType, 'Loại tròng')
  if (lensType && !['single', 'multi'].includes(lensType)) throw new Error('Loại tròng không hợp lệ')
  if (group !== 'Tròng' && lensType) throw new Error('Chỉ sản phẩm nhóm Tròng mới có loại tròng')
  const costPrice = finiteNumber(p.costPrice ?? 0, 'Giá vốn')
  const salePrice = finiteNumber(p.salePrice ?? 0, 'Giá bán')
  const quantity = integerValue(p.quantity ?? 0, 'Tồn ban đầu')
  const stock = excludeId == null ? quantity : Number((db.prepare(`SELECT COALESCE(SUM(i.quantity),0) AS quantity
    FROM inventory i JOIN variants v ON v.id=i.variant_id WHERE v.product_id=?`).get(excludeId) as { quantity: number }).quantity)
  integerValue(stock, 'Tồn hiện tại', -Number.MAX_SAFE_INTEGER)
  finiteNumber(Math.abs(stock) * costPrice, 'Giá trị tồn theo giá vốn')
  finiteNumber(Math.abs(stock) * salePrice, 'Giá trị tồn theo giá bán')
  if (group === 'Tròng' && quantity > 0) throw new Error('Tồn tròng cần nhập theo số độ sau khi tạo sản phẩm')
  const matches = db.prepare(`SELECT id, name, sku, category_id AS categoryId, cost_price AS costPrice, sale_price AS salePrice FROM products
    WHERE status <> 'inactive' AND id <> ? AND IFNULL(brand_id,0)=? AND IFNULL(supplier_id,0)=?`)
    .all(excludeId ?? 0, brandId ?? 0, supplierId ?? 0) as { id: number; name: string; sku: string | null; categoryId: number; costPrice: number; salePrice: number }[]
  const duplicate = matches.find((row) => sku && row.sku ? nameKey(sku) === nameKey(row.sku) :
    row.categoryId === categoryId && nameKey(row.name) === nameKey(name) && row.costPrice === costPrice && row.salePrice === salePrice)
  if (duplicate) throw new Error(`Sản phẩm đã có (#${duplicate.id}: ${duplicate.name}); hãy nhập thêm vào sản phẩm hiện có`)
  return { ...p, name, sku, categoryId, brandId, supplierId, costPrice, salePrice, quantity,
    minQuantity: integerValue(p.minQuantity ?? 0, 'Mức tồn tối thiểu'), lensType,
    material: textValue(p.material===undefined ? (/^Gọng (?:nhựa|kim loại)/.test(category.name) && (!previous?.material || previous.category_id!==categoryId) ? category.name : previous?.material) : p.material, 'Chất liệu'), gender: textValue(p.gender, 'Giới tính'),
    description: textValue(p.description===undefined ? previous?.description : p.description, 'Mô tả'), color: textValue(p.color, 'Màu'), size: textValue(p.size, 'Kích thước') }
}

const NAMED: Record<string, string> = { brand_id: 'brands', category_id: 'categories', supplier_id: 'suppliers' }
/** Nhật ký ghi "Gọng nhựa" thay vì mã số 3. */
function readableField(db: Database.Database, field: string, value: unknown): unknown {
  if (!NAMED[field] || value == null) return value
  return (db.prepare(`SELECT name FROM ${NAMED[field]} WHERE id=?`).get(value) as { name: string } | undefined)?.name ?? `#${value}`
}

export function registerProducts(): void {
  ipcMain.handle('products:review',(_e,id)=>{
    referenceId(rawDb(),'products',id,'sản phẩm',false)
    const product=rawDb().prepare('SELECT * FROM products WHERE id=?').get(id) as Record<string,unknown>
    return {product,token:createHash('sha256').update(JSON.stringify(product)).digest('hex')}
  })
  ipcMain.handle('products:list', () => {
    const aliases=rawDb().prepare("SELECT 1 FROM sqlite_master WHERE name='product_aliases'").get()
    return rawDb()
      .prepare(
        `SELECT p.id, p.sku, p.name, p.material, p.gender, p.description, p.lens_type AS lensType,
                p.cost_price AS costPrice, p.sale_price AS salePrice, p.status,
                ${aliases ? '(SELECT GROUP_CONCAT(a.sku, char(10)) FROM product_aliases a WHERE a.product_id=p.id)' : 'NULL'} AS aliases,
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
  })

  ipcMain.handle('products:create', (_e, d) => {
    const db = rawDb()
    const run = db.transaction((data) => {
      const p = productInput(db, data)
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
      const quantity = Number(p.quantity ?? 0)
      logActivity(db, { entityType: 'product', entityId: productId, entityName: String(p.name), action: 'create',
        ...(quantity ? { field: 'quantity', oldValue: 0, newValue: quantity } : {}),
        note: quantity ? 'Thêm sản phẩm, có tồn ban đầu' : 'Thêm sản phẩm' })
      return { productId, variantId }
    })
    const out = run(d)
    return { id: out.productId, variantId: out.variantId }
  })

  ipcMain.handle('products:update', (_e, id, d) =>{
    const db = rawDb()
    const run = db.transaction(() => {
      referenceId(db, 'products', id, 'sản phẩm', false)
      const before = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined
      const payload = recordInput(d)
      let review:Record<string,unknown>|null=null
      if(payload.review!=null){
        review=recordInput(payload.review,'Đối chiếu sản phẩm')
        if(typeof review.token!=='string' || review.token!==createHash('sha256').update(JSON.stringify(before)).digest('hex'))throw Error('Sản phẩm vừa thay đổi; mở lại mục đối chiếu trước khi lưu')
        if(typeof review.issueId!=='string' || review.issueId.length>100 || typeof review.reason!=='string' || review.reason.trim().length<3 || review.reason.length>2000 || typeof review.evidence!=='string' || review.evidence.length>2000)throw Error('Ghi lý do và nguồn đối chiếu hợp lệ')
      }
      const p = productInput(db, { ...payload, lensType: payload.lensType ?? before?.lens_type }, id)
      if (before && (before.category_id !== p.categoryId || before.lens_type !== p.lensType)) {
        const degreeHistory = db.prepare(`SELECT 1 FROM lens_stock WHERE product_id=? LIMIT 1`).get(id)
        const history = db.prepare(`SELECT 1 FROM variants v WHERE v.product_id=? AND
          (EXISTS(SELECT 1 FROM invoice_items ii WHERE ii.variant_id=v.id) OR EXISTS(SELECT 1 FROM stock_in_items si WHERE si.variant_id=v.id)) LIMIT 1`).get(id)
        const oldGroup = db.prepare('SELECT group_name FROM categories WHERE id=?').get(before.category_id ?? -1) as { group_name: string | null } | undefined
        const newGroup = db.prepare('SELECT group_name FROM categories WHERE id=?').get(p.categoryId) as { group_name: string | null }
        const changesLensMode = (before.lens_type || 'single') !== (p.lensType || 'single')
        if (degreeHistory || (history && (changesLensMode || (oldGroup?.group_name === 'Tròng') !== (newGroup.group_name === 'Tròng')))) {
          throw new Error('Không thể đổi nhóm/loại tròng khi đã có tồn theo độ hoặc lịch sử giao dịch; cần đối soát trước')
        }
      }
      const after = db
        .prepare(
          `UPDATE products SET
             sku=@sku, name=@name, brand_id=@brandId, category_id=@categoryId, supplier_id=@supplierId,
             material=@material, gender=@gender, lens_type=@lensType, cost_price=@costPrice, sale_price=@salePrice, description=@description
           WHERE id=@id RETURNING *`
        )
        .get({
          id,
          sku: p.sku, name: p.name, brandId: p.brandId, categoryId: p.categoryId, supplierId: p.supplierId,
          material: p.material, gender: p.gender, lensType: p.lensType,
          costPrice: p.costPrice, salePrice: p.salePrice, description: p.description
        }) as Record<string, unknown> | undefined

      if (before && after) {
        if(review)logActivity(db,{entityType:'product',entityId:id,entityName:String(after.name),action:'update',field:'audit_review',oldValue:JSON.stringify(before),newValue:JSON.stringify(after),note:`Đối chiếu ${review.issueId}; lý do: ${review.reason}; nguồn: ${review.evidence || 'Chủ cửa hàng xác nhận trực tiếp'}`})
        if (payload.stockAdjustment != null) {
          const adjustment = recordInput(payload.stockAdjustment, 'Điều chỉnh tồn sản phẩm')
          integerValue(adjustment.expectedQty, 'Tồn đã tải')
          const quantity = integerValue(adjustment.newQty, 'Tồn mới')
          finiteNumber(quantity * finiteNumber(p.costPrice, 'Giá vốn'), 'Giá trị tồn theo giá vốn')
          finiteNumber(quantity * finiteNumber(p.salePrice, 'Giá bán'), 'Giá trị tồn theo giá bán')
          adjustProductInventory(db, { ...adjustment, productId: id })
        }
        db.prepare('UPDATE variants SET sku=? WHERE product_id=? AND (sku IS ? OR sku IS NULL)').run(after.sku, id, before.sku)
        logFieldChanges(db, 'product', id, String(after.name ?? before.name ?? ''), before, after, [
          'name',
          'sku',
          'cost_price',
          'sale_price',
          'material',
          'gender','brand_id','category_id','supplier_id','lens_type','description'
        ], (field, value) => readableField(db, field, value))
      }
      return after
    })
    return run()
  })

  ipcMain.handle('products:delete', (_e, id: number) => {
    const db = rawDb()
    return db.transaction(() => {
      referenceId(db, 'products', id, 'sản phẩm', false)
      const row = db.prepare('SELECT name FROM products WHERE id=?').get(id) as { name: string }
      // Preserve even unused variants and descriptive fields so Undo restores the exact same entity.
      db.prepare("UPDATE products SET status = 'inactive' WHERE id = ?").run(id)
      logActivity(db, { entityType: 'product', entityId: id, entityName: row.name, action: 'delete', note: 'Chuyển ngừng kinh doanh; giữ nguyên thông tin, biến thể và tồn kho để có thể khôi phục.' })
      return { ok: true, softDeleted: true }
    })()
  })

  ipcMain.handle('products:restore', (_e, id: number) => {
    const db = rawDb()
    return db.transaction(() => {
      referenceId(db, 'products', id, 'sản phẩm', false)
      const row = db.prepare('SELECT * FROM products WHERE id=?').get(id) as Record<string, unknown>
      productInput(db, { ...row, brandId: row.brand_id, categoryId: row.category_id, supplierId: row.supplier_id,
        lensType: row.lens_type, costPrice: row.cost_price, salePrice: row.sale_price }, id)
      db.prepare("UPDATE products SET status = 'active' WHERE id = ?").run(id)
      logActivity(db, { entityType: 'product', entityId: id, entityName: String(row.name), action: 'update', field: 'status', oldValue: row.status, newValue: 'active' })
      return { ok: true }
    })()
  })
}
