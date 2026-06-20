import { app } from 'electron'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import * as schema from './schema'
import schemaSql from './schema.sql?raw'
import { seed } from './seed'

let sqlite: Database.Database | null = null
let dbInstance: BetterSQLite3Database<typeof schema> | null = null

export function initDatabase(): void {
  const dbPath = join(app.getPath('userData'), 'salemanagement.db')
  sqlite = new Database(dbPath)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.exec(schemaSql)
  migrate(sqlite)
  dbInstance = drizzle(sqlite, { schema })
  seed(sqlite)
  // eslint-disable-next-line no-console
  console.log('[DB] Đã khởi tạo CSDL tại:', dbPath)
}

/** Thêm cột mới cho CSDL đã tồn tại (idempotent). */
function migrate(sqlite: Database.Database): void {
  const hasColumn = (table: string, col: string): boolean =>
    (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col)
  const add = (table: string, col: string, ddl: string): void => {
    if (!hasColumn(table, col)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
  }
  add('suppliers', 'is_official', 'is_official INTEGER NOT NULL DEFAULT 0')
  add('invoices', 'delivered', 'delivered INTEGER NOT NULL DEFAULT 1')
  add('invoices', 'source', 'source TEXT')
  add('invoices', 'supplier_id', 'supplier_id INTEGER REFERENCES suppliers(id)')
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
