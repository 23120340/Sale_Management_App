import { ipcMain } from 'electron'
import { rawDb } from '../db'

export function registerDashboard(): void {
  ipcMain.handle('dashboard:stats', (_e, opts) => {
    const db = rawDb()
    const o = (opts ?? {}) as { from?: string; to?: string }
    // Mặc định: 7 ngày gần nhất
    const to = o.to ?? (db.prepare(`SELECT date('now','localtime') d`).get() as { d: string }).d
    const from = o.from ?? (db.prepare(`SELECT date('now','localtime','-6 days') d`).get() as { d: string }).d

    const one = (sql: string): number =>
      ((db.prepare(sql).get() as { v: number } | undefined)?.v ?? 0)

    const products = one('SELECT COUNT(*) AS v FROM products')
    const stock = one('SELECT COALESCE(SUM(quantity),0) AS v FROM inventory')
    const customers = one('SELECT COUNT(*) AS v FROM customers')
    const suppliers = one('SELECT COUNT(*) AS v FROM suppliers')
    const lowStock = one(
      'SELECT COUNT(*) AS v FROM inventory WHERE min_quantity > 0 AND quantity <= min_quantity'
    )
    const stockValue = one(
      `SELECT COALESCE(SUM(i.quantity * p.cost_price),0) AS v
       FROM inventory i JOIN variants vr ON vr.id = i.variant_id JOIN products p ON p.id = vr.product_id`
    )

    // Doanh thu trong khoảng đã chọn
    // Doanh thu chỉ tính nguồn bán thật (loại danh bạ khách trùng + điều chỉnh tồn)
    const SRC = "AND COALESCE(source,'pos') NOT IN ('danh-ba','dieu-chinh')"
    const range = db
      .prepare(
        `SELECT COALESCE(SUM(final_total),0) AS revenue, COUNT(*) AS invoices
         FROM invoices WHERE date(date) BETWEEN date(@from) AND date(@to) ${SRC}`
      )
      .get({ from, to }) as { revenue: number; invoices: number }

    const revenueToday = one(
      `SELECT COALESCE(SUM(final_total),0) AS v FROM invoices WHERE date(date)=date('now','localtime') ${SRC}`
    )

    // Chuỗi doanh thu theo ngày trong khoảng (chỉ ngày có dữ liệu)
    const series = db
      .prepare(
        `SELECT strftime('%d/%m', date) AS label, date(date) AS d, COALESCE(SUM(final_total),0) AS total
         FROM invoices WHERE date(date) BETWEEN date(@from) AND date(@to) ${SRC}
         GROUP BY date(date) ORDER BY d`
      )
      .all({ from, to })

    return {
      products,
      stock,
      customers,
      suppliers,
      lowStock,
      stockValue,
      revenueToday,
      from,
      to,
      rangeRevenue: range.revenue,
      rangeInvoices: range.invoices,
      series
    }
  })
}
