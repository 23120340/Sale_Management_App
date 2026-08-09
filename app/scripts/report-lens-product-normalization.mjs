import Database from 'better-sqlite3'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

function argValue(name) {
  const idx = process.argv.indexOf(name)
  return idx >= 0 ? process.argv[idx + 1] : null
}

function timestamp() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

function csvCell(value) {
  if (value == null) return ''
  const s = String(value)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function writeCsv(path, rows) {
  const headers = rows.length ? Object.keys(rows[0]) : []
  const body = [headers.map(csvCell).join(','), ...rows.map((row) => headers.map((h) => csvCell(row[h])).join(','))].join('\n')
  writeFileSync(path, body + '\n', 'utf8')
}

function stripVietnamese(value) {
  return String(value ?? '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function compactSpaces(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ')
}

function normalizeIndex(value) {
  return String(value ?? '').replace(/\b(\d)\s*[,.]\s*(\d{1,2})\b/g, (_m, a, b) => `${a}.${String(b).padEnd(2, '0')}`)
}

function normalizeTextKey(value) {
  let s = stripVietnamese(normalizeIndex(value)).toLowerCase()
  s = s
    .replace(/\bsingapo(?:re)?\b/g, 'singapore')
    .replace(/\bthai\b/g, 'thai')
    .replace(/\btrong kinh\b/g, 'trong')
    .replace(/\b2 trong\b/g, 'hai trong')
    .replace(/\bda trong\b/g, 'da trong')
    .replace(/\bchong anh sang xanh\b/g, 'chong anh xanh')
    .replace(/\bloc anh sang xanh\b/g, 'loc anh xanh')
    .replace(/\bblue ?cut\b/g, 'bluecut')
    .replace(/\buv\s*(\d{3})\b/g, 'uv$1')
  s = s.replace(/[^a-z0-9.]+/g, ' ')
  return compactSpaces(s)
}

function normalizeMaterialKey(value) {
  return normalizeTextKey(value)
    .replace(/^trong\s+/, '')
    .replace(/^lens\s+/, '')
}

function suggestedName(name) {
  let s = compactSpaces(normalizeIndex(name))
  const replacements = [
    [/\bSingapo\b/gi, 'Singapore'],
    [/\btrong thai\b/gi, 'tròng Thái'],
    [/\bTrong Thai\b/g, 'Tròng Thái'],
    [/\bchong anh sang xanh\b/gi, 'chống ánh sáng xanh'],
    [/\bloc anh sang xanh\b/gi, 'lọc ánh sáng xanh'],
    [/\bdoi mau\b/gi, 'đổi màu'],
    [/\btrang cung\b/gi, 'tráng cứng']
  ]
  for (const [from, to] of replacements) s = s.replace(from, to)
  return s
}

function suggestedMaterial(material) {
  let s = compactSpaces(normalizeIndex(material))
  s = s.replace(/\btrong\b/gi, 'Tròng')
  return s
}

function isLensCategory(row) {
  const group = normalizeTextKey(row.categoryGroup)
  const name = normalizeTextKey(row.categoryName)
  return group === 'trong' || name.includes('trong')
}

function collectRows(db) {
  return db
    .prepare(
      `SELECT p.id, p.name, p.sku, p.material, p.lens_type AS lensType, p.status,
              c.name AS categoryName, c.group_name AS categoryGroup,
              COALESCE((SELECT SUM(i.quantity)
                        FROM variants v JOIN inventory i ON i.variant_id = v.id
                        WHERE v.product_id = p.id), 0) AS stock,
              COALESCE((SELECT COUNT(*) FROM lens_stock ls WHERE ls.product_id = p.id), 0) AS lensStockRows,
              COALESCE((SELECT SUM(ls.quantity) FROM lens_stock ls WHERE ls.product_id = p.id), 0) AS lensStockQty,
              COALESCE((SELECT SUM(MAX(ls.quantity, 0)) FROM lens_stock ls WHERE ls.product_id = p.id), 0) AS lensStockPositiveQty,
              COALESCE((SELECT COUNT(*)
                        FROM invoice_items ii JOIN variants v ON v.id = ii.variant_id
                        WHERE v.product_id = p.id), 0) AS salesCount,
              COALESCE((SELECT SUM(ii.quantity)
                        FROM invoice_items ii JOIN variants v ON v.id = ii.variant_id
                        WHERE v.product_id = p.id), 0) AS salesQty,
              COALESCE((SELECT COUNT(*)
                        FROM stock_in_items sii JOIN variants v ON v.id = sii.variant_id
                        WHERE v.product_id = p.id), 0) AS stockInCount,
              COALESCE((SELECT SUM(sii.quantity)
                        FROM stock_in_items sii JOIN variants v ON v.id = sii.variant_id
                        WHERE v.product_id = p.id), 0) AS stockInQty
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       ORDER BY p.id`
    )
    .all()
    .filter(isLensCategory)
}

function decorate(row) {
  const nameSuggestion = suggestedName(row.name)
  const materialSuggestion = suggestedMaterial(row.material)
  const nameKey = normalizeTextKey(nameSuggestion)
  const materialKey = normalizeMaterialKey(materialSuggestion)
  const typeKey = String(row.lensType ?? '').trim().toLowerCase() || 'single'
  const canonicalKey = `${typeKey}|${materialKey}|${nameKey}`
  const suspectedFixes = []
  if (nameSuggestion !== row.name) suspectedFixes.push('name_spelling')
  if (materialSuggestion !== (row.material ?? '')) suspectedFixes.push('material_format')
  return {
    ...row,
    suggestedName: nameSuggestion,
    suggestedMaterial: materialSuggestion,
    canonicalKey,
    nameKey,
    materialKey,
    typeKey,
    suspectedFixes: suspectedFixes.join(';')
  }
}

function buildReport(dbPath) {
  const db = new Database(dbPath, { readonly: true, fileMustExist: true })
  try {
    const products = collectRows(db).map(decorate)
    const groups = new Map()
    for (const product of products) {
      const group = groups.get(product.canonicalKey) ?? []
      group.push(product)
      groups.set(product.canonicalKey, group)
    }

    const duplicateGroups = [...groups.entries()]
      .filter(([, items]) => items.length > 1)
      .map(([canonicalKey, items]) => ({ canonicalKey, items }))
    const candidateKeys = new Set(duplicateGroups.map((g) => g.canonicalKey))
    for (const product of products) {
      if (product.suspectedFixes) candidateKeys.add(product.canonicalKey)
    }
    const candidates = products.filter((product) => candidateKeys.has(product.canonicalKey))
    const groupRows = [...groups.entries()]
      .filter(([canonicalKey, items]) => candidateKeys.has(canonicalKey) || items.length > 1)
      .map(([canonicalKey, items]) => ({
        canonical_key: canonicalKey,
        product_count: items.length,
        product_ids: items.map((it) => it.id).join(';'),
        current_names: items.map((it) => it.name).join(' | '),
        suggested_names: [...new Set(items.map((it) => it.suggestedName))].join(' | '),
        materials: [...new Set(items.map((it) => it.material ?? ''))].join(' | '),
        suggested_materials: [...new Set(items.map((it) => it.suggestedMaterial ?? ''))].join(' | '),
        total_stock: items.reduce((s, it) => s + Number(it.stock || 0), 0),
        lens_stock_rows: items.reduce((s, it) => s + Number(it.lensStockRows || 0), 0),
        lens_stock_qty: items.reduce((s, it) => s + Number(it.lensStockQty || 0), 0),
        sales_count: items.reduce((s, it) => s + Number(it.salesCount || 0), 0),
        stock_in_count: items.reduce((s, it) => s + Number(it.stockInCount || 0), 0)
      }))

    return {
      summary: {
        db: dbPath,
        lens_products: products.length,
        candidate_products: candidates.length,
        candidate_groups: groupRows.length,
        duplicate_name_groups: duplicateGroups.length,
        total_stock: products.reduce((s, it) => s + Number(it.stock || 0), 0),
        total_lens_stock_qty: products.reduce((s, it) => s + Number(it.lensStockQty || 0), 0),
        total_sales_count: products.reduce((s, it) => s + Number(it.salesCount || 0), 0),
        total_stock_in_count: products.reduce((s, it) => s + Number(it.stockInCount || 0), 0)
      },
      products,
      candidates,
      groupRows
    }
  } finally {
    db.close()
  }
}

function main() {
  const dbArg = argValue('--db')
  if (!dbArg) {
    throw new Error('Missing --db <path>')
  }
  const dbPath = resolve(dbArg)
  if (!existsSync(dbPath)) throw new Error(`DB not found: ${dbPath}`)
  const outRoot = resolve(argValue('--out') ?? join('docs', `lens-product-normalization-${timestamp()}`))
  mkdirSync(outRoot, { recursive: true })

  const report = buildReport(dbPath)
  writeFileSync(join(outRoot, 'summary.json'), JSON.stringify(report.summary, null, 2), 'utf8')
  writeCsv(
    join(outRoot, 'lens-products-all.csv'),
    report.products.map((p) => ({
      id: p.id,
      name: p.name,
      suggested_name: p.suggestedName,
      sku: p.sku,
      material: p.material,
      suggested_material: p.suggestedMaterial,
      lens_type: p.lensType,
      status: p.status,
      category: p.categoryName,
      category_group: p.categoryGroup,
      stock: p.stock,
      lens_stock_rows: p.lensStockRows,
      lens_stock_qty: p.lensStockQty,
      lens_stock_positive_qty: p.lensStockPositiveQty,
      sales_count: p.salesCount,
      sales_qty: p.salesQty,
      stock_in_count: p.stockInCount,
      stock_in_qty: p.stockInQty,
      canonical_key: p.canonicalKey,
      suspected_fixes: p.suspectedFixes
    }))
  )
  writeCsv(join(outRoot, 'lens-product-candidate-groups.csv'), report.groupRows)
  writeCsv(
    join(outRoot, 'lens-product-standardization-candidates.csv'),
    report.candidates.map((p) => ({
      id: p.id,
      name: p.name,
      suggested_name: p.suggestedName,
      sku: p.sku,
      material: p.material,
      suggested_material: p.suggestedMaterial,
      lens_type: p.lensType,
      stock: p.stock,
      lens_stock_rows: p.lensStockRows,
      lens_stock_qty: p.lensStockQty,
      sales_count: p.salesCount,
      stock_in_count: p.stockInCount,
      canonical_key: p.canonicalKey,
      suspected_fixes: p.suspectedFixes
    }))
  )

  console.log(`Read-only report created from ${basename(dbPath)}:`)
  console.log(outRoot)
  console.log(JSON.stringify(report.summary, null, 2))
}

main()
