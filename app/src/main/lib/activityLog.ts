import type Database from 'better-sqlite3'

export interface LogEntry {
  entityType: 'product' | 'inventory' | 'invoice' | 'stock_in'
  entityId: number | null
  entityName?: string | null
  action: 'create' | 'update' | 'delete' | 'adjust'
  field?: string | null
  oldValue?: unknown
  newValue?: unknown
  note?: string | null
}

export function logActivity(db: Database.Database, entry: LogEntry): void {
  db.prepare(
    `INSERT INTO activity_log (entity_type, entity_id, entity_name, action, field, old_value, new_value, note)
     VALUES (@entityType, @entityId, @entityName, @action, @field, @oldValue, @newValue, @note)`
  ).run({
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    entityName: entry.entityName ?? null,
    action: entry.action,
    field: entry.field ?? null,
    oldValue: entry.oldValue == null ? null : String(entry.oldValue),
    newValue: entry.newValue == null ? null : String(entry.newValue),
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
  trackedFields: string[]
): void {
  for (const field of trackedFields) {
    const oldVal = before[field]
    const newVal = after[field]
    if (oldVal === newVal) continue
    if ((oldVal == null || oldVal === '') && (newVal == null || newVal === '')) continue
    logActivity(db, { entityType, entityId, entityName, action: 'update', field, oldValue: oldVal, newValue: newVal })
  }
}
