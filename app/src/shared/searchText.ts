/** Bỏ dấu, bỏ hoa/thường: "Nguyễn", "NGUYỄN" và "nguyen" thành cùng một chuỗi. */
export function foldText(value: unknown): string {
  const text = String(value ?? '')
  // Mã hàng, số điện thoại chỉ có ASCII: khỏi phải tách dấu.
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7f]*$/.test(text)) return text.toLowerCase()
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
}

/** Mỗi từ được tìm riêng, nên "nguyen hoa" vẫn ra "Nguyễn Thị Hoa". */
export function searchWords(query: unknown): string[] {
  return foldText(query).slice(0, 200).split(/\s+/).filter(Boolean)
}

/** Dùng cho danh sách đã nạp sẵn: chuẩn hóa văn bản một lần, tìm nhiều lần. */
export function hasWords(foldedText: string, words: string[]): boolean {
  return words.every((word) => foldedText.includes(word))
}

/** Khách hay được tìm bằng số gõ kiểu "0912 345 678", "0912.345.678" hoặc "+84912345678". */
export function phoneQuery(query: unknown): string | null {
  const digits = String(query ?? '').trim().replace(/[\s().-]/g, '').replace(/^\+84/, '0')
  return /^\d{3,15}$/.test(digits) ? digits : null
}
