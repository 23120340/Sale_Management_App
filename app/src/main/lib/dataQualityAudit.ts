import type Database from 'better-sqlite3'
import { normalizePhone, movedAddressPrescription } from './customerData'
import { dateValue, nameKey } from './mutationValidation'

interface QualityCheck {
  items: Record<string, unknown>[]
  id: string
  severity: 'error' | 'warning' | 'info'
  title: string
  detail: string
}

/** Read-only checks over all rows. The IPC layer limits examples, never the counts. */
export function dataQualityChecks(db: Database.Database): QualityCheck[] {
  const checks: QualityCheck[] = []
  const add = (items: Record<string, unknown>[], id: string, severity: QualityCheck['severity'], title: string, detail: string): void => {
    if (items.length) checks.push({ items, id, severity, title, detail })
  }
  add(db.prepare("SELECT id AS productId,name AS productName,sku,cost_price AS costPrice,sale_price AS salePrice FROM products WHERE status<>'inactive' AND category_id IS NULL ORDER BY id").all() as Record<string,unknown>[],
    'product-missing-category','warning','Sản phẩm chưa có loại kính','Đối chiếu mẫu hoặc nhãn hàng để chọn loại. Không suy loại chỉ từ thương hiệu hoặc giá.')
  add(db.prepare("SELECT id AS productId,name AS productName,sku,cost_price AS costPrice,sale_price AS salePrice FROM products WHERE status<>'inactive' AND cost_price>sale_price ORDER BY id").all() as Record<string,unknown>[],
    'product-cost-above-price','warning','Giá vốn cao hơn giá bán','Có thể là giá khuyến mãi hoặc nhập nhầm. Xem chứng từ trước khi sửa; không tự đổi giá.')
  const customers = db.prepare('SELECT id,name,phone,address,birthday FROM customers ORDER BY id').all() as {
    id: number; name: string; phone: string | null; address: string | null; birthday: string | null
  }[]
  const identities = new Map<string, typeof customers>()
  const phones = new Map<string, typeof customers>()
  const badPhones: Record<string, unknown>[] = [], misplaced: Record<string, unknown>[] = [], blankNames: Record<string, unknown>[] = []
  for (const row of customers) {
    if (typeof row.name !== 'string' || !row.name.trim()) blankNames.push({ customerId: row.id, name: row.name })
    const phoneText = row.phone == null ? '' : String(row.phone)
    if (phoneText.trim()) {
      let normalized: string | null = null
      try { normalized = normalizePhone(phoneText) } catch { /* report the raw value below */ }
      if (typeof row.phone !== 'string' || !normalized || normalized.split(' / ').some((phone) => !/^0\d{9}$/.test(phone) && !/^\+[1-9]\d{7,14}$/.test(phone))) {
        badPhones.push({ customerId: row.id, name: row.name, phone: row.phone })
      }
      if (normalized) {
        const parts = normalized.split(' / ').sort()
        const key = JSON.stringify([nameKey(row.name), parts])
        const group = identities.get(key) ?? []; group.push(row); identities.set(key, group)
        for (const phone of parts) { const group = phones.get(phone) ?? []; group.push(row); phones.set(phone, group) }
      }
    }
    if (row.address) {
      const address = String(row.address)
      try {
        if (movedAddressPrescription(address)) misplaced.push({ customerId: row.id, name: row.name, address: row.address })
      } catch {
        // Oversized/invalid legacy text still belongs in the report; an audit must not fail on it.
        if (/(?:\b(?:P|T|MP|MT|OD|OS)\s*[+-]|\bPD\s*\d|CẬN|VIỄN)/iu.test(address)) misplaced.push({ customerId: row.id, name: row.name, address: row.address })
      }
    }
  }
  const duplicates = [...identities.values()].filter((group) => group.length > 1).flatMap((group) => group.map((row) => ({
    customerId: row.id, name: row.name, phone: row.phone, relatedIds: group.map((peer) => peer.id).join(', ')
  })))
  const shared = new Map<number, Record<string, unknown>>()
  for (const [phone, group] of phones) if (new Set(group.map((row) => nameKey(row.name))).size > 1) {
    for (const row of group) shared.set(row.id, { customerId: row.id, name: row.name, phone: row.phone,
      sharedPhone: phone, relatedIds: group.map((peer) => peer.id).join(', ') })
  }
  add(duplicates, 'customer-duplicate-identity', 'warning', 'Khách hàng trùng tên và số điện thoại', 'Tên sau chuẩn hóa và bộ số điện thoại giống nhau; cần xem lịch sử trước khi gộp. Mỗi hồ sơ được đếm một lần.')
  add([...shared.values()], 'customer-shared-phone', 'info', 'SĐT dùng chung — hồ sơ vẫn riêng', 'Nhiều người có thể dùng chung số để tích điểm hoặc quản lý thuận tiện. Giữ riêng người, số đo, hóa đơn và điểm; không coi cùng SĐT là cùng khách.')
  add(badPhones, 'customer-phone-format', 'warning', 'Số điện thoại cần đối chiếu', 'SĐT không theo dạng trong nước 0xxxxxxxxx hoặc +mã quốc gia. Giữ số gốc, không tự thêm/bớt chữ số.')
  add(blankNames, 'customer-blank-name', 'error', 'Khách hàng thiếu tên hợp lệ', 'Tên trống hoặc sai kiểu dữ liệu; cần đối chiếu hồ sơ trước khi gán giao dịch.')
  add(misplaced, 'customer-address-prescription', 'warning', 'Ô địa chỉ có dấu hiệu chứa thông số mắt', 'Cần chuyển nguyên văn sang lịch sử đơn kính sau khi kiểm tra đúng hồ sơ; không tự suy diễn dấu hoặc mắt.')

  const now = new Date(), today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const invalidDates: Record<string, unknown>[] = [], missingDates: Record<string, unknown>[] = [], futureDates: Record<string, unknown>[] = []
  for (const table of ['invoices', 'stock_in', 'prescriptions'] as const) {
    for (const row of db.prepare(`SELECT id,date FROM ${table} ORDER BY id`).all() as { id: number; date: unknown }[]) {
      const item = { source: table, id: row.id, date: row.date }
      if (row.date == null || String(row.date).trim() === '') missingDates.push(item)
      else {
        try { const value = dateValue(row.date); if (value > today) futureDates.push(item) }
        catch { invalidDates.push(item) }
      }
    }
  }
  for (const row of customers) if (row.birthday != null && String(row.birthday).trim()) {
    const item = { source: 'customers.birthday', id: row.id, date: row.birthday }
    try { if (dateValue(row.birthday) > today) futureDates.push(item) } catch { invalidDates.push(item) }
  }
  add(invalidDates, 'invalid-business-date', 'error', 'Ngày sai định dạng hoặc không tồn tại', 'Ngày nghiệp vụ phải là YYYY-MM-DD có thật; không đoán ngày/tháng hoặc đổi sang ngày nhập.')
  add(missingDates, 'missing-business-date', 'warning', 'Chứng từ/đơn kính thiếu ngày', 'Ngày chưa biết được giữ trống để đối chiếu nguồn. Không dùng created_at thay ngày bán, ngày nhập hoặc ngày đo.')
  add(futureDates, 'future-business-date', 'warning', 'Ngày đang sau ngày hiện tại', 'Kiểm tra lại ngày bán, nhập, đo hoặc ngày sinh. Không tự sửa vì có thể là lịch hẹn.')

  add(db.pragma('foreign_key_check') as Record<string, unknown>[], 'foreign-key-violations', 'error', 'Liên kết dữ liệu không hợp lệ', 'SQLite phát hiện tham chiếu không còn bản ghi cha; cần đối soát trước khi sửa/xóa.')
  add(db.prepare(`SELECT p.id AS prescriptionId,p.customer_id AS customerId,p.invoice_id AS invoiceId,i.customer_id AS invoiceCustomerId
    FROM prescriptions p LEFT JOIN invoices i ON i.id=p.invoice_id
    WHERE p.invoice_id IS NOT NULL AND (i.id IS NULL OR p.customer_id IS NOT i.customer_id)`).all() as Record<string, unknown>[],
  'prescription-invoice-customer-mismatch', 'error', 'Đơn kính và hóa đơn thuộc khác khách', 'Đơn kính liên kết hóa đơn phải thuộc cùng khách hàng; không đổi khách theo suy đoán.')
  add(db.prepare(`SELECT ii.id AS itemId,ii.invoice_id AS invoiceId,ii.prescription_id AS prescriptionId,
      p.customer_id AS prescriptionCustomerId,i.customer_id AS invoiceCustomerId,p.invoice_id AS prescriptionInvoiceId
    FROM invoice_items ii LEFT JOIN prescriptions p ON p.id=ii.prescription_id LEFT JOIN invoices i ON i.id=ii.invoice_id
    WHERE ii.prescription_id IS NOT NULL AND (p.id IS NULL OR i.id IS NULL OR p.customer_id IS NOT i.customer_id
      OR (p.invoice_id IS NOT NULL AND p.invoice_id<>ii.invoice_id))`).all() as Record<string, unknown>[],
  'invoice-line-prescription-mismatch', 'error', 'Dòng bán gắn nhầm đơn kính', 'Đối chiếu khách hàng và hóa đơn gốc của đơn kính; đơn kính tự do cùng khách được phép dùng.')

  const invalidNumbers: Record<string, unknown>[] = [], badAmounts: Record<string, unknown>[] = []
  const monetary: [string, string[]][] = [
    ['products', ['cost_price', 'sale_price']], ['variants', ['extra_price']], ['invoices', ['total', 'discount', 'final_total', 'paid']],
    ['invoice_items', ['unit_price', 'amount']], ['stock_in', ['total']], ['stock_in_items', ['cost_price', 'amount']],
    ['supplier_debts', ['payable', 'paid', 'remaining']]
  ]
  for (const [table, fields] of monetary) for (const row of db.prepare(`SELECT id,${fields.join(',')} FROM ${table}`).all() as Record<string, unknown>[]) {
    const invalid = fields.filter((field) => typeof row[field] !== 'number' || !Number.isFinite(row[field]) || Number(row[field]) < 0 || Number(row[field]) > Number.MAX_SAFE_INTEGER)
    if (invalid.length) invalidNumbers.push({ source: table, id: row.id, fields: invalid.join(', '), rawValues: JSON.stringify(Object.fromEntries(invalid.map((field) => [field, row[field]]))) })
  }
  const invalidQuantities: Record<string, unknown>[] = []
  for (const [table, key, minimum] of [['inventory', 'variant_id', 0], ['lens_stock', 'id', 0], ['invoice_items', 'id', 1], ['stock_in_items', 'id', 1]] as const) {
    for (const row of db.prepare(`SELECT ${key} AS id,quantity FROM ${table}`).all() as { id: number; quantity: unknown }[]) {
      if (typeof row.quantity !== 'number' || !Number.isSafeInteger(row.quantity) || row.quantity < minimum) invalidQuantities.push({ source: table, id: row.id, quantity: row.quantity })
    }
  }
  for (const [table, price] of [['invoice_items', 'unit_price'], ['stock_in_items', 'cost_price']] as const) {
    for (const row of db.prepare(`SELECT id,quantity,${price} AS price,amount FROM ${table}`).all() as { id: number; quantity: unknown; price: unknown; amount: unknown }[]) {
      if ([row.quantity, row.price, row.amount].every((n) => typeof n === 'number' && Number.isFinite(n))) {
        const calculated = Number(row.quantity) * Number(row.price)
        if (!Number.isFinite(calculated) || Math.abs(calculated) > Number.MAX_SAFE_INTEGER || Math.abs(Number(row.amount) - calculated) > 1) {
          badAmounts.push({ source: table, id: row.id, quantity: row.quantity, price: row.price, amount: row.amount, calculated })
        }
      }
    }
  }
  const badBalances = db.prepare(`SELECT id,code,total,discount,final_total AS finalTotal,paid FROM invoices
    WHERE discount>total OR paid>final_total`).all() as Record<string, unknown>[]
  add(invalidNumbers, 'invalid-money-values', 'error', 'Tiền bị âm, sai kiểu hoặc vượt giới hạn', 'Không coi chữ/ô trống/NaN là số 0; đối chiếu nguyên văn và đơn vị tiền trước khi sửa.')
  add(invalidQuantities, 'invalid-quantity-values', 'error', 'Số lượng không phải số nguyên hợp lệ', 'Tồn phải là số nguyên không âm; số lượng chứng từ phải lớn hơn 0 và nằm trong giới hạn số nguyên an toàn.')
  add(badAmounts, 'line-amount-mismatch', 'warning', 'Thành tiền không khớp số lượng × đơn giá', 'Chênh quá 1 đồng hoặc phép nhân vượt giới hạn; giữ tiền gốc đến khi đối chiếu chứng từ.')
  add(badBalances, 'invoice-payment-balance', 'warning', 'Giảm giá/thanh toán vượt giá trị hóa đơn', 'Kiểm tra giảm giá lớn hơn tổng tiền hoặc tiền nhận lớn hơn giá trị phải trả; không tự cân bằng tiền.')
  add(db.prepare(`SELECT id,stock_in_id AS stockInId,payable,paid,remaining FROM supplier_debts
    WHERE ABS(remaining-(payable-paid))>1 OR paid>payable`).all() as Record<string, unknown>[],
  'supplier-debt-balance', 'warning', 'Công nợ không khớp số phải trả và đã trả', 'Kiểm tra số còn lại = phải trả − đã trả; giữ chứng từ gốc để xác minh thanh toán.')
  add(db.prepare(`SELECT i.id,i.code,i.date FROM invoices i JOIN (
      SELECT lower(trim(code)) AS codeKey FROM invoices WHERE trim(COALESCE(code,''))<>'' GROUP BY lower(trim(code)) HAVING count(*)>1
    ) d ON lower(trim(i.code))=d.codeKey ORDER BY i.id`).all() as Record<string, unknown>[],
  'duplicate-invoice-code', 'warning', 'Mã hóa đơn bị trùng', 'Đếm tất cả hóa đơn liên quan; không xóa vì hai giao dịch cùng tiền/ngày vẫn có thể hợp lệ.')
  const sourceColumn = (db.pragma('table_info(invoice_items)') as { name: string }[]).some((column) => column.name === 'stock_source')
  add(db.prepare(`SELECT ii.id AS itemId,i.id AS invoiceId,i.code,ii.variant_id AS variantId,ii.quantity
    FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id
    WHERE COALESCE(i.source,'pos')='pos' AND i.status<>'cancelled' AND ii.variant_id IS NOT NULL
    ${sourceColumn ? "AND COALESCE(ii.stock_source,'')=''" : ''}`).all() as Record<string, unknown>[],
  'legacy-refund-stock-source', 'warning', 'Dòng bán cũ thiếu bằng chứng nơi trừ tồn', 'Chưa biết đã trừ tồn tổng hay tồn theo độ. Cần đối soát trước khi hủy/hoàn; không tự cộng tồn từ bản ghi cũ.')
  return checks
}
