import { app } from 'electron'
import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { dbFilePath, rawDb } from '../db'

export interface BackupInfo {
  name: string
  path: string
  size: number
  createdAt: string
  reason: string
}

function localStamp(date = new Date()): string {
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
  return name.replace(/^backup-/, '').replace(/-\d{8}-\d{6}\.db$/i, '')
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
  for (const item of auto.slice(keep)) await rm(item.path, { force: true })
}

export async function createDatabaseBackup(reason: string, targetPath?: string): Promise<BackupInfo> {
  const safeReason = cleanReason(reason)
  const dir = backupDirectory()
  await mkdir(dir, { recursive: true })
  rawDb().pragma('wal_checkpoint(TRUNCATE)')
  const path = targetPath ?? join(dir, `backup-${safeReason}-${localStamp()}.db`)
  await copyFile(dbFilePath(), path)
  const s = await stat(path)
  return {
    name: path.split(/[\\/]/).pop() ?? path,
    path,
    size: s.size,
    createdAt: s.birthtime.toISOString(),
    reason: safeReason
  }
}

export async function ensureDailyDatabaseBackup(): Promise<BackupInfo | null> {
  const prefix = `backup-auto-daily-${todayKey()}`
  const existing = (await listDatabaseBackups()).find((item) => item.name.startsWith(prefix))
  if (existing) return null
  const backup = await createDatabaseBackup('auto-daily')
  await pruneAutoBackups()
  return backup
}
