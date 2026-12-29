import type Database from 'better-sqlite3'

export interface LogEntry {
  entityType: 'product' | 'inventory' | 'invoice' | 'stock_in' | 'customer' | 'prescription' | 'import' | 'system' | 'stock_check'
  entityId: number | null
  entityName?: string | null
  action: 'create' | 'update' | 'delete' | 'adjust'
  field?: string | null
  oldValue?: unknown
  newValue?: unknown
  note?: string | null
}

export function logActivity(db: Database.Database, entry: LogEntry): void {
  const serialized = (value: unknown): string | null => value == null ? null : typeof value === 'object' ? JSON.stringify(value) : String(value)
  db.prepare(
    `INSERT INTO activity_log (entity_type, entity_id, entity_name, action, field, old_value, new_value, note)
     VALUES (@entityType, @entityId, @entityName, @action, @field, @oldValue, @newValue, @note)`
  ).run({
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    entityName: entry.entityName ?? null,
    action: entry.action,
    field: entry.field ?? null,
    oldValue: serialized(entry.oldValue),
    newValue: serialized(entry.newValue),
    note: entry.note ?? null
  })
}

/** So sánh object cũ/mới, ghi 1 dòng log cho mỗi field thực sự đổi giá trị. */
export function logFieldChanges(
  db: Database.Database,
  entityType: LogEntry['entityType'],
  entityId: number,
  entityName: string | null,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  trackedFields: string[],
  /** Đổi mã số thành tên dễ đọc trước khi ghi (thương hiệu, loại, công ty). */
  readable: (field: string, value: unknown) => unknown = (_field, value) => value
): void {
  for (const field of trackedFields) {
    const oldVal = before[field]
    const newVal = after[field]
    if (oldVal === newVal) continue
    if ((oldVal == null || oldVal === '') && (newVal == null || newVal === '')) continue
    logActivity(db, { entityType, entityId, entityName, action: 'update', field, oldValue: readable(field, oldVal), newValue: readable(field, newVal) })
  }
}
