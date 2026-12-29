import { ipcMain } from 'electron'
import { rawDb } from '../db'
import { dateRange } from '../lib/reportFilters'
import { queryLimit, recordInput, textValue } from '../lib/mutationValidation'
import { enableTextSearch } from '../lib/searchSql'

export function registerActivity(): void {
  ipcMain.handle('activity:list', (_e, opts) => {
    const o = recordInput(opts ?? {}, 'Bộ lọc nhật ký')
    const dates = dateRange(o)
    const where: string[] = []
    const params: Record<string, unknown> = {}
    if (o.entityType) {
      where.push('entity_type = @entityType')
      params.entityType = textValue(o.entityType, 'Loại nhật ký', true)
    }
    if (o.action) {
      where.push('action = @action')
      params.action = textValue(o.action, 'Thao tác', true)
    }
    if (o.field) {
      where.push('field = @field')
      params.field = textValue(o.field, 'Trường dữ liệu', true)
    }
    if (dates.from) {
      where.push('date(created_at) >= date(@from)')
      params.from = dates.from
    }
    if (dates.to) {
      where.push('date(created_at) <= date(@to)')
      params.to = dates.to
    }
    if (o.keyword) {
      where.push("has_words(IFNULL(entity_name,'') || char(10) || IFNULL(field,'') || char(10) || IFNULL(note,''), @kw)")
      const keyword = textValue(o.keyword, 'Từ khóa', true)!
      if (keyword.length > 500) throw new Error('Từ khóa tối đa 500 ký tự')
      params.kw = keyword
      enableTextSearch(rawDb())
    }
    params.limit = queryLimit(o.limit, 500, 5000)
    return rawDb()
      .prepare(
        `SELECT * FROM activity_log
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY id DESC LIMIT @limit`
      )
      .all(params)
  })
}
