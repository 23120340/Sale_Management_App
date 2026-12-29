import type Database from 'better-sqlite3'
import { dateValue, nameKey, recordInput, textValue } from './mutationValidation'
import { parsePrescription } from './prescriptions'
import { logActivity } from './activityLog'

import { normalizePhone } from '../../shared/phone'
export { normalizePhone } from '../../shared/phone'

export function normalizeCustomerPayload(value: unknown): {
  name: string; phone: string | null; address: string | null; birthday: string | null; note: string | null
} {
  const data = recordInput(value, 'Khách hàng')
  const name = textValue(data.name, 'Tên khách hàng', true)!.replace(/\s+/g, ' ')
  if (name.length > 200) throw new Error('Tên khách hàng quá dài')
  const birthdayText = textValue(data.birthday, 'Ngày sinh')
  const birthday = birthdayText ? dateValue(birthdayText) : null
  if (birthday && birthday > dateValue(null)) throw new Error('Ngày sinh đang sau ngày hiện tại')
  return { name, phone: normalizePhone(data.phone), address: textValue(data.address, 'Địa chỉ'), birthday,
    note: textValue(data.note, 'Ghi chú khách hàng') }
}

export function matchingCustomers(db: Database.Database, name: string, phone: string | null): { id: number; name: string }[] {
  if (!phone) return [] // Names alone are not a safe customer identity.
  const candidates = db.prepare('SELECT id,name,phone FROM customers WHERE phone IS NOT NULL').all() as { id: number; name: string; phone: string }[]
  return candidates.filter(row => {
    let normalized: string | null
    try { normalized = normalizePhone(row.phone) } catch { normalized = row.phone.trim() }
    return normalized === phone && nameKey(row.name) === nameKey(name)
  })
}

/** Safe inline customer creation for POS, within the caller's transaction. */
export function findOrCreateCustomer(db: Database.Database, value: unknown): number {
  const data = normalizeCustomerPayload(value)
  const matches = matchingCustomers(db, data.name, data.phone)
  if (matches.length > 1) throw new Error('Có nhiều hồ sơ cùng tên và số điện thoại; vui lòng chọn đúng khách hàng')
  if (matches[0]) return matches[0].id
  const inserted = db.prepare('INSERT INTO customers(name,phone,address,birthday,note) VALUES(@name,@phone,@address,@birthday,@note)').run(data)
  const id = Number(inserted.lastInsertRowid)
  logActivity(db, { entityType: 'customer', entityId: id, entityName: data.name, action: 'create', note: 'Tạo khách hàng khi bán hàng' })
  return id
}

export function movedAddressPrescription(address: string | null): ReturnType<typeof parsePrescription> | null {
  if (!address || !/(?:\b(?:P|T|MP|MT|OD|OS)\s*[+-]\s*\d|PHẢI\s*[+-]|TRÁI\s*[+-]|CẬN\s*\d|VIỄN\s*\d|\bPD\s*\d)/iu.test(address)) return null
  return parsePrescription(address)
}
