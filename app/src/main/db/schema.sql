-- ============================================================
--  Lược đồ CSDL — Phần mềm quản lý mắt kính
--  Chạy khi khởi động app (CREATE TABLE IF NOT EXISTS).
-- ============================================================

CREATE TABLE IF NOT EXISTS suppliers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  phone       TEXT,
  address     TEXT,
  note        TEXT,
  is_official INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS brands (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  group_name TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sku         TEXT,
  name        TEXT NOT NULL,
  brand_id    INTEGER REFERENCES brands(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  material    TEXT,
  gender      TEXT,
  lens_type   TEXT,
  cost_price  REAL NOT NULL DEFAULT 0,
  sale_price  REAL NOT NULL DEFAULT 0,
  image       TEXT,
  description TEXT,
  status      TEXT NOT NULL DEFAULT 'active',
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS variants (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  color       TEXT,
  size        TEXT,
  sku         TEXT,
  extra_price REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS inventory (
  variant_id   INTEGER PRIMARY KEY REFERENCES variants(id) ON DELETE CASCADE,
  quantity     INTEGER NOT NULL DEFAULT 0,
  min_quantity INTEGER NOT NULL DEFAULT 0,
  location     TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name     TEXT,
  role          TEXT NOT NULL DEFAULT 'staff',
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS stock_in (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  date        TEXT,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  total       REAL NOT NULL DEFAULT 0,
  note        TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS stock_in_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  stock_in_id INTEGER NOT NULL REFERENCES stock_in(id) ON DELETE CASCADE,
  variant_id  INTEGER NOT NULL REFERENCES variants(id),
  quantity    INTEGER NOT NULL DEFAULT 0,
  cost_price  REAL NOT NULL DEFAULT 0,
  amount      REAL NOT NULL DEFAULT 0,
  sph         TEXT,
  cyl         TEXT,
  add_power   TEXT,
  eye         TEXT
);

CREATE TABLE IF NOT EXISTS customers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  phone      TEXT,
  address    TEXT,
  birthday   TEXT,
  points     INTEGER NOT NULL DEFAULT 0,
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Lần khách ghé không kèm hóa đơn (bảo hành, chỉnh kính, đo mắt...). Lần mua hàng lấy thẳng từ invoices.
CREATE TABLE IF NOT EXISTS customer_visits (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  note        TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_customer_visits_customer ON customer_visits(customer_id, date);

-- Đã gọi nhắc khách đo lại mắt; không tính là một lần ghé.
CREATE TABLE IF NOT EXISTS customer_reminders (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  date        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_customer_reminders_customer ON customer_reminders(customer_id, date);

CREATE TABLE IF NOT EXISTS invoices (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  code           TEXT,
  date           TEXT,
  customer_id    INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id    INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  user_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  total          REAL NOT NULL DEFAULT 0,
  discount       REAL NOT NULL DEFAULT 0,
  final_total    REAL NOT NULL DEFAULT 0,
  paid           REAL NOT NULL DEFAULT 0,
  payment_method TEXT,
  status         TEXT NOT NULL DEFAULT 'completed',
  delivered      INTEGER NOT NULL DEFAULT 1,
  source         TEXT,
  note           TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  date        TEXT,
  measured_by TEXT,
  sph_od TEXT, cyl_od TEXT, axis_od TEXT, add_od TEXT,
  sph_os TEXT, cyl_os TEXT, axis_os TEXT, add_os TEXT,
  pd          TEXT,
  lens_type   TEXT,
  note        TEXT,
  invoice_id  INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id      INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  variant_id      INTEGER REFERENCES variants(id),
  line_type       TEXT,
  stock_source    TEXT CHECK(stock_source IN ('inventory', 'lens')),
  quantity        INTEGER NOT NULL DEFAULT 1,
  unit_price      REAL NOT NULL DEFAULT 0,
  amount          REAL NOT NULL DEFAULT 0,
  sph             TEXT,
  cyl             TEXT,
  add_power       TEXT,
  eye             TEXT,
  prescription_id INTEGER REFERENCES prescriptions(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS supplier_debts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  stock_in_id INTEGER REFERENCES stock_in(id) ON DELETE CASCADE,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  payable     REAL NOT NULL DEFAULT 0,
  paid        REAL NOT NULL DEFAULT 0,
  remaining   REAL NOT NULL DEFAULT 0,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action     TEXT,
  target     TEXT,
  detail     TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);

-- Tồn tròng theo số độ.
--  • Đơn tròng: sph = Cận, cyl = Loạn (add_power='', eye='').
--  • Đa tròng / hai tròng: sph = Cận, add_power = ADD, eye = 'L'|'R' (cyl='').
CREATE TABLE IF NOT EXISTS lens_stock (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sph        TEXT NOT NULL,
  cyl        TEXT NOT NULL DEFAULT '',
  add_power  TEXT NOT NULL DEFAULT '',
  eye        TEXT NOT NULL DEFAULT '',
  quantity   INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lens_stock_key ON lens_stock(product_id, sph, cyl, add_power, eye);
CREATE INDEX IF NOT EXISTS idx_lens_stock_product ON lens_stock(product_id);

CREATE INDEX IF NOT EXISTS idx_products_brand     ON products(brand_id);
CREATE INDEX IF NOT EXISTS idx_products_category  ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_variants_product   ON variants(product_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_inv  ON invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_cust ON prescriptions(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoices_date      ON invoices(date);
-- Danh sách khách, xóa hóa đơn, lịch sử nhập và kiểm hàng tra theo các cột này; thiếu chỉ mục thì chậm dần theo số hóa đơn.
CREATE INDEX IF NOT EXISTS idx_invoices_customer  ON invoices(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_var  ON invoice_items(variant_id);
CREATE INDEX IF NOT EXISTS idx_stock_in_items_doc ON stock_in_items(stock_in_id);
CREATE INDEX IF NOT EXISTS idx_stock_in_items_var ON stock_in_items(variant_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_inv  ON prescriptions(invoice_id);
