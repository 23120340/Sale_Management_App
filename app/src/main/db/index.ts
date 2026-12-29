import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema'
import schemaSql from './schema.sql?raw'
import { seed } from './seed'
import { normalizeAllLensStockRows, resyncTrongInventory } from '../lib/lens'
import { ensureStockCheckSchema } from '../lib/stockChecks'
import { PRODUCT_ALIAS_SCHEMA } from '../lib/productAliases'
import { INVOICE_SOURCE_EVIDENCE_SCHEMA } from '../lib/invoiceSourceEvidence'
import { ensureStockIntegrity } from '../lib/stockIntegrity'
import { DOCUMENT_REQUEST_SCHEMA } from '../lib/documentRequests'
import { SCAN_SCHEMA } from '../scan/store'

let sqlite: Database.Database | null = null
let dbInstance: BetterSQLite3Database<typeof schema> | null = null

export function dbFilePath(): string {
  return join(app.getPath('userData'), 'salemanagement.db')
}

export function initDatabase(): void {
  if (sqlite) throw new Error('CSDL đã được mở')
  const dbPath = dbFilePath()
  const connection = new Database(dbPath)
  try {
    connection.pragma('journal_mode = WAL')
    connection.pragma('foreign_keys = ON')
    connection.transaction(() => {
      connection.exec(schemaSql)
      migrate(connection)
      ensureStockCheckSchema(connection)
      connection.exec(PRODUCT_ALIAS_SCHEMA)
      connection.exec(SCAN_SCHEMA)
      seed(connection)
    })()
    dbInstance = drizzle(connection, { schema })
    sqlite = connection
  } catch (error) {
    connection.close()
    sqlite = null
    dbInstance = null
    throw error
  }
  // eslint-disable-next-line no-console
  console.log('[DB] Database initialized at:', dbPath)
}

/** Thêm cột mới cho CSDL đã tồn tại (idempotent). */
function migrate(sqlite: Database.Database): void {
  const hasColumn = (table: string, col: string): boolean =>
    (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col)
  const add = (table: string, col: string, ddl: string): void => {
    if (!hasColumn(table, col)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
  }
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      entity_name TEXT,
      action TEXT NOT NULL,
      field TEXT,
      old_value TEXT,
      new_value TEXT,
      note TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_activity_log_created ON activity_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_activity_log_entity ON activity_log(entity_type, entity_id);
  `)
  // Bản thử trước từng lưu 1 ngày ghé/khách: chuyển sang lịch sử nếu ngày đó không trùng hóa đơn.
  if (hasColumn('customers', 'visit_date')) {
    sqlite.exec(`INSERT INTO customer_visits (customer_id, date)
      SELECT c.id, c.visit_date FROM customers c
      WHERE c.visit_date IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.status<>'cancelled' AND i.date=c.visit_date)
        AND NOT EXISTS (SELECT 1 FROM customer_visits v WHERE v.customer_id=c.id AND v.date=c.visit_date);
      ALTER TABLE customers DROP COLUMN visit_date;`)
  }
  add('suppliers', 'is_official', 'is_official INTEGER NOT NULL DEFAULT 0')
  add('invoices', 'delivered', 'delivered INTEGER NOT NULL DEFAULT 1')
  add('invoices', 'source', 'source TEXT')
  add('invoices', 'supplier_id', 'supplier_id INTEGER REFERENCES suppliers(id)')
  sqlite.exec(INVOICE_SOURCE_EVIDENCE_SCHEMA)
  add('invoice_items', 'sph', 'sph TEXT')
  add('invoice_items', 'cyl', 'cyl TEXT')
  add('invoice_items', 'add_power', 'add_power TEXT')
  add('invoice_items', 'eye', 'eye TEXT')
  // NULL means a legacy invoice whose actual stock deduction is unproven.
  add('invoice_items', 'stock_source', "stock_source TEXT CHECK(stock_source IN ('inventory', 'lens'))")
  add('stock_in_items', 'sph', 'sph TEXT')
  add('stock_in_items', 'cyl', 'cyl TEXT')
  add('stock_in_items', 'add_power', 'add_power TEXT')
  add('stock_in_items', 'eye', 'eye TEXT')
  add('products', 'lens_type', 'lens_type TEXT')
  // Đa tròng / hai tròng: tồn theo Cận (sph) + ADD (add_power) + mắt (eye L/R)
  add('lens_stock', 'add_power', "add_power TEXT NOT NULL DEFAULT ''")
  add('lens_stock', 'eye', "eye TEXT NOT NULL DEFAULT ''")
  // Khóa duy nhất phải gồm cả add_power + eye (nếu không, đa tròng cùng Cận sẽ đụng nhau)
  sqlite.exec('DROP INDEX IF EXISTS idx_lens_stock_key')
  sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_lens_stock_key ON lens_stock(product_id, sph, cyl, add_power, eye)')
  ensureStockIntegrity(sqlite)
  sqlite.exec(DOCUMENT_REQUEST_SCHEMA)
  sqlite.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('_draft_scope',?)").run(randomUUID())
  normalizeAllLensStockRows(sqlite)
  const lensProducts = sqlite
    .prepare(
      `SELECT DISTINCT p.id
       FROM products p
       JOIN categories c ON c.id = p.category_id
       JOIN lens_stock ls ON ls.product_id = p.id
       WHERE c.group_name = 'Tròng' AND p.status <> 'inactive'`
    )
    .all() as { id: number }[]
  for (const product of lensProducts) resyncTrongInventory(sqlite, product.id)


}

/** Drizzle instance (truy vấn có kiểu). */
export function db(): BetterSQLite3Database<typeof schema> {
  if (!dbInstance) throw new Error('CSDL chưa được khởi tạo')
  return dbInstance
}

/** better-sqlite3 thô (dùng cho transaction / câu lệnh phức tạp). */
export function rawDb(): Database.Database {
  if (!sqlite) throw new Error('CSDL chưa được khởi tạo')
  return sqlite
}

export function closeDatabase(): void {
  sqlite?.close()
  sqlite = null
  dbInstance = null
}

export { schema }
