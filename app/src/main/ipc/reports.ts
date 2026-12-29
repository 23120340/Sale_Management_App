import { ipcMain } from 'electron'
import { requireOwner } from '../lib/ownerPin'
import { rawDb } from '../db'
import { dateRange, revenueDateWhere } from '../lib/reportFilters'
import { queryLimit, recordInput, referenceId } from '../lib/mutationValidation'

export function registerReports(): void {
  ipcMain.handle('reports:summary', (_e, opts, token) => {
    requireOwner(token)
    const db = rawDb()
    const o = recordInput(opts ?? {}, 'Bộ lọc báo cáo')
    const dates = dateRange(o)
    const eligible = revenueDateWhere(dates.from, dates.to)
    if (o.kind != null && o.kind !== '' && o.kind !== 'gong' && o.kind !== 'trong') throw new Error('Loại báo cáo không hợp lệ')
    const companyId = referenceId(db, 'suppliers', o.companyId, 'công ty trong bộ lọc')
    const limit = queryLimit(o.limit, 20, 100)
    const filters: string[] = []
    if (o.kind === 'trong') filters.push("groupName = 'Tròng'")
    else if (o.kind === 'gong') filters.push("groupName <> 'Tròng'")
    if (companyId != null) filters.push('companyId = @companyId')
    const params = { ...eligible.params, companyId, limit }

    // Allocate an invoice's discount to its lines. Header/line discrepancies in
    // legacy data remain visible as a zero-quantity unallocated report row.
    // All report sections read the same filtered dataset; no customer data changes.
    const cte = `WITH eligible AS (
      SELECT inv.* FROM invoices inv WHERE ${eligible.sql}
    ), allocated AS (
      SELECT ii.id AS itemId, inv.id AS invoiceId, COALESCE(inv.source,'pos') AS source,
        p.id AS productId, COALESCE(p.name, NULLIF(ii.line_type,'') || ' (chưa có mã sản phẩm)', 'Không rõ sản phẩm') AS name,
        b.name AS brand,
        COALESCE(c.group_name, NULLIF(ii.line_type,''), CASE WHEN inv.source='xuat-trong' THEN 'Tròng' ELSE 'Khác' END) AS groupName,
        COALESCE(sp.id,si.id) AS companyId,
        COALESCE(sp.name,si.name,'Hàng tồn / Không rõ công ty') AS company,
        COALESCE(sp.is_official,si.is_official,0) AS isOfficial,
        ii.quantity AS qty,
        CASE WHEN inv.total > 0 THEN ii.amount * 1.0 * inv.final_total / inv.total ELSE 0 END AS revenue
      FROM eligible inv JOIN invoice_items ii ON ii.invoice_id=inv.id
      LEFT JOIN variants v ON v.id=ii.variant_id LEFT JOIN products p ON p.id=v.product_id
      LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN brands b ON b.id=p.brand_id
      LEFT JOIN suppliers sp ON sp.id=p.supplier_id LEFT JOIN suppliers si ON si.id=inv.supplier_id
    ), residual AS (
      SELECT NULL AS itemId, inv.id AS invoiceId, COALESCE(inv.source,'pos') AS source,
        NULL AS productId, 'Chưa phân bổ / không rõ loại' AS name, NULL AS brand, 'Khác' AS groupName,
        si.id AS companyId, COALESCE(si.name,'Chưa phân bổ / Không rõ công ty') AS company,
        COALESCE(si.is_official,0) AS isOfficial, 0 AS qty,
        inv.final_total - COALESCE(SUM(a.revenue),0) AS revenue
      FROM eligible inv LEFT JOIN allocated a ON a.invoiceId=inv.id LEFT JOIN suppliers si ON si.id=inv.supplier_id
      GROUP BY inv.id
      HAVING ABS(inv.final_total - COALESCE(SUM(a.revenue),0)) > 0.000001 OR COUNT(a.itemId)=0
    ), scoped AS (
      SELECT * FROM (SELECT * FROM allocated UNION ALL SELECT * FROM residual)
      ${filters.length ? 'WHERE ' + filters.join(' AND ') : ''}
    )`
    const totals = db.prepare(`${cte} SELECT COALESCE(SUM(revenue),0) AS revenue,
      COUNT(DISTINCT invoiceId) AS invoices, COALESCE(SUM(qty),0) AS qty FROM scoped`).get(params)
    const bySource = db.prepare(`${cte} SELECT source, COALESCE(SUM(revenue),0) AS revenue,
      COUNT(DISTINCT invoiceId) AS invoices FROM scoped GROUP BY source ORDER BY revenue DESC, source`).all(params)
    const byCompany = db.prepare(`${cte} SELECT companyId, MIN(company) AS company, MAX(isOfficial) AS isOfficial,
      COALESCE(SUM(revenue),0) AS revenue, COALESCE(SUM(qty),0) AS qty, COUNT(DISTINCT invoiceId) AS invoices
      FROM scoped GROUP BY companyId ORDER BY revenue DESC, companyId`).all(params)
    const unallocated = db.prepare(`${cte} SELECT COALESCE(SUM(revenue),0) AS revenue, COUNT(DISTINCT invoiceId) AS invoices
      FROM scoped WHERE itemId IS NULL AND ABS(revenue)>0.000001`).get(params)
    const bestSellers = db.prepare(`${cte} SELECT COALESCE(productId,-MIN(itemId)) AS id, MIN(name) AS name, MIN(brand) AS brand,
      CASE WHEN COUNT(DISTINCT companyId)>1 THEN 'Nhiều công ty' ELSE MIN(company) END AS company,
      SUM(qty) AS sold, SUM(revenue) AS revenue FROM scoped WHERE itemId IS NOT NULL
      GROUP BY CASE WHEN productId IS NOT NULL THEN 'p:' || productId ELSE 'u:' || name || ':' || COALESCE(companyId,0) END
      ORDER BY sold DESC, revenue DESC, id LIMIT @limit`).all(params)

    const productFilters = ["p.status <> 'inactive'"]
    if (companyId != null) productFilters.push('p.supplier_id=@companyId')
    if (o.kind === 'trong') productFilters.push("COALESCE(c.group_name,'Khác')='Tròng'")
    else if (o.kind === 'gong') productFilters.push("COALESCE(c.group_name,'Khác')<>'Tròng'")
    const worstSellers = db.prepare(`${cte} SELECT p.id,p.name,b.name AS brand,s.name AS company,COALESCE(SUM(i.quantity),0) AS stock
      FROM products p LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN variants v ON v.product_id=p.id
      LEFT JOIN inventory i ON i.variant_id=v.id LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN suppliers s ON s.id=p.supplier_id
      WHERE ${productFilters.join(' AND ')} AND p.id NOT IN (SELECT sc.productId FROM scoped sc WHERE sc.productId IS NOT NULL AND sc.qty>0)
      GROUP BY p.id HAVING stock>0 ORDER BY stock DESC,p.id LIMIT @limit`).all(params)
    return { totals, bySource, byCompany, bestSellers, worstSellers, unallocated }
  })
}
