import { productBarcode, normalizeLabelFields, uniqueLabelValues, labelBrandKey, labelCompanyKey, type LabelFields } from './scan'

export interface LabelSummary { company: string; brand: string; material: string; price: string; code: string }

/** Only facts read from the label, never values filled from a chosen product. */
export function labelSummary(fields: LabelFields | null | undefined): LabelSummary {
  if (!fields) return { company: '', brand: '', material: '', price: '', code: '' }
  fields=normalizeLabelFields(fields)
  // Show every observed code, but confident ones first: the summary keeps only three.
  const trusted = new Set((fields.trustedModelCodes ?? fields.modelCodes).map(v => v.toUpperCase()))
  const models = [...fields.modelCodes].sort((a, b) => Number(trusted.has(b.toUpperCase())) - Number(trusted.has(a.toUpperCase())))
  const codes = [...fields.barcodes.filter(productBarcode).map(b => b.text), ...models]
  return {
    company: uniqueLabelValues(fields.companies,labelCompanyKey).join(', '),
    brand: uniqueLabelValues(fields.brands,labelBrandKey).join(', '),
    material: (fields.materials ?? []).join(' + '),
    price: fields.labelPrice == null ? '' : fields.labelPrice.toLocaleString('vi-VN') + ' ₫',
    code: uniqueLabelValues(codes.map(v=>v.toUpperCase())).slice(0, 3).join(', ')
  }
}
