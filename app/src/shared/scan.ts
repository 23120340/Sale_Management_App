import { normalizeOpticalType } from './opticalTypes'
export interface LabelBarcode { text: string; format: string }
export interface LabelFields {
  rawText: string
  barcodes: LabelBarcode[]
  brands: string[]
  companies: string[]
  modelCodes: string[]
  labelPrice: number | null
  warnings: string[]
  /** Nhóm chất liệu đọc được trên tem (Kim loại / Nhựa / Gọng ốc). Máy chủ bổ sung khi đối chiếu danh mục. */
  materials?: string[]
  /** Internal reading evidence; never filled from catalog sale/cost prices. */
  priceEvidence?: { value: number; confidence: number; confirmations: number }[]
  /** Confidence of the amount itself, not of unrelated text on the label. */
  priceConfidence?:number
  /** Confidence of the main OCR text; only used to stabilize a face without SKU. */
  primaryConfidence?:number
  /** Present for new OCR: uncertain text is retained in raw/modelCodes for audit,
   * but only these model readings may claim an exact catalog identity. */
  trustedModelCodes?:string[]
}
export interface ScanCandidate {
  variantId: number; productId: number; name: string; sku: string | null
  brandName: string | null; supplierName: string | null; categoryGroup: string | null
  stock: number; salePrice: number; color: string | null; size: string | null
  reasons: string[]; exact: boolean; snapshot: string
  /** Unique strongest match from label evidence; never an automatic confirmation. */
  bestMatch?: boolean
}
export interface ScanJob {
  id: string; draftId: string; status: string; createdAt: string
  fields: LabelFields | null; candidates: ScanCandidate[]; error: string | null
  selectedVariant: number | null; selectedSnapshot: string | null; invoiceId: number | null
  selectedCandidate: ScanCandidate | null
  sideCount: number; expectedSides: number
  confirmationValid: boolean; confirmationReason: string
}
export interface ScanSessionInfo {
  url: string; qr: string; expiresAt: number; certificatePath: string; fingerprint: string
}
export function productBarcode(value:LabelBarcode):boolean {
  return !value.text.includes('://')&&value.text.length<=128&&(/^[A-Z0-9._/-]{3,128}$/i.test(value.text)||
    (value.format!=='QRCode'&&/\d/.test(value.text)&&/^[A-Z0-9._/-]+(?: [A-Z0-9._/-]+){1,2}$/i.test(value.text)))
}
export function scanText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()
}

export function uniqueLabelValues(values: string[], key = scanText): string[] {
  const seen=new Set<string>()
  return values.map(v=>v.normalize('NFKC').trim().replace(/\s+/g,' ')).filter(v=>{
    const identity=key(v)||v.toLocaleUpperCase();if(!v||seen.has(identity))return false
    seen.add(identity);return true
  })
}
export function labelBrandKey(value:string):string {
  const text=scanText(value).replace(/^(?:THUONG HIEU|NHAN HIEU|HIEU|BRAND) /,'')
    .replace(/(?: (?:EYE ?WEAR|EYE ?GLASSES|GLASSES|OPTICAL|OPTICS))+$/,'')
  return (text||scanText(value)).replace(/ /g,'')
}
export function labelCompanyKey(value:string):string {
  let text=scanText(value),previous=''
  const prefix=/^(?:CONG TY|CTY|TNHH|CO PHAN|CP|THUONG MAI|TM|DICH VU|DV|MAT KINH|KINH MAT|MTV) /
  while(previous!==text){previous=text;text=text.replace(prefix,'').replace(/ (?:CO LTD|CO|LTD|JSC|LLC)$/,'')}
  return (text||scanText(value)).replace(/ /g,'')
}
/** Match full name tokens, allowing OCR spacing without matching An Phu inside Tan Phu. */
export function containsLabelName(raw:string,key:string):boolean {
  return key.length>=3&&new RegExp('(?:^| )'+key.split('').join(' *')+'(?= |$)').test(scanText(raw))
}

export function labelMaterials(value: string): string[] {
  const source=value.length<=80&&!value.includes('\n')?normalizeOpticalType(value):value
  const text = scanText(source).replace(/CHAT *LIEU/g,' CHAT LIEU ')
  return [
    ['Kim loại', ['KIMLOAI', 'KIMLOAL', 'KIMIOAI', 'METAL', 'TITAN', 'TITANIUM', 'INOX', 'STAINLESS', 'STAINLESSSTEEL', 'HOPKIM', 'ALLOY']],
    ['Nhựa', ['NHUA', 'PLASTIC', 'TR90', 'ACETATE', 'ACETAT', 'ULTEM', 'NYLON', 'CELLULOSE']],
    ['Gọng ốc', ['GONGOC', 'RIMLESS', 'KHOAN']]
  ].filter(([, words]) => (words as string[]).some(word => new RegExp('(?:^| )'+word.split('').join(' *')+'(?= |$)').test(text))).map(([name]) => name as string)
}

export function normalizeLabelFields(fields:LabelFields):LabelFields {
  const materialValues=fields.materials??[]
  return {...fields,companies:uniqueLabelValues(fields.companies,labelCompanyKey),brands:uniqueLabelValues(fields.brands,labelBrandKey),
    modelCodes:uniqueLabelValues(fields.modelCodes.map(v=>v.toUpperCase())),
    ...(fields.trustedModelCodes!==undefined?{trustedModelCodes:uniqueLabelValues(fields.trustedModelCodes.map(v=>v.toUpperCase()))}:{}),
    materials:uniqueLabelValues([...labelMaterials(materialValues.join('\n')),...materialValues.filter(v=>!labelMaterials(v).length)])}
}

/** Combine complementary sides without reparsing conflicting/noisy raw text as the final price. */
export function mergeLabelSides(sides: LabelFields[]): LabelFields {
  const unique = (values: string[]): string[] => [...new Set(values)]
  const prices = [...new Set(sides.map(s => s.labelPrice).filter((v): v is number => v !== null))]
  return normalizeLabelFields({
    rawText: sides.map(s => s.rawText).join('\n\n--- MẶT CÒN LẠI ---\n\n'),
    barcodes: sides.flatMap(s => s.barcodes).filter((b, i, all) => all.findIndex(v => v.text === b.text && v.format === b.format) === i),
    brands: unique(sides.flatMap(s => s.brands)), companies: unique(sides.flatMap(s => s.companies)),
    materials: unique(sides.flatMap(s => s.materials ?? [])), modelCodes: unique(sides.flatMap(s => s.modelCodes)),
    labelPrice: prices.length === 1 ? prices[0] : null,
    priceEvidence: sides.flatMap(s => s.priceEvidence ?? []),
    priceConfidence:prices.length===1?Math.max(0,...sides.filter(s=>s.labelPrice===prices[0]).map(s=>s.priceConfidence??0)):0,
    primaryConfidence:sides.length?Math.min(...sides.map(s=>s.primaryConfidence??0)):0,
    ...(sides.some(s=>s.trustedModelCodes!==undefined)?{trustedModelCodes:unique(sides.flatMap(s=>s.trustedModelCodes??s.modelCodes))}:{}),
    warnings: unique([...sides.flatMap(s => s.warnings), ...(prices.length > 1 ? ['Hai mặt đọc ra giá khác nhau: cần đối chiếu tem'] : [])])
  })
}

/** Parse only visible amounts with separators or explicit units; never promote a model/date into money. */
export function nonModelToken(value:string):boolean{
  const compact=scanText(value).replace(/ /g,'')
  return /^(?:TR90|ISO\d+|NYLON\d+|20\d{2})$/.test(compact)||
    /^(?:NK|XK|NSX|HSD)(?:0[1-9]|1[0-2])(?:19|20)\d{2}$/.test(compact)||/VN[DE](?:L)?$/.test(compact)
}
export function parseLabelText(rawText: string, barcodes: LabelBarcode[] = []): LabelFields {
  const prices = [...rawText.matchAll(/\b(\d{1,3}(?:[.,][ \t]*\d{3}){1,3})(?:[ \t]*(?:VN[ĐD]|[ĐD])|\b)/gi)]
    // A split amount needs a currency suffix or its own line; "63, 482, Thiên Lôi" is an address.
    .filter(m => {
      if (!/[ \t]/.test(m[1]) || /(?:VN[ĐD]|[Đđd])\s*$/i.test(m[0])) return true
      const before=rawText.slice(0,m.index).split('\n').at(-1)!.trim()
      const after=rawText.slice(m.index!+m[1].length).split('\n')[0].trim()
      return before==='' && after===''
    })
    .map(m => Number(m[1].replace(/[., \t]/g, '')))
    .concat([...rawText.matchAll(/\b(\d{1,3}(?:[ \t]+\d{3}){1,2}|\d{5,10})[ \t]*(?:VN[ĐD]|₫|[Đđd])(?=$|[\s.,;:])/gi)].map(m=>Number(m[1].replace(/[ \t]/g,''))))
    .filter(n => Number.isSafeInteger(n) && n >= 10000 && n <= 1000000000)
  const normalized = scanText(rawText+' '+barcodes.map(b=>b.text).join(' ')).replace(/ /g,'')
  const brandNames = ['VELATURA', 'RISTAKY', 'SKYLINE', 'PISO', 'CR-V', 'CERATO', 'CHALLIOL', 'ORIHANA']
  const companies = ['ANH CƯỜNG', 'VIỆT Á', 'HANADI', 'VƯƠNG THỊNH', 'HƯNG THỊNH PHÁT', 'JIN YING', 'TUYẾT HÀ']
  // A color suffix wrapped onto the next line is still the same printed model.
  const codeText=rawText.replace(/\b([A-Z0-9]*\d{3,}[A-Z0-9]*)[ \t]*\n+[ \t]*([-_][A-Z]\d{1,3})\b/gi,'$1$2')
  const modelCodes = [...new Set([...(codeText.match(/\b[A-Z0-9]+(?:[-_][A-Z0-9]+)+\b/gi) ?? []),
    ...(rawText.match(/\b[A-Z]{1,20}\d{3,}[A-Z0-9]*\b/gi) ?? [])]
    .map(v => v.toUpperCase()).filter(v => /\d/.test(v) && /[A-Z]/.test(v) && v.length >= 5 && v.length <= 64))]
  // Model lines can have only two digits and a separate color: "balance02 C1".
  // Keep this rule to whole lines, excluding address/material/brand labels.
  for (const line of rawText.split(/\n+/)) {
    const clean = scanText(line)
    if (/^(?:HIEU|BRAND|CHAT LIEU|XUAT XU|DIA CHI|DC |HDSD|THONG SO|DT |TEL |PHONE )/.test(clean)) continue
    const code = line.trim().toUpperCase().replace(/\s+/g, ' ')
    if (/^[A-Z][A-Z0-9._/-]*\d[A-Z0-9._/-]*(?: C\s*[A-Z0-9-]+)?$/.test(code) && code.length >= 5 && code.length <= 64 && !/^(?:TR-?90|ISO\d+|NYLON\d+)$/.test(code)) modelCodes.push(code)
  }
  const printedBrands = rawText.split(/\n+/).map(line => scanText(line).match(/^(?:HIEU|BRAND)\s+([A-Z0-9][A-Z0-9 ]{1,28})$/)?.[1])
    .filter((v): v is string => !!v && !/^(?:KOREA|CHINA|JAPAN|ITALY|VIETNAM|TRUNG QUOC|HAN QUOC)$/.test(v))
  const amounts = [...new Set(prices)]
  return { rawText, barcodes, brands: [...new Set([...brandNames.filter(b => normalized.includes(scanText(b).replace(/ /g,''))), ...printedBrands])],
    companies: companies.filter(c => normalized.includes(scanText(c).replace(/ /g,''))), modelCodes: [...new Set(modelCodes)].filter(v=>!nonModelToken(v)), materials: labelMaterials(rawText),
    labelPrice: amounts.length === 1 ? amounts[0] : null,
    warnings: [...(amounts.length > 1 ? ['Tem có nhiều giá: cần đối chiếu'] : []),
      ...(barcodes.some(b => !productBarcode(b)) ? ['QR địa chỉ/tem chống giả chỉ để tham khảo, không phải mã sản phẩm'] : [])] }
}
