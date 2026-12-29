/** Each photographed label starts at one; extra units belong to that label. */
export interface ScanQuantityLine {
  quantity: number
  scanIds?: string[]
  scanQuantities?: Record<string, number>
}

export function validScanQuantities(ids: string[], quantity: number, value: unknown): value is Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const counts = value as Record<string, number>
  return Object.keys(counts).length === ids.length && ids.every(id =>
    Object.prototype.hasOwnProperty.call(counts, id) && Number.isSafeInteger(counts[id]) && counts[id] >= 1
  ) && ids.reduce((sum, id) => sum + counts[id], 0) === quantity
}

/** Older drafts have only a line total. Preserve it, assigning extras to the first label. */
export function quantitiesByScan(line: ScanQuantityLine): Record<string, number> {
  const ids = line.scanIds ?? []
  if (validScanQuantities(ids, line.quantity, line.scanQuantities)) return { ...line.scanQuantities }
  return Object.fromEntries(ids.map((id, index) => [id, index === 0 ? Math.max(1, line.quantity - ids.length + 1) : 1]))
}

/** Changing a grouped cart total preserves other labels where possible. */
export function resizeScanQuantities(line: ScanQuantityLine, quantity: number): Record<string, number> {
  const counts = quantitiesByScan(line), ids = line.scanIds ?? []
  if (!ids.length) return counts
  let delta = Math.max(ids.length, quantity) - Object.values(counts).reduce((sum, n) => sum + n, 0)
  if (delta >= 0) counts[ids[0]] += delta
  else for (const id of ids) {
    const reduction = Math.min(counts[id] - 1, -delta)
    counts[id] -= reduction
    delta += reduction
  }
  return counts
}
