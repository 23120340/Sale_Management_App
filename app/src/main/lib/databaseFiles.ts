import Database from 'better-sqlite3'
import { existsSync } from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { isStockGuard } from './stockIntegrity'

const REQUIRED_COLUMNS: Record<string, string[]> = {
  suppliers: ['id', 'name', 'phone', 'address', 'note', 'created_at'], brands: ['id', 'name', 'supplier_id', 'created_at'], categories: ['id', 'name', 'group_name'],
  products: ['id', 'sku', 'name', 'brand_id', 'category_id', 'supplier_id', 'material', 'gender', 'cost_price', 'sale_price', 'image', 'description', 'status', 'created_at'],
  variants: ['id', 'product_id', 'color', 'size', 'sku', 'extra_price'], inventory: ['variant_id', 'quantity', 'min_quantity', 'location'],
  users: ['id', 'username', 'password_hash', 'full_name', 'role', 'status', 'created_at'], customers: ['id', 'name', 'phone', 'address', 'birthday', 'points', 'note', 'created_at'],
  invoices: ['id', 'code', 'date', 'customer_id', 'user_id', 'total', 'discount', 'final_total', 'paid', 'payment_method', 'status', 'note', 'created_at'],
  invoice_items: ['id', 'invoice_id', 'variant_id', 'line_type', 'quantity', 'unit_price', 'amount', 'prescription_id'],
  prescriptions: ['id', 'customer_id', 'date', 'measured_by', 'sph_od', 'sph_os', 'cyl_od', 'cyl_os', 'axis_od', 'axis_os', 'add_od', 'add_os', 'pd', 'lens_type', 'note', 'invoice_id', 'created_at'],
  stock_in: ['id', 'date', 'supplier_id', 'user_id', 'total', 'note', 'created_at'],
  stock_in_items: ['id', 'stock_in_id', 'variant_id', 'quantity', 'cost_price', 'amount'],
  supplier_debts: ['id', 'stock_in_id', 'supplier_id', 'payable', 'paid', 'remaining', 'updated_at'],
  audit_logs: ['id', 'user_id', 'action', 'target', 'detail', 'created_at'], settings: ['key', 'value'],
  lens_stock: ['id', 'product_id', 'sph', 'cyl', 'quantity']
}
const REQUIRED_RELATIONS: Record<string, [string, string, string][]> = {
  brands: [['supplier_id', 'suppliers', 'id']], products: [['brand_id', 'brands', 'id'], ['category_id', 'categories', 'id'], ['supplier_id', 'suppliers', 'id']],
  variants: [['product_id', 'products', 'id']], inventory: [['variant_id', 'variants', 'id']],
  stock_in: [['supplier_id', 'suppliers', 'id'], ['user_id', 'users', 'id']],
  stock_in_items: [['stock_in_id', 'stock_in', 'id'], ['variant_id', 'variants', 'id']],
  invoices: [['customer_id', 'customers', 'id'], ['user_id', 'users', 'id']],
  prescriptions: [['customer_id', 'customers', 'id'], ['invoice_id', 'invoices', 'id']],
  invoice_items: [['invoice_id', 'invoices', 'id'], ['variant_id', 'variants', 'id'], ['prescription_id', 'prescriptions', 'id']],
  supplier_debts: [['stock_in_id', 'stock_in', 'id'], ['supplier_id', 'suppliers', 'id']],
  audit_logs: [['user_id', 'users', 'id']], lens_stock: [['product_id', 'products', 'id']]
}

/** SQLite để lại -wal/-shm cạnh tệp vừa mở, kể cả khi chỉ đọc: dọn cùng tệp chính. */
export async function removeDatabaseFile(path: string): Promise<void> {
  for (const ext of ['', '-wal', '-shm']) await rm(path + ext, { force: true }).catch(() => undefined)
}

/** Đổi tên trọn bộ (-wal có thể giữ đơn mới nhất); lỗi giữa chừng thì trả lại tên cũ. */
export async function moveDatabaseFile(from: string, to: string): Promise<void> {
  const moved: string[] = []
  try {
    for (const ext of ['', '-wal', '-shm']) {
      if (!existsSync(from + ext)) continue
      await rename(from + ext, to + ext)
      moved.push(ext)
    }
  } catch (error) {
    for (const ext of moved) await rename(to + ext, from + ext)
    throw error
  }
}

/** Validate before the live connection is closed. No migrations or SQL from the file execute. */
export function validateDatabaseFile(path: string): void {
  const source = new Database(path, { readonly: true, fileMustExist: true })
  try {
    const integrity = source.pragma('integrity_check') as { integrity_check: string }[]
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') throw Object.assign(new Error('database disk image is malformed'), { code: 'SQLITE_CORRUPT' })
    if ((source.pragma('foreign_key_check') as unknown[]).length) throw new Error('CSDL có liên kết dữ liệu bị hỏng')
    const objects = source.prepare("SELECT name,type,sql FROM sqlite_master WHERE type IN ('trigger','view')").all() as {name:string;type:string;sql:string}[]
    if (objects.some(object => object.type !== 'trigger' || !isStockGuard(object.name,object.sql))) throw new Error('Bản sao lưu chứa trigger/view ngoài cấu trúc ứng dụng')
    for (const [table, required] of Object.entries(REQUIRED_COLUMNS)) {
      const object = source.prepare("SELECT type FROM sqlite_master WHERE name=?").get(table) as { type: string } | undefined
      if (object?.type !== 'table') throw new Error(`Bản sao lưu thiếu bảng ${table}`)
      const columns = source.pragma(`table_info(${table})`) as { name: string; pk: number; type: string }[]
      if (required.some((name) => !columns.some((c) => c.name === name))) throw new Error(`Bản sao lưu sai cấu trúc bảng ${table}`)
      const key = table === 'inventory' ? 'variant_id' : table === 'settings' ? 'key' : 'id'
      if (!columns.some((c) => c.name === key && c.pk)) throw new Error(`Bản sao lưu thiếu khóa chính ${table}.${key}`)
      if (!columns.some((c) => c.name === key && (table === 'settings' ? /TEXT|CHAR|CLOB/i : /INT/i).test(c.type))) throw new Error(`Khóa chính ${table}.${key} sai kiểu dữ liệu`)
      const relations = source.pragma(`foreign_key_list(${table})`) as { from: string; table: string; to: string }[]
      for (const [from, target, to] of REQUIRED_RELATIONS[table] ?? []) {
        if (!relations.some((r) => r.from === from && r.table === target && r.to === to)) throw new Error(`Bản sao lưu thiếu ràng buộc ${table}.${from}`)
      }
    }
  } finally {
    source.close()
  }
}

export async function assertDifferentDatabaseFile(target: string, live: string): Promise<void> {
  if (resolve(target).toLowerCase() === resolve(live).toLowerCase()) throw new Error('Không được ghi đè CSDL đang sử dụng')
  const [a, b] = await Promise.all([stat(target).catch(() => null), stat(live).catch(() => null)])
  if (a && b && a.dev === b.dev && a.ino === b.ino) throw new Error('Tệp đích chính là CSDL đang sử dụng')
}

/** Tệp sao lưu thường nằm trên USB: đọc xong chỉ dọn những tệp phụ do chính lần đọc này tạo ra. */
async function leaveNoTrace<T>(path: string, read: () => T | Promise<T>): Promise<T> {
  const created = ['-wal', '-shm'].map((ext) => path + ext).filter((file) => !existsSync(file))
  try {
    return await read()
  } finally {
    for (const file of created) await rm(file, { force: true }).catch(() => undefined)
  }
}

export const checkDatabaseFile = (path: string): Promise<void> => leaveNoTrace(path, () => validateDatabaseFile(path))

export async function stageDatabaseSnapshot(sourcePath: string, stagePath: string): Promise<void> {
  const size = (await stat(sourcePath)).size
  if (size < 100 || size > 1024 * 1024 * 1024) throw new Error('Kích thước CSDL không hợp lệ hoặc vượt 1 GB')
  await leaveNoTrace(sourcePath, async () => {
    validateDatabaseFile(sourcePath)
    const source = new Database(sourcePath, { readonly: true, fileMustExist: true })
    try {
      await source.backup(stagePath)
    } finally {
      source.close()
    }
  })
  validateDatabaseFile(stagePath)
}

export interface RestoreLifecycle {
  close(): void
  open(): void
}

/**
 * Đưa bản đã kiểm tra vào thay dữ liệu đang dùng; không mở được thì trả đúng tệp cũ về chỗ.
 * `safetyCopy` là bản sao lưu vừa tạo, hoặc (`keepOld`) là tên mới của chính tệp cũ khi nó hỏng đến mức không sao chép được.
 */
export async function replaceDatabaseWithRollback(
  target: string, staged: string, safetyCopy: string, lifecycle: RestoreLifecycle, keepOld = false
): Promise<void> {
  const displaced = keepOld ? safetyCopy : `${target}.previous-${randomUUID()}`
  let displacedLive = false
  lifecycle.close()
  try {
    await moveDatabaseFile(target, displaced)
    displacedLive = true
    await rename(staged, target)
    lifecycle.open()
    validateDatabaseFile(target)
    if (!keepOld) await removeDatabaseFile(displaced)
  } catch (error) {
    try { lifecycle.close() } catch { /* failed initialization may already be closed */ }
    try {
      if (displacedLive) {
        // Không xóa được -wal của bản mới thì dừng tại đây, kẻo SQLite trộn nó vào tệp cũ.
        for (const ext of ['', '-wal', '-shm']) await rm(target + ext, { force: true })
        await moveDatabaseFile(displaced, target)
      }
      lifecycle.open()
    } catch (recoveryError) {
      throw new Error(`Phục hồi thất bại: ${String(error)}. Không mở lại được CSDL; bản an toàn còn tại ${safetyCopy}. ${String(recoveryError)}`)
    }
    throw new Error(`Phục hồi thất bại, đã mở lại dữ liệu trước đó: ${String(error)}`)
  } finally {
    await removeDatabaseFile(staged)
  }
}
