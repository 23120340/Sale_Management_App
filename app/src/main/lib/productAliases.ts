import type Database from 'better-sqlite3'

export const PRODUCT_ALIAS_SCHEMA = `CREATE TABLE IF NOT EXISTS product_aliases (
  sku TEXT NOT NULL, supplier_key INTEGER NOT NULL, product_id INTEGER NOT NULL REFERENCES products(id),
  variant_id INTEGER NOT NULL REFERENCES variants(id), source_json TEXT NOT NULL,
  PRIMARY KEY(sku,supplier_key)
);`

export function productAlias(db: Database.Database, sku: string, supplierId: number | null): { productId: number; variantId: number } | null {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_aliases'").get()) return null
  return db.prepare(`SELECT a.product_id productId,a.variant_id variantId FROM product_aliases a
    JOIN products p ON p.id=a.product_id JOIN variants v ON v.id=a.variant_id AND v.product_id=p.id
    WHERE a.sku=? AND a.supplier_key=? AND p.status<>'inactive'`).get(sku,supplierId ?? 0) as { productId: number; variantId: number } | undefined ?? null
}

/** Audit-approved stock label corrections are scoped to a product, never clinical prescriptions. */
export function productPowerAlias(db: Database.Database, productId: number, sph: string, cyl: string): { sph: string; cyl: string; aliased: boolean } {
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_aliases'").get())return {sph,cyl,aliased:false}
  for(const row of db.prepare('SELECT source_json FROM product_aliases WHERE product_id=?').all(productId) as {source_json:string}[]) {
    const source=JSON.parse(row.source_json) as {power_aliases?:Record<string,{sph:string;cyl:string}>}
    const target=source.power_aliases?.[`${sph}|${cyl}`]
    if(target && typeof target.sph==='string' && typeof target.cyl==='string')return {...target,aliased:true}
  }
  return {sph,cyl,aliased:false}
}
