import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { normalizeLensStockKey, parseLensPower } from '../lib/lens'
import { dataQualityChecks } from '../lib/dataQualityAudit'

type AuditSeverity = 'error' | 'warning' | 'info'

interface AuditIssue {
  id: string
  severity: AuditSeverity
  title: string
  detail: string
  count: number
  rows: Record<string, unknown>[]
}

const SAMPLE_LIMIT = 80
/** Khi xuất Excel phải đủ dòng; mức trần chỉ để một tệp dữ liệu hỏng không làm treo máy. */
const EXPORT_LIMIT = 20000

function sampleRows<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.slice(0, SAMPLE_LIMIT)
}

function makeIssue(
  items: Record<string, unknown>[],
  id: string,
  severity: AuditSeverity,
  title: string,
  detail: string,
  offset = 0,
  limit = SAMPLE_LIMIT
): AuditIssue | null {
  if (!items.length) return null
  return { id, severity, title, detail, count: items.length, rows: items.slice(offset,offset+limit) }
}

function addIssue(issues: AuditIssue[], item: AuditIssue | null): void {
  if (item) issues.push(item)
}

function fmtCode(prefix: string, id: unknown, width: number): string {
  const n = Number(id)
  if (!Number.isFinite(n)) return `${prefix}${String(id ?? '')}`
  return prefix + String(n).padStart(width, '0')
}

export function registerDataAudit(): void {
  ipcMain.handle('dataAudit:run', (_event,options) => {
    const opts=options??{}
    if(typeof opts!=='object' || Array.isArray(opts) || (opts.all!=null && typeof opts.all!=='boolean') || (opts.issueId!=null && (typeof opts.issueId!=='string'||opts.issueId.length>100)) || (opts.offset!=null && (!Number.isSafeInteger(opts.offset)||opts.offset<0||opts.offset>1000000)))throw Error('Trang đối chiếu không hợp lệ')
    const issue=(items:Record<string,unknown>[],id:string,severity:AuditSeverity,title:string,detail:string):AuditIssue|null=>opts.all ? makeIssue(items,id,severity,title,detail,0,EXPORT_LIMIT) : makeIssue(items,id,severity,title,detail,opts.issueId===id?opts.offset??0:0)
    const db = rawDb()
    const issues: AuditIssue[] = []
    const totals = {
      products: (db.prepare("SELECT COUNT(*) AS n FROM products WHERE status <> 'inactive'").get() as { n: number }).n,
      variants: (db.prepare('SELECT COUNT(*) AS n FROM variants').get() as { n: number }).n,
      inventoryQty: (db.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM inventory').get() as { n: number }).n,
      lensQty: (db.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM lens_stock').get() as { n: number }).n,
      invoices: (db.prepare('SELECT COUNT(*) AS n FROM invoices').get() as { n: number }).n,
      stockIn: (db.prepare('SELECT COUNT(*) AS n FROM stock_in').get() as { n: number }).n
    }

    const lensInventoryMismatch = db
      .prepare(
        `WITH inv AS (
           SELECT v.product_id AS productId, COALESCE(SUM(i.quantity),0) AS inventoryQty
           FROM variants v
           LEFT JOIN inventory i ON i.variant_id = v.id
           GROUP BY v.product_id
         ),
         lens AS (
           SELECT product_id AS productId, COALESCE(SUM(MAX(quantity,0)),0) AS lensQty
           FROM lens_stock
           GROUP BY product_id
         )
         SELECT p.id AS productId, p.name AS productName, COALESCE(p.sku,'') AS sku,
                COALESCE(inv.inventoryQty,0) AS inventoryQty,
                COALESCE(lens.lensQty,0) AS lensQty,
                COALESCE(inv.inventoryQty,0) - COALESCE(lens.lensQty,0) AS diff
         FROM products p
         JOIN categories c ON c.id = p.category_id
         LEFT JOIN inv ON inv.productId = p.id
         LEFT JOIN lens ON lens.productId = p.id
         WHERE c.group_name = 'Tròng'
           AND p.status <> 'inactive'
           AND EXISTS (SELECT 1 FROM lens_stock ls WHERE ls.product_id = p.id)
           AND COALESCE(inv.inventoryQty,0) <> COALESCE(lens.lensQty,0)
         ORDER BY ABS(diff) DESC, p.id DESC`
      )
      .all() as Record<string, unknown>[]
    addIssue(
      issues,
      issue(
        lensInventoryMismatch,
        'lens-inventory-mismatch',
        'error',
        'Tổng tồn tròng không khớp ma trận độ',
        'Tổng tồn trong inventory khác tổng tồn theo lens_stock. Cần kiểm tra trước khi bán/nhập tiếp.'
      )
    )

    const splitRows = db
      .prepare(
        `SELECT ls.id, ls.product_id AS productId, p.name AS productName,
                ls.sph, ls.cyl, ls.add_power AS addPower, ls.eye, ls.quantity
         FROM lens_stock ls
         JOIN products p ON p.id = ls.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE c.group_name = 'Tròng'
           AND p.status <> 'inactive'
         ORDER BY ls.product_id, ls.sph, ls.cyl, ls.add_power, ls.eye`
      )
      .all() as {
      id: number
      productId: number
      productName: string | null
      sph: string
      cyl: string
      addPower: string
      eye: string
      quantity: number
    }[]
    const normalizedGroups = new Map<string, typeof splitRows>()
    const invalidLensRows: Record<string, unknown>[] = []
    for (const row of splitRows) {
      const key = normalizeLensStockKey({
        productId: row.productId,
        sph: row.sph,
        cyl: row.cyl,
        addPower: row.addPower,
        eye: row.eye
      })
      const isSingle = key.addPower === '' && key.eye === ''
      if (parseLensPower(row.sph) == null || (isSingle && parseLensPower(row.cyl || '0') == null) || (key.addPower && parseLensPower(row.addPower) == null)) {
        invalidLensRows.push({
          id: row.id,
          productId: row.productId,
          productName: row.productName,
          sph: row.sph,
          cyl: row.cyl,
          addPower: row.addPower,
          eye: row.eye,
          quantity: row.quantity
        })
      }
      const mapKey = `${key.productId}|${key.sph}|${key.cyl}|${key.addPower}|${key.eye}`
      const group = normalizedGroups.get(mapKey)
      if (group) group.push(row)
      else normalizedGroups.set(mapKey, [row])
    }
    const splitDegreeGroups = [...normalizedGroups.values()]
      .filter((group) => group.length > 1)
      .map((group) => {
        const first = group[0]
        const key = normalizeLensStockKey({
          productId: first.productId,
          sph: first.sph,
          cyl: first.cyl,
          addPower: first.addPower,
          eye: first.eye
        })
        return {
          productId: first.productId,
          productName: first.productName,
          normalizedSph: key.sph,
          normalizedCyl: key.cyl,
          normalizedAddPower: key.addPower,
          normalizedEye: key.eye,
          duplicateRows: group.length,
          totalQty: group.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0),
          rawValues: group.map((row) => `#${row.id}: ${row.sph}/${row.cyl || '0'}${row.addPower ? ` ADD ${row.addPower}` : ''}${row.eye ? ` ${row.eye}` : ''} = ${row.quantity}`).join(' | ')
        }
      })
    addIssue(
      issues,
      issue(
        splitDegreeGroups,
        'split-lens-degrees',
        'error',
        'Độ tròng bị tách thành nhiều dòng',
        'Các dòng lens_stock khác cách ghi nhưng cùng một độ sau chuẩn hóa. Đây là nguồn gây một độ có nhiều ô số lượng.'
      )
    )
    addIssue(
      issues,
      issue(
        invalidLensRows,
        'invalid-lens-power',
        'warning',
        'Số độ tròng không đọc được',
        'Một số dòng lens_stock có SPH/CYL/ADD không chuyển được thành số chuẩn.'
      )
    )

    const negativeRows = [
      ...(db
        .prepare(
          `SELECT 'inventory' AS source, v.id AS variantId, p.id AS productId, p.name AS productName, i.quantity
           FROM inventory i
           JOIN variants v ON v.id = i.variant_id
           JOIN products p ON p.id = v.product_id
           WHERE i.quantity < 0
             AND p.status <> 'inactive'`
        )
        .all() as Record<string, unknown>[]),
      ...(db
        .prepare(
          `SELECT 'lens_stock' AS source, ls.id AS lensStockId, p.id AS productId, p.name AS productName, ls.sph, ls.cyl, ls.add_power AS addPower, ls.eye, ls.quantity
           FROM lens_stock ls
           JOIN products p ON p.id = ls.product_id
           WHERE ls.quantity < 0
             AND p.status <> 'inactive'`
        )
        .all() as Record<string, unknown>[])
    ]
    addIssue(issues, issue(negativeRows, 'negative-stock', 'error', 'Tồn kho âm', 'Có dòng tồn đang nhỏ hơn 0.'))

    const missingInventory = db
      .prepare(
        `SELECT v.id AS variantId, p.id AS productId, p.name AS productName, COALESCE(v.sku, p.sku, '') AS sku
         FROM variants v
         JOIN products p ON p.id = v.product_id
         LEFT JOIN inventory i ON i.variant_id = v.id
         WHERE i.variant_id IS NULL AND p.status <> 'inactive'
         ORDER BY p.id DESC`
      )
      .all() as Record<string, unknown>[]
    addIssue(
      issues,
      issue(
        missingInventory,
        'missing-inventory-row',
        'warning',
        'Biến thể thiếu dòng tồn kho',
        'Sản phẩm/biến thể đang tồn tại nhưng chưa có dòng trong bảng inventory.'
      )
    )

    const orphanRows = [
      ...(db
        .prepare(
          `SELECT 'inventory_without_variant' AS source, i.variant_id AS id, i.quantity
           FROM inventory i LEFT JOIN variants v ON v.id = i.variant_id
           WHERE v.id IS NULL`
        )
        .all() as Record<string, unknown>[]),
      ...(db
        .prepare(
          `SELECT 'variant_without_product' AS source, v.id AS id, v.product_id AS productId
           FROM variants v LEFT JOIN products p ON p.id = v.product_id
           WHERE p.id IS NULL`
        )
        .all() as Record<string, unknown>[]),
      ...(db
        .prepare(
          `SELECT 'lens_stock_without_product' AS source, ls.id AS id, ls.product_id AS productId, ls.quantity
           FROM lens_stock ls LEFT JOIN products p ON p.id = ls.product_id
           WHERE p.id IS NULL`
        )
        .all() as Record<string, unknown>[]),
      ...(db
        .prepare(
          `SELECT 'stock_in_item_orphan' AS source, sii.id AS id, sii.stock_in_id AS stockInId, sii.variant_id AS variantId
           FROM stock_in_items sii
           LEFT JOIN stock_in si ON si.id = sii.stock_in_id
           LEFT JOIN variants v ON v.id = sii.variant_id
           WHERE si.id IS NULL OR v.id IS NULL`
        )
        .all() as Record<string, unknown>[]),
      ...(db
        .prepare(
          `SELECT 'invoice_item_orphan' AS source, ii.id AS id, ii.invoice_id AS invoiceId, ii.variant_id AS variantId
           FROM invoice_items ii
           LEFT JOIN invoices inv ON inv.id = ii.invoice_id
           LEFT JOIN variants v ON v.id = ii.variant_id
           WHERE inv.id IS NULL OR (ii.variant_id IS NOT NULL AND v.id IS NULL)`
        )
        .all() as Record<string, unknown>[])
    ]
    addIssue(issues, issue(orphanRows, 'orphan-rows', 'error', 'Dòng dữ liệu mồ côi', 'Có dòng đang tham chiếu tới sản phẩm/phiếu/hóa đơn không còn tồn tại.'))

    const stockInNoItems = db
      .prepare(
        `SELECT si.id, '${'PN'}' || printf('%05d', si.id) AS code, si.date, si.total, si.note
         FROM stock_in si
         LEFT JOIN stock_in_items sii ON sii.stock_in_id = si.id
         GROUP BY si.id
         HAVING COUNT(sii.id) = 0
         ORDER BY si.id DESC`
      )
      .all() as Record<string, unknown>[]
    addIssue(issues, issue(stockInNoItems, 'stock-in-no-items', 'warning', 'Phiếu nhập không có dòng hàng', 'Có phiếu nhập tồn tại nhưng không có chi tiết sản phẩm.'))

    const stockInTotalMismatch = db
      .prepare(
        `SELECT si.id, si.date, si.total,
                COALESCE(SUM(sii.amount),0) AS itemTotal,
                si.total - COALESCE(SUM(sii.amount),0) AS diff
         FROM stock_in si
         LEFT JOIN stock_in_items sii ON sii.stock_in_id = si.id
         GROUP BY si.id
         HAVING ABS(diff) > 1
         ORDER BY ABS(diff) DESC, si.id DESC`
      )
      .all()
      .map((row) => ({ ...(row as Record<string, unknown>), code: fmtCode('PN', (row as { id: number }).id, 5) }))
    addIssue(
      issues,
      issue(
        stockInTotalMismatch,
        'stock-in-total-mismatch',
        'warning',
        'Tổng tiền phiếu nhập không khớp dòng hàng',
        'Tổng tiền trên phiếu nhập khác tổng thành tiền của các dòng chi tiết.'
      )
    )

    const lensStockInMissingDegree = db
      .prepare(
        `SELECT si.id AS stockInId, sii.id AS itemId, p.id AS productId, p.name AS productName,
                sii.quantity, sii.sph, sii.cyl, sii.add_power AS addPower, sii.eye
         FROM stock_in_items sii
         JOIN stock_in si ON si.id = sii.stock_in_id
         JOIN variants v ON v.id = sii.variant_id
         JOIN products p ON p.id = v.product_id
         JOIN categories c ON c.id = p.category_id
         WHERE c.group_name = 'Tròng'
           AND p.status <> 'inactive'
           AND EXISTS (SELECT 1 FROM lens_stock ls WHERE ls.product_id = p.id)
           AND COALESCE(sii.sph,'') = ''
         ORDER BY si.id DESC, sii.id DESC`
      )
      .all()
      .map((row) => ({ ...(row as Record<string, unknown>), stockInCode: fmtCode('PN', (row as { stockInId: number }).stockInId, 5) }))
    addIssue(
      issues,
      issue(
        lensStockInMissingDegree,
        'lens-stock-in-missing-degree',
        'warning',
        'Dòng nhập tròng thiếu số độ',
        'Một số dòng phiếu nhập thuộc nhóm Tròng nhưng không lưu SPH/CYL/ADD/Eye.'
      )
    )

    const invoiceTotalMismatch = db
      .prepare(
        `SELECT inv.id, inv.code, inv.date, inv.total, inv.discount, inv.final_total AS finalTotal,
                COALESCE(SUM(ii.amount),0) AS itemTotal,
                inv.total - COALESCE(SUM(ii.amount),0) AS totalDiff,
                inv.final_total - MAX(0, inv.total - inv.discount) AS finalDiff
         FROM invoices inv
         LEFT JOIN invoice_items ii ON ii.invoice_id = inv.id
         GROUP BY inv.id
         HAVING ABS(totalDiff) > 1 OR ABS(finalDiff) > 1
         ORDER BY ABS(totalDiff) + ABS(finalDiff) DESC, inv.id DESC`
      )
      .all() as Record<string, unknown>[]
    addIssue(
      issues,
      issue(
        invoiceTotalMismatch,
        'invoice-total-mismatch',
        'warning',
        'Tổng tiền hóa đơn không khớp dòng bán',
        'Tổng tiền hóa đơn khác tổng thành tiền dòng bán hoặc final_total không khớp tổng sau giảm giá.'
      )
    )

    const lensSalesMissingDegree = db
      .prepare(
        `SELECT inv.id AS invoiceId, COALESCE(inv.code, '${'HD'}' || printf('%06d', inv.id)) AS invoiceCode,
                ii.id AS itemId, p.id AS productId, p.name AS productName, ii.quantity,
                ii.sph, ii.cyl, ii.add_power AS addPower, ii.eye
         FROM invoice_items ii
         JOIN invoices inv ON inv.id = ii.invoice_id
         LEFT JOIN variants v ON v.id = ii.variant_id
         LEFT JOIN products p ON p.id = v.product_id
         WHERE ii.line_type = 'Tròng'
           AND COALESCE(inv.source,'pos') = 'pos'
           AND p.status <> 'inactive'
           AND EXISTS (SELECT 1 FROM lens_stock ls WHERE ls.product_id = p.id)
           AND COALESCE(ii.sph,'') = ''
         ORDER BY inv.id DESC, ii.id DESC`
      )
      .all() as Record<string, unknown>[]
    addIssue(
      issues,
      issue(
        lensSalesMissingDegree,
        'lens-sale-missing-degree',
        'warning',
        'Dòng bán tròng thiếu số độ',
        'Một số dòng bán tròng không lưu số độ, có thể khó đối soát tồn theo độ sau này.'
      )
    )

    for (const check of dataQualityChecks(db)) {
      addIssue(issues, issue(check.items, check.id, check.severity, check.title, check.detail))
    }

    return {
      generatedAt: new Date().toISOString(),
      totals,
      issueCount: issues.reduce((sum, item) => sum + item.count, 0),
      issues
    }
  })
}
