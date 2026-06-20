import type Database from 'better-sqlite3'
import { scryptSync, randomBytes } from 'node:crypto'

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':')
  if (!salt || !hash) return false
  const test = scryptSync(password, salt, 64).toString('hex')
  return test === hash
}

/** Nạp dữ liệu mẫu lần đầu (chỉ khi bảng trống). */
export function seed(db: Database.Database): void {
  const supplierCount = (db.prepare('SELECT COUNT(*) AS c FROM suppliers').get() as { c: number }).c
  if (supplierCount === 0) {
    const ins = db.prepare('INSERT INTO suppliers (name) VALUES (?)')
    const suppliers = ['Tuyết Hà', '101', 'Anh Cường', 'ONE WAY', 'AR GROUP', 'Hào Phát', 'Chiến Thắng', 'Việt Á']
    const insMany = db.transaction((rows: string[]) => rows.forEach((n) => ins.run(n)))
    insMany(suppliers)
  }

  const catCount = (db.prepare('SELECT COUNT(*) AS c FROM categories').get() as { c: number }).c
  if (catCount === 0) {
    const ins = db.prepare('INSERT INTO categories (name, group_name) VALUES (?, ?)')
    const cats: [string, string][] = [
      ['Gọng nhựa', 'Gọng'],
      ['Gọng kim loại', 'Gọng'],
      ['Gọng nhựa + kim loại', 'Gọng'],
      ['Gọng ốc', 'Gọng'],
      ['Gọng trẻ em', 'Gọng'],
      ['Kính mát', 'Kính mát'],
      ['Kính mát trẻ em', 'Kính mát'],
      ['Tròng kính', 'Tròng'],
      ['Phụ kiện', 'Phụ kiện'],
      ['Hàng khác', 'Khác']
    ]
    const insMany = db.transaction((rows: [string, string][]) => rows.forEach((r) => ins.run(r[0], r[1])))
    insMany(cats)
  }

  const brandCount = (db.prepare('SELECT COUNT(*) AS c FROM brands').get() as { c: number }).c
  if (brandCount === 0) {
    // Gắn thương hiệu vào NCC theo tên (an toàn với mọi id)
    const ins = db.prepare(
      'INSERT INTO brands (name, supplier_id) SELECT ?, id FROM suppliers WHERE name = ?'
    )
    const brands: [string, string][] = [
      ['CATINO', 'Tuyết Hà'],
      ['OLIVE', 'Tuyết Hà'],
      ['BLAKE', 'Tuyết Hà'],
      ['EXFASH', '101'],
      ['PARIM', '101'],
      ['ACCEDE EYEWEAR', 'Anh Cường'],
      ['BELLINI', 'Anh Cường'],
      ['ELLE', 'AR GROUP'],
      ['VIGCOM', 'Chiến Thắng'],
      ['VENUS', 'Chiến Thắng'],
      ['TITAN', 'Việt Á'],
      ['BOLON', 'Hào Phát']
    ]
    const insMany = db.transaction((rows: [string, string][]) => rows.forEach((r) => ins.run(r[0], r[1])))
    insMany(brands)
  }

  const insSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
  insSetting.run('lowStockThreshold', '1')
  insSetting.run('reorderPoint', '3')
  insSetting.run('shopName', 'CỬA HÀNG MẮT KÍNH')
  insSetting.run('shopPhone', '')
  insSetting.run('shopAddress', '')

  const userCount = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c
  if (userCount === 0) {
    db.prepare(
      'INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)'
    ).run('admin', hashPassword('admin'), 'Quản trị', 'owner')
  }
}
