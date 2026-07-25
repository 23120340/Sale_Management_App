export interface ParsedRx {
  note: string
  sphOd: string | null
  sphOs: string | null
}

/**
 * Phân tích chuỗi "số độ" tự do một cách THẬN TRỌNG.
 * Luôn giữ nguyên văn bản gốc ở `note`; chỉ tách độ cầu (SPH) khi có dấu +/- rõ ràng
 * để tránh "bịa" số liệu (vd "MẮT -3 VÀ -2" -> OD -3, OS -2).
 */
export function parsePrescription(text: unknown): ParsedRx {
  const raw = (text == null ? '' : String(text)).trim()
  const res: ParsedRx = { note: raw, sphOd: null, sphOs: null }
  if (!raw) return res
  const signed = raw.match(/[-+]\d+([.,]\d+)?/g)
  if (signed && signed.length > 0) {
    res.sphOd = signed[0].replace(',', '.')
    if (signed[1]) res.sphOs = signed[1].replace(',', '.')
  }
  return res
}

export function hasPrescription(rx: Record<string, unknown> | undefined | null): boolean {
  if (!rx) return false
  return Object.values(rx).some((v) => v !== null && v !== undefined && String(v).trim() !== '')
}