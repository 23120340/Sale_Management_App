import { ipcMain } from 'electron'
import { rawDb } from '../db'

export function registerActivity(): void {
  ipcMain.handle('activity:list', (_e, opts) => {
    const o = (opts ?? {}) as {
      entityType?: string
      action?: string
      field?: string
      from?: string
      to?: string
      keyword?: string
      limit?: number
    }
    const where: string[] = []
    const params: Record<string, unknown> = {}
    if (o.entityType) {
      where.push('entity_type = @entityType')
      params.entityType = o.entityType
    }
    if (o.action) {
      where.push('action = @action')
      params.action = o.action
    }
    if (o.field) {
      where.push('field = @field')
      params.field = o.field
    }
    if (o.from) {
      where.push('date(created_at) >= date(@from)')
      params.from = o.from
    }
    if (o.to) {
      where.push('date(created_at) <= date(@to)')
      params.to = o.to
    }
    if (o.keyword) {
      where.push('(entity_name LIKE @kw OR field LIKE @kw OR note LIKE @kw)')
      params.kw = `%${o.keyword}%`
    }
    params.limit = o.limit ?? 500
    return rawDb()
      .prepare(
        `SELECT * FROM activity_log
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY id DESC LIMIT @limit`
      )
      .all(params)
  })
}
