import { registerSuppliers } from './suppliers'
import { registerBrands } from './brands'
import { registerCategories } from './categories'
import { registerProducts } from './products'
import { registerVariants } from './variants'
import { registerStockIn } from './stockin'
import { registerSales } from './sales'
import { registerCustomers } from './customers'
import { registerDashboard } from './dashboard'
import { registerReports } from './reports'
import { registerImportDb } from './import'
import { registerSettings } from './settings'
import { registerLens } from './lens'
import { registerSystemDb } from './system'
import { registerActivity } from './activity'
import { registerDataAudit } from './dataAudit'
import { registerStockChecks } from './stockChecks'
import { registerScan } from './scan'

export function registerIpc(): void {
  registerSuppliers()
  registerBrands()
  registerCategories()
  registerProducts()
  registerVariants()
  registerStockIn()
  registerSales()
  registerCustomers()
  registerDashboard()
  registerReports()
  registerImportDb()
  registerSettings()
  registerLens()
  registerSystemDb()
  registerActivity()
  registerDataAudit()
  registerStockChecks()
  registerScan()
}

// Export riêng để main/index.ts gọi ở MỌI mode (kể cả client)
export { registerImportLocal } from './import'
export { registerSystemLocal } from './system'
export { registerScanLocal } from './scan'
export { registerCameraLocal } from './camera'
