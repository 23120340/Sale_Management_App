import { normalizePowerInput } from './lensPower'

export const RX_FIELDS = ['sphOd', 'cylOd', 'axisOd', 'addOd', 'sphOs', 'cylOs', 'axisOs', 'addOs', 'pd'] as const
type RxField = typeof RX_FIELDS[number]
export type PrescriptionValues = Record<RxField, string | null> & { note: string; lensType: string | null }
export type ParsedRx = PrescriptionValues & { warnings: string[] }

const EMPTY: PrescriptionValues = {
  sphOd: null, cylOd: null, axisOd: null, addOd: null,
  sphOs: null, cylOs: null, axisOs: null, addOs: null, pd: null, lensType: null, note: ''
}
const NUMBER = '[+-]?\\s*(?:\\d+(?:[.,]\\d+)?|[.,]\\d+)'
const rightLabels = new Set(['P', 'MP', 'PHẢI', 'OD'])

function text(value: unknown, label: string, max = 10000): string {
  if (value == null) return ''
  if (typeof value !== 'string') throw new Error(`${label} phải là văn bản`)
  if (value.length > max || value.includes('\0')) throw new Error(`${label} quá dài hoặc chứa ký tự không hợp lệ`)
  return value
}

function unscaled(value: unknown, label: string, min: number, max: number, integer = false): string | null {
  if (value == null || value === '') return null
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error(`${label} phải là số`)
  const raw = String(value).trim().replace(',', '.')
  if (!raw) return null
  if (!/^\d+(?:\.\d+)?$/.test(raw)) throw new Error(`${label} chưa đúng định dạng`)
  const n = Number(raw)
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw new Error(`${label} cần nằm trong khoảng ${min}–${max}${integer ? ' và là số nguyên' : ''}`)
  }
  return String(n)
}

export function normalizePrescriptionInput(input: unknown): PrescriptionValues {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Thông tin độ kính không hợp lệ')
  const data = input as Record<string, unknown>
  const out: PrescriptionValues = { ...EMPTY, note: text(data.note, 'Ghi chú độ kính') }
  for (const field of ['sphOd', 'cylOd', 'addOd', 'sphOs', 'cylOs', 'addOs'] as const) out[field] = normalizePowerInput(data[field])
  out.axisOd = unscaled(data.axisOd, 'Trục mắt phải', 0, 180, true)
  out.axisOs = unscaled(data.axisOs, 'Trục mắt trái', 0, 180, true)
  if (typeof data.pd === 'string' && data.pd.includes('/')) {
    const parts = data.pd.split('/')
    if (parts.length !== 2) throw new Error('PD cần là một số hoặc cặp số ngăn bằng /')
    out.pd = parts.map(p => unscaled(p, 'PD', 10, 85)).join('/')
    if (out.pd.startsWith('/') || out.pd.endsWith('/')) throw new Error('PD chưa đủ hai giá trị')
  } else out.pd = unscaled(data.pd, 'PD', 20, 85)
  out.lensType = text(data.lensType, 'Loại tròng', 100).trim() || null
  if (out.note.trim() && !RX_FIELDS.some(field => out[field] != null)) {
    const parsed = parsePrescription(out.note)
    for (const field of RX_FIELDS) out[field] = parsed[field]
  }
  return out
}

export function hasPrescription(rx: Record<string, unknown> | undefined | null): boolean {
  if (!rx) return false
  return [...RX_FIELDS, 'note'].some(field => rx[field] != null && String(rx[field]).trim() !== '')
}

/** Parse labelled evidence. Preserve raw text instead of guessing an eye, a sign or SPH/CYL role. */
export function parsePrescription(value: unknown): ParsedRx {
  const raw = text(value, 'Nguyên văn độ kính')
  const out: ParsedRx = { ...EMPTY, note: raw, warnings: [] }
  if (!raw.trim()) return out
  const source = raw.normalize('NFC').replace(/[−–—]/g, '-')
  const mask = source.split('')
  const warn = (message: string): void => { if (!out.warnings.includes(message)) out.warnings.push(message) }
  const power = (token: string): string | null => {
    try {
      const normalized = normalizePowerInput(token)
      if (normalized != null && Math.abs(Number(normalized) * 4 - Math.round(Number(normalized) * 4)) > 1e-8) warn('Có số độ lẻ cần đối chiếu; đã giữ nguyên, chưa làm tròn')
      return normalized
    } catch { warn('Có số độ chưa đọc được; xem nguyên văn'); return null }
  }
  const signedOrZero = (token: string): boolean => /^[+-]/.test(token.trim()) || Number(token.replace(/\s+/g, '').replace(',', '.')) === 0
  let conflictingPd = false
  for (const match of source.matchAll(/(?<!\p{L})(?:PD|DD|ĐD)\s*(\d+(?:[.,]\d+)?)/giu)) {
    const start = match.index!, end = start + match[0].length
    if (source.slice(end).trimStart().startsWith('/')) { warn('PD có nhiều số, cần xác nhận từng giá trị'); continue }
    try {
      const pd = unscaled(match[1], 'PD', 20, 85)
      if (out.pd && out.pd !== pd) { conflictingPd = true; warn('Có các giá trị PD khác nhau') }
      if (!conflictingPd) out.pd = pd
    } catch { warn('PD cần kiểm tra lại đơn vị hoặc chữ số') }
    mask.splice(start, end - start, ...' '.repeat(end - start))
  }
  if (conflictingPd) out.pd = null
  const masked = mask.join('')
  const labels = [...masked.matchAll(/(?<!\p{L})(PHẢI|TRÁI|MP|MT|OD|OS|P|T)(?=\s*(?:[+\-\d]|KO\b|KHÔNG\b|VIỄN\b|CẬN\b|LOẠN\b|O\d))/giu)]
    .filter((m, index) => index > 0 || !/\d/.test(masked[m.index! - 1] || ''))
  const counts = { Od: 0, Os: 0 }
  for (let index = 0; index < labels.length; index++) {
    const match = labels[index]
    const eye = rightLabels.has(match[1].toUpperCase()) ? 'Od' : 'Os'
    counts[eye]++
    const start = match.index! + match[0].length, end = labels[index + 1]?.index ?? masked.length
    let body = masked.slice(start, end)
    const axisMatches = [...body.matchAll(/(?<!\p{L})(?:X|×|NHÂN)\s*(\d+(?:[.,]\d+)?)/giu)]
    const addMatches = [...body.matchAll(new RegExp(`\\bADD\\s*(${NUMBER})`, 'giu'))]
    for (const token of [...axisMatches, ...addMatches].sort((a,b) => b.index! - a.index!)) {
      body = body.slice(0,token.index) + ' '.repeat(token[0].length) + body.slice(token.index! + token[0].length)
    }
    const fields: Partial<Record<RxField, string | null>> = {}
    if (axisMatches.length === 1) {
      try { fields[`axis${eye}`] = unscaled(axisMatches[0][1], 'Trục', 0, 180, true) }
      catch { warn(`Trục mắt ${eye === 'Od' ? 'phải' : 'trái'} chưa hợp lệ`) }
    } else if (axisMatches.length > 1) warn('Một mắt có nhiều trục khác nhau; chưa tự chọn')
    if (addMatches.length === 1 && signedOrZero(addMatches[0][1])) fields[`add${eye}`] = power(addMatches[0][1])
    else if (addMatches.length) warn('ADD chưa rõ dấu hoặc có nhiều giá trị')
    body = body.trim().replace(/^[;,:\s]+/, '')
    let remainder = body
    let leading: string | null = null
    const zero = /^(?:KO|KHÔNG)\s*ĐỘ(?!\p{L})/iu.exec(body)
    const semantic = new RegExp(`^(CẬN|VIỄN)\\s*(${NUMBER})`, 'iu').exec(body)
    const first = new RegExp(`^(${NUMBER})`, 'u').exec(body)
    if (zero) { leading = '0'; remainder = body.slice(zero[0].length) }
    else if (semantic) {
      const sign = semantic[1].toUpperCase() === 'CẬN' ? '-' : '+'
      if (/^[+-]/.test(semantic[2].trim()) && !semantic[2].trim().startsWith(sign)) warn('Dấu số độ khác mô tả CẬN/VIỄN; cần đối chiếu')
      else leading = power(sign + semantic[2].replace(/^[+-]?\s*/, ''))
      remainder = body.slice(semantic[0].length)
    } else if (first) {
      if (signedOrZero(first[1])) leading = power(first[1])
      else warn(`SPH mắt ${eye === 'Od' ? 'phải' : 'trái'} chưa có dấu; giữ nguyên văn để xác nhận`)
      remainder = body.slice(first[0].length)
    } else warn('Có nhãn mắt nhưng chưa xác định được SPH')
    if (remainder.trimStart().startsWith('/')) warn('Số sau / chưa rõ là CYL, ADD hay PD')
    else {
      const second = new RegExp(`^\\s*(${NUMBER})`, 'u').exec(remainder)
      if (second && signedOrZero(second[1])) { fields[`cyl${eye}`] = power(second[1]); remainder = remainder.slice(second[0].length) }
    }
    if (axisMatches.length && fields[`cyl${eye}`] == null) warn('Chỉ có một số độ kèm trục; cần xác nhận số đó là SPH hay CYL')
    else fields[`sph${eye}`] = leading
    Object.assign(out, fields)
    if (remainder.replace(/\b(?:VÀ|ĐỘ)\b/giu, '').replace(/[\s;,:]+/g, '')) warn('Còn nội dung chưa tách được; xem nguyên văn')
  }
  for (const eye of ['Od','Os'] as const) if (counts[eye] > 1) {
    for (const part of ['sph','cyl','axis','add'] as const) out[`${part}${eye}`] = null
    warn('Một mắt được ghi nhiều lần; cần chọn đúng lần đo')
  }
  if (!labels.length) {
    const bilateral = new RegExp(`(?:HAI\\s+MẮT\\s+(CẬN|VIỄN)\\s*(${NUMBER})|(CẬN|VIỄN)\\s*(${NUMBER})\\s+CHO\\s+(?:2|HAI)\\s+MẮT)`, 'iu').exec(source)
    if (bilateral) {
      const kind = (bilateral[1] || bilateral[3]).toUpperCase(), token = bilateral[2] || bilateral[4]
      const sign = kind === 'CẬN' ? '-' : '+'
      if (/^[+-]/.test(token.trim()) && !token.trim().startsWith(sign)) warn('Dấu số độ khác mô tả CẬN/VIỄN')
      else out.sphOd = out.sphOs = power(sign + token.replace(/^[+-]?\s*/, ''))
    } else warn('Chưa có nhãn mắt/ý nghĩa đủ rõ; nguyên văn được giữ để đối chiếu')
  }
  return out
}
