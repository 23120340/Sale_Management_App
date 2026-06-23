import { ipcMain } from 'electron'
import { rawDb } from '../db'

function dateClause(prefix: string, from?: string, to?: string): { sql: string; params: Record<string, unknown> } {
  const where: string[] = []
  const params: Record<string, unknown> = {}
  if (from) {
    where.push(`date(${prefix}.date) >= date(@from)`)
    params.from = from
  }
  if (to) {
    where.push(`date(${prefix}.date) <= date(@to)`)
    params.to = to
  }
  return { sql: where.length ? where.join(' AND ') : '1=1', params }
}

export function registerReports(): void {
  ipcMain.handle('reports:summary', (_e, opts) => {
    const db = rawDb()
    const o = (opts ?? {}) as { from?: string; to?: string; companyId?: number | null; kind?: string | null }
    const inv = dateClause('inv', o.from, o.to)
    // Lọc theo loại: 'trong' | 'gong' | (rỗng = tất cả). c = categories của sản phẩm.
    const kindCond =
      o.kind === 'trong' ? "AND c.group_name = 'Tròng'" : o.kind === 'gong' ? "AND IFNULL(c.group_name,'') <> 'Tròng'" : ''
    // Doanh thu chỉ tính nguồn bán thật. Loại 'danh-ba' (trùng với xuất gọng/tròng) và 'dieu-chinh' (điều chỉnh tồn).
    const srcCond = "AND COALESCE(inv.source,'pos') NOT IN ('danh-ba','dieu-chinh')"

    // Tổng quan
    const totals = o.kind
      ? (db
          .prepare(
            `SELECT COALESCE(SUM(ii.amount),0) AS revenue, COUNT(DISTINCT inv.id) AS invoices, COALESCE(SUM(ii.quantity),0) AS qty
             FROM invoice_items ii
             JOIN invoices inv ON inv.id = ii.invoice_id
             LEFT JOIN variants v ON v.id = ii.variant_id
             LEFT JOIN products p ON p.id = v.product_id
             LEFT JOIN categories c ON c.id = p.category_id
             WHERE ${inv.sql} ${kindCond} ${srcCond}`
          )
          .get(inv.params) as { revenue: number; invoices: number; qty: number })
      : (db
          .prepare(
            `SELECT COALESCE(SUM(final_total),0) AS revenue, COUNT(*) AS invoices,
                    COALESCE(SUM(quantity_sub),0) AS qty
             FROM (SELECT inv.id, inv.final_total,
                          (SELECT COALESCE(SUM(quantity),0) FROM invoice_items WHERE invoice_id=inv.id) quantity_sub
                   FROM invoices inv WHERE ${inv.sql} ${srcCond}) t`
          )
          .get(inv.params) as { revenue: number; invoices: number; qty: number })

    // Doanh thu theo nguồn
    const bySource = db
      .prepare(
        `SELECT COALESCE(source,'pos') AS source, COALESCE(SUM(final_total),0) AS revenue, COUNT(*) AS invoices
         FROM invoices inv WHERE ${inv.sql} ${srcCond} GROUP BY COALESCE(source,'pos') ORDER BY revenue DESC`
      )
      .all(inv.params)

    // Doanh thu theo công ty (chỉ ý nghĩa với gọng; tròng không thuộc công ty)
    const byCompany =
      o.kind === 'trong'
        ? []
        : db
            .prepare(
              `SELECT COALESCE(sp.name, si.name, 'Hàng tồn / Không rõ công ty') AS company,
                      COALESCE(sp.id, si.id) AS companyId,
                      COALESCE(sp.is_official, si.is_official, 0) AS isOfficial,
                      COALESCE(SUM(ii.amount),0) AS revenue, COALESCE(SUM(ii.quantity),0) AS qty,
                      COUNT(DISTINCT inv.id) AS invoices
               FROM invoice_items ii
               JOIN invoices inv ON inv.id = ii.invoice_id
               LEFT JOIN variants v ON v.id = ii.variant_id
               LEFT JOIN products p ON p.id = v.product_id
               LEFT JOIN categories c ON c.id = p.category_id
               LEFT JOIN suppliers sp ON sp.id = p.supplier_id
               LEFT JOIN suppliers si ON si.id = inv.supplier_id
               WHERE ${inv.sql} ${kindCond} ${srcCond}
               GROUP BY COALESCE(sp.id, si.id) ORDER BY revenue DESC`
            )
            .all(inv.params)

    const companyFilter = o.companyId ? 'AND p.supplier_id = @companyId' : ''
    const params = { ...inv.params, companyId: o.companyId ?? null }

    // Bán chạy nhất (loại tròng/gọng tùy bộ lọc)
    const bestSellers = db
      .prepare(
        `SELECT p.id, p.name, b.name AS brand, s.name AS company,
                SUM(ii.quantity) AS sold, SUM(ii.amount) AS revenue
         FROM invoice_items ii
         JOIN invoices inv ON inv.id = ii.invoice_id
         JOIN variants v ON v.id = ii.variant_id
         JOIN products p ON p.id = v.product_id
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN brands b ON b.id = p.brand_id
         LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE ${inv.sql} ${companyFilter} ${kindCond} ${srcCond}
         GROUP BY p.id ORDER BY sold DESC LIMIT 20`
      )
      .all(params)

    // Còn tồn nhưng KHÔNG bán được trong kỳ
    const worstSellers = db
      .prepare(
        `SELECT p.id, p.name, b.name AS brand, s.name AS company,
                COALESCE(SUM(i.quantity),0) AS stock
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN variants v ON v.product_id = p.id
         LEFT JOIN inventory i ON i.variant_id = v.id
         LEFT JOIN brands b ON b.id = p.brand_id
         LEFT JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.id NOT IN (
           SELECT p2.id FROM invoice_items ii
           JOIN invoices inv ON inv.id = ii.invoice_id
           JOIN variants v2 ON v2.id = ii.variant_id
           JOIN products p2 ON p2.id = v2.product_id
           WHERE ${inv.sql} ${srcCond}
         ) ${companyFilter} ${kindCond}
         GROUP BY p.id HAVING stock > 0 ORDER BY stock DESC LIMIT 20`
      )
      .all(params)

    return { totals, bySource, byCompany, bestSellers, worstSellers }
  })
}
