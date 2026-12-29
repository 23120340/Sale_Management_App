import { app } from 'electron'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { rawDb } from '../db'
import { logActivity } from './activityLog'
import { needsRecovery } from './startupError'
import { OWNER_PIN_REQUIRED } from '../../shared/ownerPin'

/** Mã PIN của chủ tiệm cho vài việc nguy hiểm; kiểm ở máy giữ dữ liệu nên máy khách cũng phải nhập. */
const KEY = '_owner_pin'
const OPEN_MS = 10 * 60 * 1000
const MAX_WRONG = 5
const WAIT_MS = 60 * 1000
const sessions = new Map<string, number>()
let wrong = 0, blockedUntil = 0

const hash = (pin: string, salt: Buffer): Buffer => scryptSync(pin, salt, 32)

function storedPin(): string | null {
  const db = rawDb()
  // Quên mã: chủ tiệm đặt tệp này vào thư mục dữ liệu trên máy chủ (xem README).
  const forgotten = join(app.getPath('userData'), 'quen-pin.txt')
  if (existsSync(forgotten)) {
    db.transaction(() => {
      if (db.prepare('DELETE FROM settings WHERE key=?').run(KEY).changes) logActivity(db, { entityType: 'system', entityId: null, action: 'update', note: 'Đã bỏ mã PIN bằng tệp quen-pin.txt' })
    })()
    rmSync(forgotten, { force: true })
    sessions.clear(); wrong = 0; blockedUntil = 0
  }
  return (db.prepare('SELECT value FROM settings WHERE key=?').get(KEY) as { value: string } | undefined)?.value || null
}

function sessionOpen(token: unknown): boolean {
  const until = typeof token === 'string' ? sessions.get(token) : undefined
  if (!until || until < Date.now()) { if (until) sessions.delete(token as string); return false }
  sessions.set(token as string, Date.now() + OPEN_MS)
  return true
}

export function ownerStatus(token: unknown): { hasPin: boolean; unlocked: boolean } {
  const hasPin = !!storedPin()
  return { hasPin, unlocked: !hasPin || sessionOpen(token) }
}

export function requireOwner(token: unknown): void {
  let pin: string | null
  try { pin = storedPin() }
  catch (error) {
    // Dữ liệu hỏng thì không đọc được mã; đừng chặn việc phục hồi.
    if (needsRecovery(error)) return
    throw error
  }
  if (pin && !sessionOpen(token)) throw new Error(OWNER_PIN_REQUIRED)
}

export function unlockOwner(pin: unknown): string {
  const stored = storedPin()
  if (!stored) throw new Error('Chưa đặt mã PIN')
  if (Date.now() < blockedUntil) throw new Error('Nhập sai nhiều lần. Chờ một phút rồi thử lại.')
  const [salt, expected] = stored.split(':').map((part) => Buffer.from(part, 'hex'))
  if (typeof pin !== 'string' || !/^\d{4,6}$/.test(pin) || !timingSafeEqual(hash(pin, salt), expected)) {
    if (++wrong >= MAX_WRONG) { wrong = 0; blockedUntil = Date.now() + WAIT_MS }
    throw new Error('Sai mã PIN')
  }
  wrong = 0
  for (const [token, until] of sessions) if (until < Date.now()) sessions.delete(token)
  const token = randomBytes(24).toString('hex')
  sessions.set(token, Date.now() + OPEN_MS)
  return token
}

export function setOwnerPin(pin: unknown, token: unknown): void {
  requireOwner(token)
  if (pin !== null && (typeof pin !== 'string' || !/^\d{4,6}$/.test(pin))) throw new Error('Mã PIN gồm 4 đến 6 chữ số')
  const db = rawDb()
  db.transaction(() => {
    if (pin === null) db.prepare('DELETE FROM settings WHERE key=?').run(KEY)
    else {
      const salt = randomBytes(16)
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, `${salt.toString('hex')}:${hash(pin as string, salt).toString('hex')}`)
    }
    logActivity(db, { entityType: 'system', entityId: null, action: 'update', note: pin === null ? 'Bỏ mã PIN' : 'Đặt mã PIN mới' })
  })()
  sessions.clear()
}
