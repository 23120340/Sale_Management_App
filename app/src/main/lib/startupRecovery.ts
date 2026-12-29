import { existsSync, statSync } from 'node:fs'
import { rename } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dbFilePath } from '../db'
import { listDatabaseBackups, localStamp, type BackupInfo } from './backup'
import { assertDifferentDatabaseFile, checkDatabaseFile, moveDatabaseFile, removeDatabaseFile, stageDatabaseSnapshot } from './databaseFiles'

export interface UsableBackup {
  path: string
  /** Giờ sao lưu, ví dụ "08:15 ngày 26/12/2026". */
  time: string
}

/** Tệp dữ liệu biến mất hoặc rỗng dù đã có bản sao lưu: mở tiếp sẽ thành một cửa hàng trống mà không ai hay. */
export async function assertDataFilePresent(): Promise<void> {
  const file = dbFilePath()
  if (existsSync(file) && statSync(file).size > 0) return
  if (!(await listDatabaseBackups()).length) return
  throw Object.assign(new Error('Không thấy tệp dữ liệu'), { code: 'DATA_FILE_MISSING' })
}

/** Giờ trong tên tệp đáng tin hơn ngày của tệp, vì ngày đổi khi chép sang máy khác. */
const stampOf = (item: BackupInfo): string => /-(\d{8}-\d{6})(?=[-.])/.exec(item.name)?.[1] ?? localStamp(new Date(item.createdAt))

export async function newestUsableBackup(): Promise<UsableBackup | null> {
  const items = (await listDatabaseBackups()).map((item) => ({ path: item.path, stamp: stampOf(item) }))
  for (const { path, stamp } of items.sort((a, b) => b.stamp.localeCompare(a.stamp))) {
    // Bản này cũng hỏng thì lùi về bản cũ hơn.
    if (!(await checkDatabaseFile(path).then(() => true, () => false))) continue
    const at = (from: number, to: number): string => stamp.slice(from, to)
    return { path, time: `${at(9, 11)}:${at(11, 13)} ngày ${at(6, 8)}/${at(4, 6)}/${at(0, 4)}` }
  }
  return null
}

/** Tệp hỏng chỉ đổi tên, còn nguyên để nhờ người cứu dữ liệu nếu cần. */
export const damagedFileName = (): string => `${dbFilePath()}.hong-${localStamp()}`

export async function recoverDataFile(source: string): Promise<void> {
  const target = dbFilePath(), staged = `${target}.restore-${randomUUID()}`
  try {
    await assertDifferentDatabaseFile(source, target)
    await stageDatabaseSnapshot(source, staged)
    // -wal cũ phải rời đi trước: SQLite sẽ trộn nó vào tệp mới cùng tên.
    await moveDatabaseFile(target, damagedFileName())
    await rename(staged, target)
  } finally {
    await removeDatabaseFile(staged)
  }
}
