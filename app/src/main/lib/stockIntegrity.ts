import type Database from 'better-sqlite3'

/** Exact definitions are also checked before restoring a database. */
export const STOCK_GUARDS: Record<string, string> = Object.fromEntries(
  ['inventory', 'lens_stock'].flatMap(table => ['INSERT', 'UPDATE'].map(event => {
    const name = `app_nonnegative_${table}_${event.toLowerCase()}`
    return [name, `CREATE TRIGGER ${name} BEFORE ${event} ON ${table}
      WHEN NEW.quantity IS NULL OR typeof(NEW.quantity) <> 'integer' OR NEW.quantity < 0
      BEGIN SELECT RAISE(ABORT, 'Tồn kho phải là số nguyên không âm'); END`]
  }))
)
const canonicalSql = (sql: string): string => sql.trim().replace(/;$/, '').replace(/\s+/g, ' ')
export function isStockGuard(name: string, sql: string): boolean {
  return !!STOCK_GUARDS[name] && canonicalSql(sql) === canonicalSql(STOCK_GUARDS[name])
}

export function ensureStockIntegrity(db: Database.Database): void {
  // Legacy negatives are reset by the requested upgrade, with the original row
  // retained in the activity log. No sales, receipts or cash entries are invented.
  for (const table of ['inventory', 'lens_stock']) {
    const key = table === 'inventory' ? 'variant_id' : 'id'
    const negatives = db.prepare(`SELECT * FROM ${table} WHERE quantity < 0`).all() as Record<string, unknown>[]
    for (const before of negatives) {
      db.prepare(`UPDATE ${table} SET quantity=0 WHERE ${key}=?`).run(before[key])
      db.prepare(`INSERT INTO activity_log(entity_type,entity_id,entity_name,action,field,old_value,new_value,note)
        VALUES(?,?,?,?,?,?,?,?)`).run('inventory', before[key], `${table}#${before[key]}`, 'update', 'quantity',
          JSON.stringify(before), JSON.stringify({ ...before, quantity: 0 }), 'Nâng cấp: đặt tồn âm về 0 theo yêu cầu; chưa phải số đếm thực tế, không phát sinh chứng từ tiền')
    }
  }
  for (const [name, sql] of Object.entries(STOCK_GUARDS)) {
    db.exec(`DROP TRIGGER IF EXISTS ${name}`)
    db.exec(sql)
  }
}
