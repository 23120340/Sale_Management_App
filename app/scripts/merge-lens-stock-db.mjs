import Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

function argValue(name) {
  const idx = process.argv.indexOf(name)
  return idx >= 0 ? process.argv[idx + 1] : null
}

function hasArg(name) {
  return process.argv.includes(name)
}

function timestamp() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

function hashFile(path) {
  const hash = createHash('sha256')
  hash.update(readFileSync(path))
  return hash.digest('hex')
}

function csvCell(value) {
  if (value == null) return ''
  const s = String(value)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function writeCsv(path, rows) {
  const headers = rows.length ? Object.keys(rows[0]) : []
  const body = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => headers.map((h) => csvCell(row[h])).join(','))
  ].join('\n')
  writeFileSync(path, body + '\n', 'utf8')
}

function round2(value) {
  return Math.round(value * 100) / 100
}

function cleanPowerText(value) {
  return String(value ?? '')
    .trim()
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(',', '.')
    .replace(/\s+/g, '')
}

function parseLensPower(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? round2(value) : null
  const raw = cleanPowerText(value)
  if (!raw) return null
  const s = raw.startsWith('+') ? raw.slice(1) : raw
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? round2(n) : null
}

function normalizeLensPower(value, emptyValue = '') {
  const raw = cleanPowerText(value)
  if (!raw) return emptyValue
  const n = parseLensPower(raw)
  if (n == null) return raw.startsWith('+') ? raw.slice(1) : raw
  if (n === 0 || Object.is(n, -0)) return '0'
  return String(n)
}

function normalizeEye(value) {
  return String(value ?? '').trim().toUpperCase()
}

function normalizeRow(row) {
  const addPower = normalizeLensPower(row.add_power, '')
  const eye = normalizeEye(row.eye)
  const isMulti = addPower !== '' || eye !== ''
  return {
    product_id: Number(row.product_id),
    sph: normalizeLensPower(row.sph, '0'),
    cyl: isMulti ? '' : normalizeLensPower(row.cyl ?? '0', '0'),
    add_power: addPower,
    eye
  }
}

function groupKey(row) {
  return `${row.product_id}\t${row.sph}\t${row.cyl}\t${row.add_power}\t${row.eye}`
}

function rowChanged(row, normalized) {
  return (
    String(row.sph) !== normalized.sph ||
    String(row.cyl ?? '') !== normalized.cyl ||
    String(row.add_power ?? '') !== normalized.add_power ||
    String(row.eye ?? '') !== normalized.eye
  )
}

function collect(db) {
  const rows = db
    .prepare(
      `SELECT ls.id, ls.product_id, p.name AS product_name,
              ls.sph, ls.cyl, ls.add_power, ls.eye, ls.quantity
       FROM lens_stock ls
       LEFT JOIN products p ON p.id = ls.product_id
       ORDER BY ls.product_id, CAST(ls.sph AS REAL), CAST(ls.cyl AS REAL), CAST(ls.add_power AS REAL), ls.eye, ls.id`
    )
    .all()

  const groups = new Map()
  for (const row of rows) {
    const normalized = normalizeRow(row)
    const key = groupKey(normalized)
    let group = groups.get(key)
    if (!group) {
      group = {
        ...normalized,
        product_name: row.product_name ?? '',
        quantity: 0,
        row_count: 0,
        ids: [],
        raw_values: [],
        changed: false
      }
      groups.set(key, group)
    }
    group.quantity += Number(row.quantity) || 0
    group.row_count += 1
    group.ids.push(row.id)
    group.raw_values.push(`${row.sph}/${row.cyl ?? ''}/${row.add_power ?? ''}/${row.eye ?? ''}:${row.quantity}`)
    group.changed = group.changed || rowChanged(row, normalized)
  }

  const groupRows = [...groups.values()].sort(
    (a, b) =>
      a.product_id - b.product_id ||
      (parseLensPower(a.add_power) ?? 0) - (parseLensPower(b.add_power) ?? 0) ||
      a.eye.localeCompare(b.eye) ||
      (parseLensPower(a.cyl) ?? 0) - (parseLensPower(b.cyl) ?? 0) ||
      (parseLensPower(a.sph) ?? 0) - (parseLensPower(b.sph) ?? 0)
  )

  return { rows, groups: groupRows }
}

function summarize(db, label) {
  const { rows, groups } = collect(db)
  const duplicateGroups = groups.filter((g) => g.row_count > 1)
  const changedGroups = groups.filter((g) => g.changed)
  const productTotals = new Map()
  for (const group of groups) {
    const total = productTotals.get(group.product_id) ?? {
      product_id: group.product_id,
      product_name: group.product_name,
      logical_quantity: 0,
      logical_positive_quantity: 0,
      logical_groups: 0
    }
    total.logical_quantity += group.quantity
    total.logical_positive_quantity += Math.max(0, group.quantity)
    total.logical_groups += 1
    productTotals.set(group.product_id, total)
  }

  const inventoryRows = db
    .prepare(
      `SELECT p.id AS product_id, p.name AS product_name,
              COALESCE(SUM(i.quantity), 0) AS inventory_quantity
       FROM products p
       JOIN variants v ON v.product_id = p.id
       JOIN inventory i ON i.variant_id = v.id
       WHERE p.id IN (SELECT DISTINCT product_id FROM lens_stock)
       GROUP BY p.id
       ORDER BY p.id`
    )
    .all()
  const inventoryByProduct = inventoryRows.map((row) => {
    const total = productTotals.get(row.product_id)
    return {
      product_id: row.product_id,
      product_name: row.product_name,
      inventory_quantity: row.inventory_quantity,
      lens_logical_quantity: total?.logical_quantity ?? 0,
      lens_positive_quantity: total?.logical_positive_quantity ?? 0,
      diff_inventory_vs_lens_positive: row.inventory_quantity - (total?.logical_positive_quantity ?? 0)
    }
  })

  return {
    label,
    summary: {
      label,
      lens_stock_rows: rows.length,
      normalized_groups: groups.length,
      duplicate_groups: duplicateGroups.length,
      groups_with_format_changes: changedGroups.length,
      total_quantity: rows.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0),
      total_positive_quantity: rows.reduce((sum, row) => sum + Math.max(0, Number(row.quantity) || 0), 0),
      logical_total_quantity: groups.reduce((sum, group) => sum + group.quantity, 0),
      logical_positive_quantity: groups.reduce((sum, group) => sum + Math.max(0, group.quantity), 0)
    },
    groups,
    duplicateGroups,
    changedGroups,
    inventoryByProduct
  }
}

function writeReports(outDir, prefix, report) {
  writeFileSync(join(outDir, `${prefix}-summary.json`), JSON.stringify(report.summary, null, 2), 'utf8')
  writeCsv(
    join(outDir, `${prefix}-lens-stock-logical-groups.csv`),
    report.groups.map((g) => ({
      product_id: g.product_id,
      product_name: g.product_name,
      sph: g.sph,
      cyl: g.cyl,
      add_power: g.add_power,
      eye: g.eye,
      quantity: g.quantity,
      source_row_count: g.row_count,
      source_ids: g.ids.join('|'),
      source_raw_values: g.raw_values.join(' | ')
    }))
  )
  writeCsv(
    join(outDir, `${prefix}-duplicate-groups.csv`),
    report.duplicateGroups.map((g) => ({
      product_id: g.product_id,
      product_name: g.product_name,
      sph: g.sph,
      cyl: g.cyl,
      add_power: g.add_power,
      eye: g.eye,
      merged_quantity: g.quantity,
      source_row_count: g.row_count,
      source_ids: g.ids.join('|'),
      source_raw_values: g.raw_values.join(' | ')
    }))
  )
  writeCsv(join(outDir, `${prefix}-inventory-by-product.csv`), report.inventoryByProduct)
}

function compareReports(before, after) {
  const afterMap = new Map(after.groups.map((g) => [groupKey(g), g]))
  const keys = new Set([...before.groups.map(groupKey), ...after.groups.map(groupKey)])
  const rows = []
  for (const key of keys) {
    const b = before.groups.find((g) => groupKey(g) === key)
    const a = afterMap.get(key)
    rows.push({
      product_id: b?.product_id ?? a?.product_id,
      product_name: b?.product_name ?? a?.product_name,
      sph: b?.sph ?? a?.sph,
      cyl: b?.cyl ?? a?.cyl,
      add_power: b?.add_power ?? a?.add_power,
      eye: b?.eye ?? a?.eye,
      before_quantity: b?.quantity ?? 0,
      after_quantity: a?.quantity ?? 0,
      diff: (a?.quantity ?? 0) - (b?.quantity ?? 0)
    })
  }
  return rows.sort(
    (a, b) =>
      a.product_id - b.product_id ||
      (parseLensPower(a.add_power) ?? 0) - (parseLensPower(b.add_power) ?? 0) ||
      String(a.eye ?? '').localeCompare(String(b.eye ?? '')) ||
      (parseLensPower(a.cyl) ?? 0) - (parseLensPower(b.cyl) ?? 0) ||
      (parseLensPower(a.sph) ?? 0) - (parseLensPower(b.sph) ?? 0)
  )
}

function mergeLensStock(db, groups) {
  const deleteRow = db.prepare('DELETE FROM lens_stock WHERE id = ?')
  const updateRow = db.prepare(
    `UPDATE lens_stock
     SET sph = @sph, cyl = @cyl, add_power = @add_power, eye = @eye, quantity = @quantity
     WHERE id = @id`
  )

  const run = db.transaction(() => {
    for (const group of groups) {
      const [keeper, ...rest] = group.ids
      for (const id of rest) deleteRow.run(id)
      updateRow.run({
        id: keeper,
        sph: group.sph,
        cyl: group.cyl,
        add_power: group.add_power,
        eye: group.eye,
        quantity: group.quantity
      })
    }
  })
  run()
}

async function main() {
  const dbPath = resolve(argValue('--db') ?? '')
  const dryRun = hasArg('--dry-run')
  if (!dbPath || !existsSync(dbPath)) {
    console.error('Usage: node scripts/merge-lens-stock-db.mjs --db <path-to-db> [--out <dir>] [--dry-run]')
    process.exit(2)
  }

  const outDir = resolve(argValue('--out') ?? join(dirname(dbPath), `lens-stock-merge-${timestamp()}`))
  mkdirSync(outDir, { recursive: true })

  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')

  const beforeHash = hashFile(dbPath)
  const beforeCopy = join(outDir, `${basename(dbPath)}.before-copy`)
  copyFileSync(dbPath, beforeCopy)
  if (existsSync(`${dbPath}-wal`)) copyFileSync(`${dbPath}-wal`, join(outDir, `${basename(dbPath)}-wal.before-copy`))
  if (existsSync(`${dbPath}-shm`)) copyFileSync(`${dbPath}-shm`, join(outDir, `${basename(dbPath)}-shm.before-copy`))
  await db.backup(join(outDir, `${basename(dbPath)}.before-backup`))

  const before = summarize(db, 'before')
  writeReports(outDir, 'before', before)

  if (!dryRun) {
    mergeLensStock(db, before.groups)
  }

  const after = summarize(db, dryRun ? 'after-dry-run' : 'after')
  writeReports(outDir, dryRun ? 'after-dry-run' : 'after', after)
  const comparison = compareReports(before, after)
  writeCsv(join(outDir, 'before-after-logical-quantity-comparison.csv'), comparison)

  const integrity = db.prepare('PRAGMA integrity_check').get()
  writeFileSync(join(outDir, 'integrity-check.json'), JSON.stringify(integrity, null, 2), 'utf8')

  if (!dryRun) await db.backup(join(outDir, `${basename(dbPath)}.after-backup`))
  db.close()

  const afterHash = hashFile(dbPath)
  const result = {
    dbPath,
    outDir,
    dryRun,
    beforeHash,
    afterHash,
    dbSizeBefore: statSync(beforeCopy).size,
    dbSizeAfter: statSync(dbPath).size,
    before: before.summary,
    after: after.summary,
    logicalQuantityDiffRows: comparison.filter((row) => row.diff !== 0).length,
    integrity
  }
  writeFileSync(join(outDir, 'result.json'), JSON.stringify(result, null, 2), 'utf8')
  console.log(JSON.stringify(result, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
