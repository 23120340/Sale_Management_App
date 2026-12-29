import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { normalizeCylinderPower, parseLensPower } from '../lib/lens'
import { enableTextSearch } from '../lib/searchSql'

export function registerVariants(): void {
  // Danh sách biến thể để chọn nhanh; lọc theo công ty (supplierId) và/hoặc từ khóa.
  ipcMain.handle('variants:pickList', (_e, opts) => {
    const o = (opts ?? {}) as { variantId?:number;keyword?: string; supplierId?: number | null; group?: string | null; kind?: string | null }
    const where: string[] = ["p.status <> 'inactive'"]
    const params: unknown[] = []
    if(o.variantId!=null){if(!Number.isSafeInteger(o.variantId)||o.variantId<1)throw Error('Mã biến thể không hợp lệ');where.push('v.id=?');params.push(o.variantId)}
    if (o.supplierId) {
      where.push('p.supplier_id = ?')
      params.push(o.supplierId)
    }
    if (o.group) {
      where.push('c.group_name = ?')
      params.push(o.group)
    }
    // kind: 'trong' = chỉ tròng; 'gong' = mọi thứ trừ tròng
    if (o.kind === 'trong') where.push("c.group_name = 'Tròng'")
    else if (o.kind === 'gong') where.push("IFNULL(c.group_name,'') <> 'Tròng'")
    // lọc tròng theo số độ cận (chỉ hiện loại tròng còn hàng ở độ đó)
    const oo = o as { sphHas?: string | null; cylHas?: string | null }
    if (oo.sphHas) {
      const sph = parseLensPower(oo.sphHas)
      if (sph != null) {
        where.push('EXISTS (SELECT 1 FROM lens_stock ls WHERE ls.product_id = p.id AND CAST(ls.sph AS REAL) = ? AND ls.quantity > 0)')
        params.push(sph)
      }
    }
    if (oo.cylHas) {
      const cyl = parseLensPower(normalizeCylinderPower(oo.cylHas))
      if (cyl != null) {
        where.push('EXISTS (SELECT 1 FROM lens_stock ls2 WHERE ls2.product_id = p.id AND CAST(ls2.cyl AS REAL) = ? AND ls2.quantity > 0)')
        params.push(cyl)
      }
    }
    if (o.keyword && String(o.keyword).trim()) {
      const db = enableTextSearch(rawDb())
      const hasAliases = db.prepare("SELECT 1 FROM sqlite_master WHERE name='product_aliases'").get()
      const columns = ['p.name', 'p.sku', 'v.sku', 'b.name', 'v.color', 's.name',
        ...(hasAliases ? ['(SELECT GROUP_CONCAT(a.sku, char(10)) FROM product_aliases a WHERE a.variant_id=v.id)'] : [])]
      where.push(`has_words(${columns.map((column) => `IFNULL(${column},'')`).join(' || char(10) || ')}, ?)`)
      params.push(String(o.keyword).trim())
    }
    const sql = `
      SELECT v.id AS variantId, p.id AS productId, p.name AS name,
             COALESCE(v.sku, p.sku) AS sku, v.color, v.size,
             b.name AS brandName, c.name AS categoryName, c.group_name AS categoryGroup, s.name AS supplierName,
             p.lens_type AS lensType,
             p.cost_price AS costPrice, p.sale_price AS salePrice,
             COALESCE(i.quantity, 0) AS stock
      FROM variants v
      JOIN products p ON p.id = v.product_id
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      LEFT JOIN inventory i ON i.variant_id = v.id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY p.id DESC
      LIMIT 200`
    return rawDb().prepare(sql).all(...params)
  })

  // Danh sách công ty (nhà cung cấp) đang có sản phẩm — cho bộ lọc chọn theo công ty.
  ipcMain.handle('companies:withProducts', () =>
    rawDb()
      .prepare(
        `SELECT s.id, s.name, s.is_official AS isOfficial,
                COUNT(DISTINCT p.id) AS products,
                COALESCE(SUM(i.quantity),0) AS stock
         FROM suppliers s
         JOIN products p ON p.supplier_id = s.id
         LEFT JOIN variants v ON v.product_id = p.id
         LEFT JOIN inventory i ON i.variant_id = v.id
         WHERE p.status <> 'inactive'
         GROUP BY s.id
         ORDER BY s.is_official DESC, stock DESC`
      )
      .all()
  )
}
