import { app } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join, parse, relative, isAbsolute, resolve } from 'node:path'
import { createDatabaseBackup, listDatabaseBackups, localStamp } from './backup'
import { withBackgroundSnapshot } from './databaseMaintenance'

/** Bản sao ngoài máy: ổ cứng hỏng hay mất máy thì bản sao trong máy cũng mất theo. */
interface OutsideConfig { dir: string; since: string; lastAt?: string }
export interface OutsideStatus { dir: string | null; lastAt: string | null; error: string | null; sameDrive: boolean }

const KEEP = 30
const LATE_DAYS = 3
const PREFIX = 'sao-luu-'
const configPath = (): string => join(app.getPath('userData'), 'outside-backup.json')

let failure: string | null = null
let copying: Promise<void> | null = null

function loadConfig(): OutsideConfig | null {
  try {
    const raw = JSON.parse(readFileSync(configPath(), 'utf8')) as Partial<OutsideConfig>
    return typeof raw.dir === 'string' && isAbsolute(raw.dir) && typeof raw.since === 'string' ? raw as OutsideConfig : null
  } catch { return null }
}

function saveConfig(config: OutsideConfig | null): void {
  const staging = `${configPath()}.tmp`
  writeFileSync(staging, JSON.stringify(config ?? {}))
  renameSync(staging, configPath())
}

/** Mỗi máy một thư mục con: dọn bản cũ không bao giờ đụng tệp của máy khác hay tệp riêng của chủ tiệm. */
const machineFolder = (dir: string): string => join(dir, `Sao luu Mat Kinh - ${hostname().replace(/[^\w-]+/g, '-') || 'may'}`)

const digest = async (path: string): Promise<string> => createHash('sha256').update(await readFile(path)).digest('hex')

function reasonText(error: unknown): string {
  const code = String((error as { code?: unknown } | null)?.code ?? '')
  if (code === 'OUTSIDE_MISSING' || code === 'ENOENT' || code === 'ENODEV') return 'Không thấy thư mục đã chọn. Hãy cắm USB hoặc chọn lại.'
  if (code === 'ENOSPC') return 'USB hoặc ổ đĩa đã đầy.'
  if (/^(EACCES|EPERM|EROFS)$/.test(code)) return 'Windows không cho ghi vào thư mục này. Hãy chọn thư mục khác.'
  return error instanceof Error ? error.message : String(error)
}

async function copyTo(dir: string, source: string): Promise<void> {
  if (!existsSync(dir)) throw Object.assign(new Error('missing'), { code: 'OUTSIDE_MISSING' })
  const folder = machineFolder(dir)
  await mkdir(folder, { recursive: true })
  for (const name of await readdir(folder)) if (name.startsWith(PREFIX) && name.endsWith('.dang-chep')) await rm(join(folder, name), { force: true })
  const target = join(folder, `${PREFIX}${localStamp()}-${randomUUID().slice(0, 4)}.db`), staging = `${target}.dang-chep`
  try {
    await copyFile(source, staging)
    // USB lỗi có thể báo ghi xong mà nội dung sai.
    if ((await digest(staging)) !== (await digest(source))) throw new Error('Bản chép ra bị sai nội dung. Hãy thử USB khác.')
    await rename(staging, target)
  } finally { await rm(staging, { force: true }).catch(() => undefined) }
  const copies = (await readdir(folder)).filter((name) => /^sao-luu-\d{8}-\d{6}-[\da-f]{4}\.db$/.test(name)).sort().reverse()
  for (const name of copies.slice(KEEP)) await rm(join(folder, name), { force: true }).catch(() => undefined)
}

function run(operation: () => Promise<void>): Promise<void> {
  const running = (copying ?? Promise.resolve()).catch(() => undefined).then(operation)
  copying = running
  void running.catch(() => undefined).then(() => { if (copying === running) copying = null })
  return running
}

async function copyNewest(config: OutsideConfig): Promise<void> {
  const newest = (await listDatabaseBackups()).find((item) => item.reason === 'auto-daily')
  if (!newest) return
  try {
    await copyTo(config.dir, newest.path)
    saveConfig({ ...config, lastAt: new Date().toISOString() })
    failure = null
  } catch (error) { failure = reasonText(error); throw new Error(failure) }
}

/** Mỗi ngày một bản; chưa cắm USB thì lần kiểm tra sau (mỗi giờ) thử lại. */
export function ensureOutsideBackup(): Promise<void> {
  return run(async () => {
    const config = loadConfig()
    if (!config || (config.lastAt && localStamp(new Date(config.lastAt)).slice(0, 8) === localStamp().slice(0, 8))) return
    await copyNewest(config)
  })
}

/** Bấm tay: chép dữ liệu của lúc này, không phải của đầu ngày. */
export function copyOutsideNow(): Promise<void> {
  return run(async () => {
    const config = loadConfig()
    if (!config) throw new Error('Chưa chọn thư mục ngoài máy')
    if (!existsSync(config.dir)) { failure = reasonText({ code: 'OUTSIDE_MISSING' }); throw new Error(failure) }
    await withBackgroundSnapshot(() => createDatabaseBackup('auto-daily'))
    await copyNewest(config)
  })
}

export async function setOutsideDirectory(dir: string | null): Promise<void> {
  if (dir) {
    const inside = relative(resolve(app.getPath('userData')), resolve(dir))
    if (!inside.startsWith('..') && !isAbsolute(inside)) throw new Error('Thư mục này nằm trong dữ liệu của app. Hãy chọn USB hoặc thư mục khác.')
    if (!(await stat(dir)).isDirectory()) throw new Error('Hãy chọn một thư mục')
  }
  await run(async () => { failure = null; saveConfig(dir ? { dir: resolve(dir), since: new Date().toISOString() } : null) })
}

export function outsideStatus(): OutsideStatus {
  const config = loadConfig()
  if (!config) return { dir: null, lastAt: null, error: null, sameDrive: false }
  const sameDrive = parse(config.dir).root.toLowerCase() === parse(resolve(app.getPath('userData'))).root.toLowerCase()
    && !/onedrive|google|drive|dropbox|icloud/i.test(config.dir)
  return { dir: config.dir, lastAt: config.lastAt ?? null, error: failure, sameDrive }
}

/** Chỉ làm phiền khi đã trễ nhiều ngày mà vẫn chưa chép được. */
export function outsideWarning(now = Date.now()): string | null {
  const config = loadConfig()
  if (!config || !failure) return null
  const days = Math.floor((now - Date.parse(config.lastAt ?? config.since)) / 86400000)
  return days >= LATE_DAYS ? `Đã ${days} ngày chưa chép được bản sao ra ngoài máy. ${failure}` : null
}
