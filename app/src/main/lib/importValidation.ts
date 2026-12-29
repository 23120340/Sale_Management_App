import { parseImportNumber } from '../../shared/money'
export { parseImportNumber, importMoney } from '../../shared/money'
export function importKey(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ')
}

const ALIASES: Record<string, string[]> = {
  'ten khach': ['ten khach', 'ten khach hang', 'khach hang', 'ho ten', 'ho ten khach hang'],
  'khach hang': ['ten khach', 'ten khach hang', 'khach hang', 'ho ten', 'ho ten khach hang'],
  'sdt': ['sdt', 'dien thoai', 'so dien thoai'],
  'ngay': ['ngay', 'ngay ban', 'ngay mua', 'ngay xuat', 'ngay nhap', 'date'],
  'ma': ['ma', 'ma san pham', 'ma sp', 'ma hang', 'sku'],
  'ten san pham': ['ten san pham', 'ten sp'],
  'thuong hieu': ['thuong hieu', 'nhan hieu', 'brand'],
  'chat lieu': ['chat lieu'],
  'loai': ['loai', 'loai san pham'],
  'gioi': ['gioi tinh', 'gioi', 'nam nu'],
  'nam nu': ['gioi tinh', 'gioi', 'nam nu'],
  'sl': ['sl', 'so luong'],
  'gia': ['gia', 'gia ban', 'don gia'],
  'tien': ['tien', 'thanh tien', 'tong tien'],
  'so do': ['so do', 'do khach', 'do kh', 'so do mat', 'do kinh'],
  'ten trong': ['ten trong', 'ten trong kinh']
}

/** Exact aliases only: 'mã' must never match 'nam/nữ' or 'đổi màu'. */
export function importHeaderMatches(header: string, keys: string[]): boolean {
  return keys.some((key) => (ALIASES[importKey(key)] ?? [importKey(key)]).includes(importKey(header)))
}

export function pickImportValue(record: Record<string, unknown>, keys: string[]): unknown {
  const accepted = new Set(keys.flatMap((k) => ALIASES[importKey(k)] ?? [importKey(k)]))
  const matches = Object.entries(record).filter(([key, value]) => accepted.has(importKey(key)) && value != null && String(value).trim() !== '')
  if (matches.length > 1 && new Set(matches.map(([, v]) => String(v).trim())).size > 1) {
    throw new Error(`Có nhiều cột cùng nghĩa nhưng khác dữ liệu: ${matches.map(([key]) => key).join(', ')}. Vui lòng giữ một cột đúng.`)
  }
  return matches[0]?.[1] ?? null
}

/** Money/quantities require complete syntax; never turn '1,5' into 15. */
export function importQuantity(value: unknown, defaultValue = 0): number {
  const number = value == null || String(value).trim() === '' ? defaultValue : parseImportNumber(value, 'Số lượng')
  if (!Number.isSafeInteger(number) || number < 0 || number > 1e7) throw new Error('Số lượng phải là số nguyên không âm, tối đa 10.000.000')
  return number
}

export function importPhone(value: unknown): string | null {
  if (value == null || String(value).trim() === '') return null
  const raw = String(value).trim()
  if (raw.length > 40 || !/^[+\d() .-]+$/.test(raw)) throw new Error('SĐT chứa ký tự không hợp lệ')
  let phone = raw.replace(/[() .-]/g, '')
  if (phone.startsWith('+84') && phone.length === 12) phone = '0' + phone.slice(3)
  if (!/^0\d{9}$/.test(phone) && !/^\+[1-9]\d{7,14}$/.test(phone)) {
    throw new Error(`SĐT ${raw} cần kiểm tra: dùng dạng 0xxxxxxxxx hoặc +mã quốc gia; không tự thêm/bớt số`)
  }
  return phone
}

function dateParts(y: number, m: number, d: number): string {
  const date = new Date(Date.UTC(y, m - 1, d))
  if (y < 1900 || y > 2100 || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    throw new Error('Ngày không hợp lệ; dùng ngày/tháng/năm hoặc YYYY-MM-DD')
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function importDate(value: unknown): string | null {
  if (value == null || String(value).trim() === '') return null
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new Error('Ngày Excel không hợp lệ')
    // The workbook reader returns dates in UTC to avoid shifting a calendar day.
    return dateParts(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate())
  }
  if (typeof value === 'number') throw new Error('Ngày dạng số chưa được định dạng ngày trong Excel')
  const text = String(value).trim()
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (iso) return dateParts(+iso[1], +iso[2], +iso[3])
  const vn = text.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/)
  if (vn) return dateParts(+vn[3], +vn[2], +vn[1])
  throw new Error(`Ngày ${text} không rõ định dạng; dùng ngày/tháng/năm hoặc YYYY-MM-DD`)
}
