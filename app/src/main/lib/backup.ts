import { app } from 'electron'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { extname, join } from 'node:path'
import { dbFilePath, rawDb } from '../db'
import { assertDifferentDatabaseFile, removeDatabaseFile, validateDatabaseFile } from './databaseFiles'
import { withBackgroundSnapshot } from './databaseMaintenance'
import { needsRecovery, startupErrorText } from './startupError'
import { DAMAGED_WHILE_OPEN } from '../../shared/dataErrors'

export interface BackupInfo {
  name: string
  path: string
  size: number
  createdAt: string
  reason: string
}

export function localStamp(date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${y}${m}${d}-${hh}${mm}${ss}`
}

function todayKey(date = new Date()): string {
  return localStamp(date).slice(0, 8)
}

function cleanReason(reason: string): string {
  return reason
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'backup'
}

export function backupDirectory(): string {
  return join(app.getPath('userData'), 'backups')
}

function reasonFromName(name: string): string {
  return name.replace(/^backup-/, '').replace(/-\d{8}-\d{6}(?:-[a-f0-9-]+)?\.db$/i, '')
}

export async function listDatabaseBackups(): Promise<BackupInfo[]> {
  const dir = backupDirectory()
  await mkdir(dir, { recursive: true })
  const names = await readdir(dir)
  const items: BackupInfo[] = []
  for (const name of names) {
    if (!name.toLowerCase().endsWith('.db')) continue
    const path = join(dir, name)
    const s = await stat(path)
    if (!s.isFile()) continue
    items.push({
      name,
      path,
      size: s.size,
      createdAt: s.birthtime.toISOString(),
      reason: reasonFromName(name)
    })
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

async function pruneAutoBackups(keep = 30): Promise<void> {
  const auto = (await listDatabaseBackups()).filter((item) => item.name.startsWith('backup-auto-daily-'))
  for (const item of auto.slice(keep)) await removeDatabaseFile(item.path)
}

/** Bản sao dở (mất điện giữa chừng) và tệp phụ mà các bản trước 2.5 để sót lại. */
async function removeUnfinishedBackups(): Promise<void> {
  for (const name of await readdir(backupDirectory())) {
    const unfinished = /^backup-.+\.db\.partial-[0-9a-f-]{36}/i.exec(name)
    if (unfinished) await removeDatabaseFile(join(backupDirectory(), unfinished[0]))
  }
}

export async function createDatabaseBackup(reason: string, targetPath?: string): Promise<BackupInfo> {
  const safeReason = cleanReason(reason)
  const dir = backupDirectory()
  await mkdir(dir, { recursive: true })
  const path = targetPath ?? join(dir, `backup-${safeReason}-${localStamp()}-${randomUUID()}.db`)
  if (extname(path).toLowerCase() !== '.db') throw new Error('Tệp sao lưu phải có đuôi .db')
  await assertDifferentDatabaseFile(path, dbFilePath())
  const staging = `${path}.partial-${randomUUID()}`
  try {
    // SQLite's online backup includes committed WAL pages without a copy/checkpoint race.
    await rawDb().backup(staging)
    validateDatabaseFile(staging)
    await rename(staging, path)
    // Ghi đè bản cũ cùng tên: -wal còn sót của bản cũ sẽ bị SQLite trộn vào bản mới.
    for (const ext of ['-wal', '-shm']) await rm(path + ext, { force: true })
  } finally {
    await removeDatabaseFile(staging)
  }
  const s = await stat(path)
  return {
    name: path.split(/[\\/]/).pop() ?? path,
    path,
    size: s.size,
    createdAt: s.birthtime.toISOString(),
    reason: safeReason
  }
}

let automaticFailure: string | null = null

/** Lý do bản sao tự động của hôm nay chưa có; null khi mọi thứ ổn. */
export function automaticBackupFailure(): string | null {
  return automaticFailure
}

export async function ensureDailyDatabaseBackup(): Promise<BackupInfo | null> {
  return withBackgroundSnapshot(async () => {
    try {
      const prefix = `backup-auto-daily-${todayKey()}`
      const existing = (await listDatabaseBackups()).find((item) => item.name.startsWith(prefix))
      await removeUnfinishedBackups()
      const backup = existing ? null : await createDatabaseBackup('auto-daily')
      if (backup) await pruneAutoBackups()
      automaticFailure = null
      return backup
    } catch (error) {
      automaticFailure = needsRecovery(error) ? DAMAGED_WHILE_OPEN : startupErrorText(error)
      throw error
    }
  })
}
