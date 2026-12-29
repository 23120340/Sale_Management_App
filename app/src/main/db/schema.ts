import { sqliteTable, integer, text, real } from 'drizzle-orm/sqlite-core'

// Định nghĩa bảng cho Drizzle ORM (truy vấn có kiểu).
// Cấu trúc khớp với src/main/db/schema.sql (nguồn tạo bảng lúc runtime).

export const suppliers = sqliteTable('suppliers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  phone: text('phone'),
  address: text('address'),
  note: text('note'),
  createdAt: text('created_at')
})

export const brands = sqliteTable('brands', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  supplierId: integer('supplier_id'),
  createdAt: text('created_at')
})

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  groupName: text('group_name')
})

export const products = sqliteTable('products', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sku: text('sku'),
  name: text('name').notNull(),
  brandId: integer('brand_id'),
  categoryId: integer('category_id'),
  supplierId: integer('supplier_id'),
  material: text('material'),
  gender: text('gender'),
  costPrice: real('cost_price').notNull().default(0),
  salePrice: real('sale_price').notNull().default(0),
  image: text('image'),
  description: text('description'),
  status: text('status').notNull().default('active'),
  createdAt: text('created_at')
})

export const variants = sqliteTable('variants', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  productId: integer('product_id').notNull(),
  color: text('color'),
  size: text('size'),
  sku: text('sku'),
  extraPrice: real('extra_price').notNull().default(0)
})

export const inventory = sqliteTable('inventory', {
  variantId: integer('variant_id').primaryKey(),
  quantity: integer('quantity').notNull().default(0),
  minQuantity: integer('min_quantity').notNull().default(0),
  location: text('location')
})

export const customers = sqliteTable('customers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  phone: text('phone'),
  address: text('address'),
  birthday: text('birthday'),
  points: integer('points').notNull().default(0),
  note: text('note'),
  createdAt: text('created_at')
})

export const invoices = sqliteTable('invoices', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code'),
  date: text('date'),
  customerId: integer('customer_id'),
  userId: integer('user_id'),
  total: real('total').notNull().default(0),
  discount: real('discount').notNull().default(0),
  finalTotal: real('final_total').notNull().default(0),
  paid: real('paid').notNull().default(0),
  paymentMethod: text('payment_method'),
  status: text('status').notNull().default('completed'),
  note: text('note'),
  createdAt: text('created_at')
})

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name'),
  role: text('role').notNull().default('staff'),
  status: text('status').notNull().default('active'),
  createdAt: text('created_at')
})

export const prescriptions = sqliteTable('prescriptions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  customerId: integer('customer_id').notNull(),
  date: text('date'),
  measuredBy: text('measured_by'),
  sphOD: text('sph_od'),
  cylOD: text('cyl_od'),
  axisOD: text('axis_od'),
  addOD: text('add_od'),
  sphOS: text('sph_os'),
  cylOS: text('cyl_os'),
  axisOS: text('axis_os'),
  addOS: text('add_os'),
  pd: text('pd'),
  lensType: text('lens_type'),
  note: text('note'),
  invoiceId: integer('invoice_id'),
  createdAt: text('created_at')
})

export const invoiceItems = sqliteTable('invoice_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  invoiceId: integer('invoice_id').notNull(),
  variantId: integer('variant_id'),
  lineType: text('line_type'),
  stockSource: text('stock_source'),
  quantity: integer('quantity').notNull().default(1),
  unitPrice: real('unit_price').notNull().default(0),
  amount: real('amount').notNull().default(0),
  sph: text('sph'),
  cyl: text('cyl'),
  addPower: text('add_power'),
  eye: text('eye'),
  prescriptionId: integer('prescription_id')
})

export type Supplier = typeof suppliers.$inferSelect
export type Brand = typeof brands.$inferSelect
export type Category = typeof categories.$inferSelect
export type Product = typeof products.$inferSelect
export type Customer = typeof customers.$inferSelect
export type Prescription = typeof prescriptions.$inferSelect
export type InvoiceItem = typeof invoiceItems.$inferSelect
