import type Database from 'better-sqlite3'
import { foldText, hasWords, searchWords } from '../../shared/searchText'

const ready = new WeakSet<Database.Database>()

/**
 * LIKE của SQLite chỉ bỏ qua hoa/thường với chữ không dấu. Hàm này cho câu lệnh dùng
 * `has_words(cột || char(10) || cột, @từ khóa)` để tìm không cần dấu, không phân biệt hoa thường.
 */
export function enableTextSearch(db: Database.Database): Database.Database {
  if (ready.has(db)) return db
  let query: unknown = null
  let words: string[] = []
  db.function('has_words', { deterministic: true }, (text: unknown, keyword: unknown) => {
    if (keyword !== query) { query = keyword; words = searchWords(keyword) }
    return hasWords(foldText(text), words) ? 1 : 0
  })
  ready.add(db)
  return db
}
