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
import { registerImport } from './import'
import { registerSettings } from './settings'
import { registerLens } from './lens'
import { registerSystem } from './system'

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
  registerImport()
  registerSettings()
  registerLens()
  registerSystem()
}
