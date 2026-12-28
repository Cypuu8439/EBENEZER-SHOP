'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS administrators (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin' CHECK(role IN ('owner','admin','cashier')),
  permissions TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS product_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  barcode TEXT UNIQUE,
  category_id INTEGER REFERENCES product_categories(id),
  buying_price REAL NOT NULL DEFAULT 0,
  selling_price REAL NOT NULL DEFAULT 0,
  quantity REAL NOT NULL DEFAULT 0 CHECK(quantity >= 0),
  min_stock REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'pcs',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_number TEXT NOT NULL UNIQUE,
  customer_id INTEGER REFERENCES customers(id),
  customer_name TEXT,
  customer_phone TEXT,
  admin_id INTEGER NOT NULL REFERENCES administrators(id),
  subtotal REAL NOT NULL,
  discount REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  amount_paid REAL NOT NULL DEFAULT 0,
  credit_amount REAL NOT NULL DEFAULT 0,
  balance REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK(status IN ('COMPLETED','REVERSED')),
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL,
  reversed_at TEXT,
  reversal_reason TEXT
);
CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales(id),
  product_id INTEGER REFERENCES products(id),
  name_snapshot TEXT NOT NULL,
  barcode_snapshot TEXT,
  quantity REAL NOT NULL,
  unit_price REAL NOT NULL,
  line_total REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS credit_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_number TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  principal REAL NOT NULL DEFAULT 0,
  interest_amount REAL NOT NULL DEFAULT 0,
  amount_paid REAL NOT NULL DEFAULT 0,
  balance REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','PARTIALLY PAID','PAID','OVERDUE')),
  due_date TEXT,
  opened_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE TABLE IF NOT EXISTS credit_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credit_account_id INTEGER NOT NULL REFERENCES credit_accounts(id),
  sale_id INTEGER REFERENCES sales(id),
  sale_item_id INTEGER REFERENCES sale_items(id),
  name_snapshot TEXT NOT NULL,
  barcode_snapshot TEXT,
  quantity REAL NOT NULL,
  unit_price REAL NOT NULL,
  line_total REAL NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER REFERENCES sales(id),
  credit_account_id INTEGER REFERENCES credit_accounts(id),
  kind TEXT NOT NULL CHECK(kind IN ('sale','repayment')),
  method TEXT NOT NULL CHECK(method IN ('cash','mpesa')),
  amount REAL NOT NULL CHECK(amount > 0),
  mpesa_code TEXT,
  phone TEXT,
  admin_id INTEGER NOT NULL REFERENCES administrators(id),
  status TEXT NOT NULL DEFAULT 'RECORDED',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS credit_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credit_account_id INTEGER NOT NULL REFERENCES credit_accounts(id),
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  amount REAL NOT NULL,
  method TEXT NOT NULL,
  mpesa_code TEXT,
  admin_id INTEGER NOT NULL REFERENCES administrators(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  barcode TEXT,
  quantity_change REAL NOT NULL,
  previous_stock REAL NOT NULL,
  new_stock REAL NOT NULL,
  type TEXT NOT NULL,
  reference_type TEXT,
  reference_id INTEGER,
  admin_id INTEGER REFERENCES administrators(id),
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS milk_suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  rate_per_cup REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS milk_supplier_rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL REFERENCES milk_suppliers(id),
  rate REAL NOT NULL,
  effective_from TEXT NOT NULL,
  admin_id INTEGER REFERENCES administrators(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS milk_weeks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL REFERENCES milk_suppliers(id),
  week_start TEXT NOT NULL,
  rate_snapshot REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','PARTIALLY PAID','PAID')),
  created_at TEXT NOT NULL,
  UNIQUE(supplier_id, week_start)
);
CREATE TABLE IF NOT EXISTS milk_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week_id INTEGER NOT NULL REFERENCES milk_weeks(id),
  supplier_id INTEGER NOT NULL REFERENCES milk_suppliers(id),
  delivery_date TEXT NOT NULL,
  cups REAL NOT NULL DEFAULT 0 CHECK(cups >= 0),
  admin_id INTEGER REFERENCES administrators(id),
  updated_at TEXT NOT NULL,
  UNIQUE(supplier_id, delivery_date)
);
CREATE TABLE IF NOT EXISTS milk_goods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL REFERENCES milk_suppliers(id),
  week_id INTEGER NOT NULL REFERENCES milk_weeks(id),
  date TEXT NOT NULL,
  product_id INTEGER REFERENCES products(id),
  name_snapshot TEXT NOT NULL,
  barcode_snapshot TEXT,
  quantity REAL NOT NULL,
  unit_price REAL NOT NULL,
  total REAL NOT NULL,
  is_custom INTEGER NOT NULL DEFAULT 0,
  admin_id INTEGER NOT NULL REFERENCES administrators(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS milk_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier_id INTEGER NOT NULL REFERENCES milk_suppliers(id),
  week_id INTEGER NOT NULL REFERENCES milk_weeks(id),
  amount REAL NOT NULL CHECK(amount > 0),
  method TEXT NOT NULL CHECK(method IN ('cash','mpesa')),
  mpesa_reference TEXT,
  admin_id INTEGER NOT NULL REFERENCES administrators(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL UNIQUE REFERENCES sales(id),
  receipt_number TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER REFERENCES administrators(id),
  admin_name TEXT,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);
CREATE INDEX IF NOT EXISTS idx_movements_product ON stock_movements(product_id, created_at);
CREATE INDEX IF NOT EXISTS idx_credit_customer ON credit_accounts(customer_id, status);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
CREATE TABLE IF NOT EXISTS mpesa_prompts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  amount REAL NOT NULL CHECK(amount > 0),
  reference TEXT,
  description TEXT,
  request_id TEXT,
  checkout_request_id TEXT,
  transaction_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','COMPLETED','FAILED','CANCELLED','TIMEOUT','ERROR')),
  receipt TEXT,
  result_desc TEXT,
  admin_id INTEGER REFERENCES administrators(id),
  admin_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mpesa_prompts_created ON mpesa_prompts(created_at);

`;

const DEFAULT_SETTINGS = {
  shop_name: 'EBENEZER SHOP',
  shop_phone: '',
  shop_location: '',
  logo_url: '',
  receipt_footer: 'Thank you for shopping with us!',
  currency: 'KSh',
  timezone: 'Africa/Nairobi',
  low_stock_threshold: '5',
  credit_due_days: '30',
  credit_interest_percent: '0',
  allow_multiple_open_credit: '0',
  milk_settlement_day: 'Sunday',
  default_payment_method: 'cash',
};

function openDatabase(dbPath) {
  const dir = path.dirname(path.resolve(dbPath));
  fs.mkdirSync(dir, { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  const ins = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v);
  return db;
}

module.exports = { openDatabase, SCHEMA, DEFAULT_SETTINGS };
