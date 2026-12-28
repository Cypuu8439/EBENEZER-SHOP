'use strict';
const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const { openDatabase } = require('./db');

// ---------- helpers ----------
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
function nowNairobi() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(new Date()).reduce((a, p) => ((a[p.type] = p.value), a), {});
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day} ${hour}:${parts.minute}:${parts.second}`;
}
const todayNairobi = () => nowNairobi().slice(0, 10);
function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function mondayOf(dateStr) {
  const d = new Date(dateStr + 'T12:00:00Z');
  const dow = d.getUTCDay(); // 0 Sun
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

const ALL_PERMISSIONS = ['dashboard','pos','products','stock','sales_history','debtors','customers',
  'milk_suppliers','milk_records','milk_goods','milk_settlements','receipts','reports','users','settings',
  'discount','price_override','stock_adjust','reverse_sale','apply_interest','mpesa_prompt'];
const ROLE_DEFAULTS = {
  owner: Object.fromEntries(ALL_PERMISSIONS.map((p) => [p, true])),
  admin: Object.fromEntries(ALL_PERMISSIONS.map((p) => [p, !['users'].includes(p)])),
  cashier: Object.fromEntries(ALL_PERMISSIONS.map((p) => [p,
    ['dashboard','pos','mpesa_prompt','products','sales_history','customers','receipts'].includes(p)])),
};
function effectivePermissions(user) {
  let custom = {};
  try { custom = JSON.parse(user.permissions || '{}'); } catch (_) { custom = {}; }
  return { ...(ROLE_DEFAULTS[user.role] || {}), ...custom };
}

function createApp(options = {}) {
  const dbPath = options.dbPath || process.env.DB_PATH || path.join(__dirname, '..', 'data', 'ebenezer-shop.db');
  const secret = options.sessionSecret || process.env.SESSION_SECRET || 'dev-secret-change-me';
  const db = openDatabase(dbPath);

  // First-run owner account
  const userCount = db.prepare('SELECT COUNT(*) c FROM administrators').get().c;
  if (userCount === 0) {
    const username = process.env.ADMIN_USERNAME || 'admin';
    const password = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
    db.prepare(`INSERT INTO administrators(username,name,password_hash,role,permissions,active,must_change_password,created_at)
      VALUES(?,?,?,?,?,1,1,?)`).run(username, process.env.ADMIN_NAME || 'Shop Owner',
      bcrypt.hashSync(password, 10), 'owner', '{}', nowNairobi());
    console.log(`[EBENEZER SHOP] First owner account created: username "${username}". Change the password after first login!`);
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  const getSetting = (k) => (db.prepare('SELECT value FROM settings WHERE key=?').get(k) || {}).value;
  const allSettings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map((r) => [r.key, r.value]));
  const SECRET_SETTING_KEYS = ['mpesa_api_key', 'mpesa_api_secret'];
  function gatewayCredentials() {
    return {
      key: process.env.PAYHOST_API_KEY || '',
      secret: process.env.PAYHOST_API_SECRET || '',
    };
  }
  function publicSettings() {
    const out = allSettings();
    for (const k of SECRET_SETTING_KEYS) delete out[k];
    const creds = gatewayCredentials();
    out.mpesa_prompt_configured = !!(creds.key && creds.secret);
    out.mpesa_api_key_last4 = creds.key ? String(creds.key).slice(-4) : '';
    out.mpesa_payment_account_id = process.env.PAYHOST_PAYMENT_ACCOUNT_ID || '';
    return out;
  }
  function audit(user, action, details) {
    db.prepare('INSERT INTO audit_logs(admin_id,admin_name,action,details,created_at) VALUES(?,?,?,?,?)')
      .run(user ? user.id : null, user ? user.name : null, action, details || '', nowNairobi());
  }
  const err = (res, status, msg) => res.status(status).json({ error: msg });

  // ---------- auth ----------
  function signToken(user) {
    const payload = Buffer.from(JSON.stringify({ id: user.id, exp: Date.now() + 12 * 3600 * 1000 })).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  }
  function verifyToken(token) {
    if (!token || !token.includes('.')) return null;
    const [payload, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
      if (data.exp < Date.now()) return null;
      return data;
    } catch (_) { return null; }
  }
  function parseCookies(req) {
    const out = {};
    (req.headers.cookie || '').split(';').forEach((c) => {
      const i = c.indexOf('=');
      if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
    });
    return out;
  }
  function currentUser(req) {
    const data = verifyToken(parseCookies(req).ebenezer_session);
    if (!data) return null;
    const user = db.prepare('SELECT * FROM administrators WHERE id=? AND active=1').get(data.id);
    return user || null;
  }
  function requireAuth(req, res, next) {
    const user = currentUser(req);
    if (!user) return err(res, 401, 'Please log in first.');
    req.user = user;
    req.perms = effectivePermissions(user);
    next();
  }
  const requirePerm = (perm) => (req, res, next) => {
    if (req.user.role === 'owner' || req.perms[perm]) return next();
    return err(res, 403, 'You do not have permission for this action. Ask the owner.');
  };
  const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role,
    active: !!u.active, must_change_password: !!u.must_change_password,
    permissions: effectivePermissions(u), created_at: u.created_at });

  app.post('/api/login', (req, res) => {
    const { username, password } = req.body || {};
    const user = db.prepare('SELECT * FROM administrators WHERE username=?').get(String(username || '').trim());
    if (!user || !user.active || !bcrypt.compareSync(String(password || ''), user.password_hash)) {
      return err(res, 401, 'Wrong username or password, or the account is deactivated.');
    }
    res.setHeader('Set-Cookie', `ebenezer_session=${signToken(user)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${12 * 3600}`);
    audit(user, 'LOGIN', `${user.username} logged in`);
    res.json({ user: publicUser(user), settings: publicSettings() });
  });
  app.post('/api/logout', requireAuth, (req, res) => {
    audit(req.user, 'LOGOUT', `${req.user.username} logged out`);
    res.setHeader('Set-Cookie', 'ebenezer_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
    res.json({ ok: true });
  });
  app.get('/api/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user), settings: publicSettings() }));
  app.post('/api/change-password', requireAuth, (req, res) => {
    const { current_password, new_password } = req.body || {};
    if (!bcrypt.compareSync(String(current_password || ''), req.user.password_hash)) return err(res, 400, 'Current password is wrong.');
    if (!new_password || String(new_password).length < 8) return err(res, 400, 'New password must be at least 8 characters.');
    db.prepare('UPDATE administrators SET password_hash=?, must_change_password=0 WHERE id=?')
      .run(bcrypt.hashSync(String(new_password), 10), req.user.id);
    audit(req.user, 'PASSWORD_CHANGE', 'Changed own password');
    res.json({ ok: true });
  });

  // ---------- shared domain helpers ----------
  function moveStock(product, change, type, refType, refId, user, note) {
    const prev = product.quantity;
    const nextQty = round2(prev + change);
    if (nextQty < 0) throw new Error(`Not enough stock for ${product.name}. Available: ${prev} ${product.unit}.`);
    db.prepare('UPDATE products SET quantity=?, updated_at=? WHERE id=?').run(nextQty, nowNairobi(), product.id);
    db.prepare(`INSERT INTO stock_movements(product_id,product_name,barcode,quantity_change,previous_stock,new_stock,type,reference_type,reference_id,admin_id,note,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(product.id, product.name, product.barcode, round2(change), prev, nextQty,
      type, refType || null, refId || null, user.id, note || '', nowNairobi());
    product.quantity = nextQty;
    return nextQty;
  }
  function refreshCreditStatus(acct) {
    let status;
    if (acct.balance <= 0.009) status = 'PAID';
    else if (acct.due_date && acct.due_date < todayNairobi()) status = 'OVERDUE';
    else if (acct.amount_paid > 0) status = 'PARTIALLY PAID';
    else status = 'OPEN';
    db.prepare('UPDATE credit_accounts SET status=?, closed_at=? WHERE id=?')
      .run(status, status === 'PAID' ? (acct.closed_at || nowNairobi()) : null, acct.id);
    return status;
  }
  function refreshAllCreditStatuses() {
    db.prepare("SELECT * FROM credit_accounts WHERE status != 'PAID'").all().forEach(refreshCreditStatus);
  }
  function creditView(a) {
    return { ...a, total_borrowed: round2(a.principal + a.interest_amount),
      items: db.prepare('SELECT * FROM credit_items WHERE credit_account_id=? ORDER BY id').all(a.id),
      repayments: db.prepare('SELECT * FROM credit_payments WHERE credit_account_id=? ORDER BY id').all(a.id) };
  }
  function getOrCreateMilkWeek(supplier, dateStr) {
    const weekStart = mondayOf(dateStr);
    let week = db.prepare('SELECT * FROM milk_weeks WHERE supplier_id=? AND week_start=?').get(supplier.id, weekStart);
    if (!week) {
      const info = db.prepare('INSERT INTO milk_weeks(supplier_id,week_start,rate_snapshot,status,created_at) VALUES(?,?,?,?,?)')
        .run(supplier.id, weekStart, supplier.rate_per_cup, 'OPEN', nowNairobi());
      week = db.prepare('SELECT * FROM milk_weeks WHERE id=?').get(info.lastInsertRowid);
    }
    return week;
  }
  function milkWeekView(week) {
    const supplier = db.prepare('SELECT * FROM milk_suppliers WHERE id=?').get(week.supplier_id);
    const days = [];
    let totalCups = 0;
    for (let i = 0; i < 7; i++) {
      const date = addDays(week.week_start, i);
      const d = db.prepare('SELECT * FROM milk_deliveries WHERE supplier_id=? AND delivery_date=?').get(week.supplier_id, date);
      const cups = d ? d.cups : 0;
      totalCups = round2(totalCups + cups);
      days.push({ date, cups, earnings: round2(cups * week.rate_snapshot) });
    }
    const earnings = round2(totalCups * week.rate_snapshot);
    const goods = db.prepare('SELECT * FROM milk_goods WHERE week_id=? ORDER BY id').all(week.id);
    const goodsTotal = round2(goods.reduce((s, g) => s + g.total, 0));
    const payments = db.prepare('SELECT * FROM milk_payments WHERE week_id=? ORDER BY id').all(week.id);
    const paidTotal = round2(payments.reduce((s, p) => s + p.amount, 0));
    const balance = round2(earnings - goodsTotal - paidTotal);
    let status = 'OPEN';
    if (balance <= 0.009 && earnings > 0) status = 'PAID';
    else if (paidTotal > 0 || goodsTotal > 0) status = balance <= 0.009 ? 'PAID' : 'PARTIALLY PAID';
    if (status !== week.status) db.prepare('UPDATE milk_weeks SET status=? WHERE id=?').run(status, week.id);
    return { ...week, status, supplier_name: supplier ? supplier.name : '', supplier_phone: supplier ? supplier.phone : '',
      week_end: addDays(week.week_start, 6), days, total_cups: totalCups, earnings,
      goods, goods_total: goodsTotal, payments, paid_total: paidTotal, balance };
  }
  function saleView(sale) {
    return { ...sale,
      admin_name: (db.prepare('SELECT name FROM administrators WHERE id=?').get(sale.admin_id) || {}).name || '',
      items: db.prepare('SELECT * FROM sale_items WHERE sale_id=? ORDER BY id').all(sale.id),
      payments: db.prepare('SELECT * FROM payments WHERE sale_id=? ORDER BY id').all(sale.id),
      credit_account: db.prepare(`SELECT ca.* FROM credit_accounts ca JOIN credit_items ci ON ci.credit_account_id=ca.id
        WHERE ci.sale_id=? LIMIT 1`).get(sale.id) || null };
  }

  // ---------- dashboard ----------
  app.get('/api/dashboard', requireAuth, requirePerm('dashboard'), (req, res) => {
    refreshAllCreditStatuses();
    const today = todayNairobi();
    const weekStart = mondayOf(today);
    const monthStart = today.slice(0, 8) + '01';
    const sum = (sql, ...p) => round2((db.prepare(sql).get(...p) || {}).v || 0);
    const salesBetween = (from) => sum("SELECT COALESCE(SUM(total),0) v FROM sales WHERE status='COMPLETED' AND date(created_at)>=?", from);
    const payBetween = (method, from) => sum("SELECT COALESCE(SUM(amount),0) v FROM payments WHERE method=? AND date(created_at)>=?", method, from);
    const milkWeeks = db.prepare('SELECT * FROM milk_weeks').all().map(milkWeekView);
    const lowStock = db.prepare('SELECT * FROM products WHERE active=1 AND quantity<=min_stock ORDER BY quantity LIMIT 20').all();
    const daily = [];
    for (let i = 13; i >= 0; i--) {
      const d = addDays(today, -i);
      daily.push({ label: d.slice(5), value: sum("SELECT COALESCE(SUM(total),0) v FROM sales WHERE status='COMPLETED' AND date(created_at)=?", d) });
    }
    const weekly = [];
    for (let i = 7; i >= 0; i--) {
      const from = addDays(weekStart, -7 * i); const to = addDays(from, 6);
      weekly.push({ label: from.slice(5), value: sum("SELECT COALESCE(SUM(total),0) v FROM sales WHERE status='COMPLETED' AND date(created_at) BETWEEN ? AND ?", from, to) });
    }
    const monthly = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(today + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - i);
      const ym = d.toISOString().slice(0, 7);
      monthly.push({ label: ym, value: sum("SELECT COALESCE(SUM(total),0) v FROM sales WHERE status='COMPLETED' AND substr(created_at,1,7)=?", ym) });
    }
    res.json({
      sales_today: salesBetween(today), sales_week: salesBetween(weekStart), sales_month: salesBetween(monthStart),
      cash_today: payBetween('cash', today), mpesa_today: payBetween('mpesa', today),
      cash_month: payBetween('cash', monthStart), mpesa_month: payBetween('mpesa', monthStart),
      credit_sales_month: sum("SELECT COALESCE(SUM(credit_amount),0) v FROM sales WHERE status='COMPLETED' AND date(created_at)>=?", monthStart),
      outstanding_debts: sum("SELECT COALESCE(SUM(balance),0) v FROM credit_accounts WHERE status!='PAID'"),
      repayments_month: sum("SELECT COALESCE(SUM(amount),0) v FROM credit_payments WHERE date(created_at)>=?", monthStart),
      products_in_stock: db.prepare('SELECT COUNT(*) c FROM products WHERE active=1 AND quantity>0').get().c,
      stock_value: sum('SELECT COALESCE(SUM(quantity*buying_price),0) v FROM products WHERE active=1'),
      stock_value_selling: sum('SELECT COALESCE(SUM(quantity*selling_price),0) v FROM products WHERE active=1'),
      low_stock_count: lowStock.length, low_stock: lowStock,
      milk_earnings: round2(milkWeeks.reduce((s, w) => s + w.earnings, 0)),
      milk_goods_total: round2(milkWeeks.reduce((s, w) => s + w.goods_total, 0)),
      milk_paid_total: round2(milkWeeks.reduce((s, w) => s + w.paid_total, 0)),
      milk_outstanding: round2(milkWeeks.reduce((s, w) => s + Math.max(0, w.balance), 0)),
      recent_sales: db.prepare('SELECT * FROM sales ORDER BY id DESC LIMIT 10').all().map(saleView),
      recent_repayments: db.prepare(`SELECT cp.*, c.name customer_name, ca.account_number FROM credit_payments cp
        JOIN credit_accounts ca ON ca.id=cp.credit_account_id JOIN customers c ON c.id=ca.customer_id ORDER BY cp.id DESC LIMIT 10`).all(),
      top_products: db.prepare(`SELECT si.name_snapshot name, SUM(si.quantity) qty, SUM(si.line_total) total
        FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE s.status='COMPLETED'
        GROUP BY si.name_snapshot ORDER BY qty DESC LIMIT 8`).all(),
      debtors: db.prepare(`SELECT ca.*, c.name customer_name, c.phone customer_phone FROM credit_accounts ca
        JOIN customers c ON c.id=ca.customer_id WHERE ca.status!='PAID' ORDER BY ca.balance DESC LIMIT 10`).all(),
      milk_balances: milkWeeks.filter((w) => w.balance > 0.009).slice(0, 10),
      recent_milk: db.prepare(`SELECT md.*, ms.name supplier_name FROM milk_deliveries md
        JOIN milk_suppliers ms ON ms.id=md.supplier_id ORDER BY md.updated_at DESC LIMIT 10`).all(),
      recent_activity: db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 12').all(),
      charts: { daily, weekly, monthly },
    });
  });

  // ---------- categories & products ----------
  app.get('/api/categories', requireAuth, (req, res) =>
    res.json(db.prepare('SELECT * FROM product_categories ORDER BY name').all()));
  app.post('/api/categories', requireAuth, requirePerm('products'), (req, res) => {
    const name = String((req.body || {}).name || '').trim();
    if (!name) return err(res, 400, 'Category name is required.');
    try {
      const info = db.prepare('INSERT INTO product_categories(name,created_at) VALUES(?,?)').run(name, nowNairobi());
      audit(req.user, 'CATEGORY_CREATE', name);
      res.json(db.prepare('SELECT * FROM product_categories WHERE id=?').get(info.lastInsertRowid));
    } catch (_) { return err(res, 400, 'That category already exists.'); }
  });
  app.put('/api/categories/:id', requireAuth, requirePerm('products'), (req, res) => {
    const name = String((req.body || {}).name || '').trim();
    if (!name) return err(res, 400, 'Category name is required.');
    try { db.prepare('UPDATE product_categories SET name=? WHERE id=?').run(name, req.params.id); }
    catch (_) { return err(res, 400, 'That category already exists.'); }
    audit(req.user, 'CATEGORY_EDIT', name);
    res.json({ ok: true });
  });
  app.delete('/api/categories/:id', requireAuth, requirePerm('products'), (req, res) => {
    db.prepare('UPDATE products SET category_id=NULL WHERE category_id=?').run(req.params.id);
    db.prepare('DELETE FROM product_categories WHERE id=?').run(req.params.id);
    audit(req.user, 'CATEGORY_DELETE', `Category ${req.params.id}`);
    res.json({ ok: true });
  });

  app.get('/api/products', requireAuth, (req, res) => {
    const q = `%${String(req.query.search || '').trim()}%`;
    const rows = db.prepare(`SELECT p.*, c.name category_name FROM products p
      LEFT JOIN product_categories c ON c.id=p.category_id
      WHERE (p.name LIKE ? OR IFNULL(p.barcode,'') LIKE ?)
      ${req.query.include_inactive ? '' : 'AND p.active=1'} ORDER BY p.name`).all(q, q);
    res.json(rows);
  });
  app.get('/api/products/barcode/:code', requireAuth, (req, res) => {
    const p = db.prepare(`SELECT p.*, c.name category_name FROM products p LEFT JOIN product_categories c ON c.id=p.category_id
      WHERE p.barcode=? AND p.active=1`).get(String(req.params.code).trim());
    if (!p) return err(res, 404, 'No active product has that barcode. Register it in Products & Prices first.');
    res.json(p);
  });
  app.post('/api/products', requireAuth, requirePerm('products'), (req, res) => {
    const b = req.body || {};
    if (!String(b.name || '').trim()) return err(res, 400, 'Product name is required.');
    const barcode = String(b.barcode || '').trim() || null;
    if (barcode && db.prepare('SELECT id FROM products WHERE barcode=?').get(barcode))
      return err(res, 400, 'Another product already uses that barcode.');
    const qty = round2(b.quantity || 0);
    if (qty < 0 || round2(b.selling_price) < 0 || round2(b.buying_price) < 0) return err(res, 400, 'Prices and quantity cannot be negative.');
    const tx = db.transaction(() => {
      const info = db.prepare(`INSERT INTO products(name,barcode,category_id,buying_price,selling_price,quantity,min_stock,unit,active,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,1,?,?)`).run(String(b.name).trim(), barcode, b.category_id || null,
        round2(b.buying_price), round2(b.selling_price), 0, round2(b.min_stock || getSetting('low_stock_threshold') || 0),
        String(b.unit || 'pcs'), nowNairobi(), nowNairobi());
      const product = db.prepare('SELECT * FROM products WHERE id=?').get(info.lastInsertRowid);
      if (qty > 0) moveStock(product, qty, 'OPENING_STOCK', 'product', product.id, req.user, 'Opening stock');
      audit(req.user, 'PRODUCT_CREATE', `${product.name} barcode=${barcode || '-'} sell=${product.selling_price}`);
      return db.prepare('SELECT * FROM products WHERE id=?').get(product.id);
    });
    try { res.json(tx()); } catch (e) { return err(res, 400, e.message); }
  });
  app.put('/api/products/:id', requireAuth, requirePerm('products'), (req, res) => {
    const b = req.body || {};
    const old = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
    if (!old) return err(res, 404, 'Product not found.');
    const barcode = String(b.barcode ?? old.barcode ?? '').trim() || null;
    if (barcode && db.prepare('SELECT id FROM products WHERE barcode=? AND id!=?').get(barcode, old.id))
      return err(res, 400, 'Another product already uses that barcode.');
    db.prepare(`UPDATE products SET name=?,barcode=?,category_id=?,buying_price=?,selling_price=?,min_stock=?,unit=?,active=?,updated_at=? WHERE id=?`)
      .run(String(b.name ?? old.name).trim(), barcode, b.category_id ?? old.category_id,
        round2(b.buying_price ?? old.buying_price), round2(b.selling_price ?? old.selling_price),
        round2(b.min_stock ?? old.min_stock), String(b.unit ?? old.unit),
        b.active === undefined ? old.active : (b.active ? 1 : 0), nowNairobi(), old.id);
    audit(req.user, 'PRODUCT_EDIT', `${old.name} sell ${old.selling_price} -> ${round2(b.selling_price ?? old.selling_price)}`);
    res.json(db.prepare('SELECT * FROM products WHERE id=?').get(old.id));
  });

  // ---------- stock ----------
  app.get('/api/stock/movements', requireAuth, requirePerm('stock'), (req, res) => {
    const { from, to, product_id, type } = req.query;
    let sql = `SELECT sm.*, a.name admin_name FROM stock_movements sm LEFT JOIN administrators a ON a.id=sm.admin_id WHERE 1=1`;
    const p = [];
    if (from) { sql += ' AND date(sm.created_at)>=?'; p.push(from); }
    if (to) { sql += ' AND date(sm.created_at)<=?'; p.push(to); }
    if (product_id) { sql += ' AND sm.product_id=?'; p.push(product_id); }
    if (type) { sql += ' AND sm.type=?'; p.push(type); }
    res.json(db.prepare(sql + ' ORDER BY sm.id DESC LIMIT 500').all(...p));
  });
  app.post('/api/stock/adjust', requireAuth, requirePerm('stock_adjust'), (req, res) => {
    const b = req.body || {};
    const product = db.prepare('SELECT * FROM products WHERE id=?').get(b.product_id);
    if (!product) return err(res, 404, 'Product not found.');
    const qty = round2(b.quantity);
    if (!qty) return err(res, 400, 'Enter a quantity greater than zero.');
    const type = ['RECEIVED','DAMAGED','EXPIRED','ADJUSTMENT'].includes(b.type) ? b.type : 'ADJUSTMENT';
    let change;
    if (type === 'RECEIVED') change = Math.abs(qty);
    else if (type === 'DAMAGED' || type === 'EXPIRED') change = -Math.abs(qty);
    else change = qty; // signed adjustment
    try {
      const tx = db.transaction(() => {
        const p = db.prepare('SELECT * FROM products WHERE id=?').get(product.id);
        moveStock(p, change, type, 'manual', null, req.user, String(b.note || ''));
        audit(req.user, 'STOCK_' + type, `${p.name} ${change > 0 ? '+' : ''}${change} -> ${p.quantity}`);
        return p;
      });
      res.json(tx());
    } catch (e) { return err(res, 400, e.message); }
  });

  // ---------- customers ----------
  function customerView(c) {
    const agg = db.prepare(`SELECT
      (SELECT COALESCE(SUM(total),0) FROM sales WHERE customer_id=? AND status='COMPLETED') total_purchases,
      (SELECT COALESCE(SUM(principal+interest_amount),0) FROM credit_accounts WHERE customer_id=?) total_credit,
      (SELECT COALESCE(SUM(amount_paid),0) FROM credit_accounts WHERE customer_id=?) total_repayments,
      (SELECT COALESCE(SUM(balance),0) FROM credit_accounts WHERE customer_id=? AND status!='PAID') outstanding`).get(c.id, c.id, c.id, c.id);
    return { ...c, ...Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, round2(v)])) };
  }
  app.get('/api/customers', requireAuth, (req, res) => {
    const q = `%${String(req.query.search || '').trim()}%`;
    res.json(db.prepare('SELECT * FROM customers WHERE name LIKE ? OR IFNULL(phone,\'\') LIKE ? ORDER BY name').all(q, q).map(customerView));
  });
  app.post('/api/customers', requireAuth, requirePerm('customers'), (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim(); const phone = String(b.phone || '').trim() || null;
    if (!name) return err(res, 400, 'Customer name is required.');
    if (phone) {
      const existing = db.prepare('SELECT * FROM customers WHERE phone=?').get(phone);
      if (existing) return res.json({ ...customerView(existing), reused: true });
    }
    const info = db.prepare('INSERT INTO customers(name,phone,created_at) VALUES(?,?,?)').run(name, phone, nowNairobi());
    audit(req.user, 'CUSTOMER_CREATE', `${name} ${phone || ''}`);
    res.json(customerView(db.prepare('SELECT * FROM customers WHERE id=?').get(info.lastInsertRowid)));
  });
  app.put('/api/customers/:id', requireAuth, requirePerm('customers'), (req, res) => {
    const b = req.body || {};
    try {
      db.prepare('UPDATE customers SET name=?, phone=? WHERE id=?')
        .run(String(b.name || '').trim(), String(b.phone || '').trim() || null, req.params.id);
    } catch (_) { return err(res, 400, 'Another customer already uses that phone number.'); }
    audit(req.user, 'CUSTOMER_EDIT', `Customer ${req.params.id}`);
    res.json(customerView(db.prepare('SELECT * FROM customers WHERE id=?').get(req.params.id)));
  });
  app.get('/api/customers/:id', requireAuth, (req, res) => {
    const c = db.prepare('SELECT * FROM customers WHERE id=?').get(req.params.id);
    if (!c) return err(res, 404, 'Customer not found.');
    refreshAllCreditStatuses();
    res.json({ ...customerView(c),
      credit_accounts: db.prepare('SELECT * FROM credit_accounts WHERE customer_id=? ORDER BY id DESC').all(c.id).map(creditView),
      sales: db.prepare('SELECT * FROM sales WHERE customer_id=? ORDER BY id DESC LIMIT 50').all(c.id).map(saleView),
      payments: db.prepare(`SELECT p.* FROM payments p LEFT JOIN sales s ON s.id=p.sale_id
        LEFT JOIN credit_accounts ca ON ca.id=p.credit_account_id
        WHERE s.customer_id=? OR ca.customer_id=? ORDER BY p.id DESC LIMIT 50`).all(c.id, c.id) });
  });
  function resolveCustomer(name, phone, customerId) {
    if (customerId) {
      const c = db.prepare('SELECT * FROM customers WHERE id=?').get(customerId);
      if (c) return c;
    }
    const cleanPhone = String(phone || '').trim() || null;
    if (cleanPhone) {
      const existing = db.prepare('SELECT * FROM customers WHERE phone=?').get(cleanPhone);
      if (existing) return existing;
    }
    const cleanName = String(name || '').trim();
    if (!cleanName && !cleanPhone) return null;
    const info = db.prepare('INSERT INTO customers(name,phone,created_at) VALUES(?,?,?)')
      .run(cleanName || 'Walk-in customer', cleanPhone, nowNairobi());
    return db.prepare('SELECT * FROM customers WHERE id=?').get(info.lastInsertRowid);
  }

  // ---------- POS / sales ----------
  app.post('/api/sales', requireAuth, requirePerm('pos'), (req, res) => {
    const b = req.body || {};
    const idem = String(b.idempotency_key || '').trim() || null;
    if (idem) {
      const existing = db.prepare('SELECT * FROM sales WHERE idempotency_key=?').get(idem);
      if (existing) return res.json({ sale: saleView(existing), duplicate_prevented: true });
    }
    const itemsIn = Array.isArray(b.items) ? b.items : [];
    if (!itemsIn.length) return err(res, 400, 'Add at least one product to the sale.');
    // Merge duplicate product lines (repeated scans)
    const merged = new Map();
    for (const it of itemsIn) {
      const key = String(it.product_id);
      if (merged.has(key)) merged.get(key).quantity = round2(merged.get(key).quantity + Number(it.quantity || 0));
      else merged.set(key, { product_id: it.product_id, quantity: Number(it.quantity || 0), unit_price: it.unit_price });
    }
    const discount = round2(b.discount || 0);
    if (discount > 0 && req.user.role !== 'owner' && !req.perms.discount)
      return err(res, 403, 'You do not have permission to give discounts.');
    const paymentsIn = (Array.isArray(b.payments) ? b.payments : [])
      .filter((p) => round2(p.amount) > 0)
      .map((p) => ({ method: p.method === 'mpesa' ? 'mpesa' : 'cash', amount: round2(p.amount),
        mpesa_code: String(p.mpesa_code || '').trim() || null, phone: String(p.phone || '').trim() || null }));
    try {
      const tx = db.transaction(() => {
        const lines = [];
        let subtotal = 0;
        for (const it of merged.values()) {
          const product = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(it.product_id);
          if (!product) throw new Error('One of the products was not found or is deactivated.');
          const qty = round2(it.quantity);
          if (qty <= 0) throw new Error(`Quantity for ${product.name} must be greater than zero.`);
          let unitPrice = product.selling_price;
          if (it.unit_price !== undefined && it.unit_price !== null && round2(it.unit_price) !== round2(unitPrice)) {
            if (req.user.role !== 'owner' && !req.perms.price_override)
              throw new Error('You do not have permission to change prices in a sale.');
            unitPrice = round2(it.unit_price);
          }
          if (product.quantity < qty)
            throw new Error(`Not enough stock for ${product.name}. Available: ${product.quantity} ${product.unit}.`);
          const lineTotal = round2(qty * unitPrice);
          subtotal = round2(subtotal + lineTotal);
          lines.push({ product, qty, unitPrice, lineTotal });
        }
        if (discount < 0 || discount > subtotal) throw new Error('Discount cannot be negative or bigger than the subtotal.');
        const total = round2(subtotal - discount);
        const amountPaid = round2(paymentsIn.reduce((s, p) => s + p.amount, 0));
        if (amountPaid > total + 0.009) throw new Error(`Amount paid (${amountPaid}) is more than the total (${total}). Reduce it or record change outside the system.`);
        const creditAmount = round2(total - amountPaid);
        let customer = null;
        if (b.customer_id || String(b.customer_name || '').trim() || String(b.customer_phone || '').trim())
          customer = resolveCustomer(b.customer_name, b.customer_phone, b.customer_id);
        if (creditAmount > 0.009 && !customer)
          throw new Error('A credit sale needs a customer name (and phone if available) so the debt can be tracked.');

        const seq = (db.prepare('SELECT COUNT(*) c FROM sales').get().c) + 1;
        const receiptNumber = `EB-${todayNairobi().replace(/-/g, '')}-${String(seq).padStart(4, '0')}`;
        const info = db.prepare(`INSERT INTO sales(receipt_number,customer_id,customer_name,customer_phone,admin_id,subtotal,discount,total,amount_paid,credit_amount,balance,status,idempotency_key,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,'COMPLETED',?,?)`).run(receiptNumber, customer ? customer.id : null,
          customer ? customer.name : (String(b.customer_name || '').trim() || 'Walk-in customer'),
          customer ? customer.phone : (String(b.customer_phone || '').trim() || null),
          req.user.id, subtotal, discount, total, amountPaid, creditAmount, creditAmount, idem, nowNairobi());
        const saleId = info.lastInsertRowid;
        db.prepare('INSERT INTO receipts(sale_id,receipt_number,created_at) VALUES(?,?,?)').run(saleId, receiptNumber, nowNairobi());

        const saleItemIds = [];
        for (const line of lines) {
          const si = db.prepare(`INSERT INTO sale_items(sale_id,product_id,name_snapshot,barcode_snapshot,quantity,unit_price,line_total)
            VALUES(?,?,?,?,?,?,?)`).run(saleId, line.product.id, line.product.name, line.product.barcode, line.qty, line.unitPrice, line.lineTotal);
          saleItemIds.push({ id: si.lastInsertRowid, ...line });
          const fresh = db.prepare('SELECT * FROM products WHERE id=?').get(line.product.id);
          moveStock(fresh, -line.qty, 'SALE', 'sale', saleId, req.user, `Receipt ${receiptNumber}`);
        }
        for (const p of paymentsIn) {
          db.prepare(`INSERT INTO payments(sale_id,kind,method,amount,mpesa_code,phone,admin_id,status,created_at)
            VALUES(?,'sale',?,?,?,?,?,'RECORDED',?)`).run(saleId, p.method, p.amount, p.mpesa_code, p.phone, req.user.id, nowNairobi());
        }

        let creditAccount = null;
        if (creditAmount > 0.009) {
          const allowMultiple = getSetting('allow_multiple_open_credit') === '1';
          if (!allowMultiple) {
            creditAccount = db.prepare("SELECT * FROM credit_accounts WHERE customer_id=? AND status!='PAID' ORDER BY id LIMIT 1").get(customer.id);
          }
          if (!creditAccount) {
            const cSeq = (db.prepare('SELECT COUNT(*) c FROM credit_accounts').get().c) + 1;
            const accountNumber = `CR-${String(cSeq).padStart(5, '0')}`;
            const due = addDays(todayNairobi(), parseInt(getSetting('credit_due_days') || '30', 10) || 30);
            const ci = db.prepare(`INSERT INTO credit_accounts(account_number,customer_id,principal,interest_amount,amount_paid,balance,status,due_date,opened_at)
              VALUES(?,?,0,0,0,0,'OPEN',?,?)`).run(accountNumber, customer.id, due, nowNairobi());
            creditAccount = db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(ci.lastInsertRowid);
            audit(req.user, 'CREDIT_ACCOUNT_CREATE', `${accountNumber} for ${customer.name}`);
          }
          // Items borrowed: full item list; principal grows only by the unpaid (credit) amount.
          for (const line of saleItemIds) {
            db.prepare(`INSERT INTO credit_items(credit_account_id,sale_id,sale_item_id,name_snapshot,barcode_snapshot,quantity,unit_price,line_total,created_at)
              VALUES(?,?,?,?,?,?,?,?,?)`).run(creditAccount.id, saleId, line.id, line.product.name, line.product.barcode,
              line.qty, line.unitPrice, line.lineTotal, nowNairobi());
          }
          const principal = round2(creditAccount.principal + creditAmount);
          const balance = round2(principal + creditAccount.interest_amount - creditAccount.amount_paid);
          db.prepare('UPDATE credit_accounts SET principal=?, balance=? WHERE id=?').run(principal, balance, creditAccount.id);
          creditAccount = db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(creditAccount.id);
          refreshCreditStatus(creditAccount);
        }
        audit(req.user, 'SALE', `${receiptNumber} total=${total} paid=${amountPaid} credit=${creditAmount}`);
        return db.prepare('SELECT * FROM sales WHERE id=?').get(saleId);
      });
      const sale = tx();
      res.json({ sale: saleView(sale) });
    } catch (e) { return err(res, 400, e.message); }
  });

  app.get('/api/sales', requireAuth, requirePerm('sales_history'), (req, res) => {
    const { from, to, search, admin_id, method, status } = req.query;
    let sql = 'SELECT DISTINCT s.* FROM sales s LEFT JOIN payments p ON p.sale_id=s.id WHERE 1=1';
    const p = [];
    if (from) { sql += ' AND date(s.created_at)>=?'; p.push(from); }
    if (to) { sql += ' AND date(s.created_at)<=?'; p.push(to); }
    if (search) { sql += ' AND (s.receipt_number LIKE ? OR IFNULL(s.customer_name,\'\') LIKE ? OR IFNULL(s.customer_phone,\'\') LIKE ?)'; p.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    if (admin_id) { sql += ' AND s.admin_id=?'; p.push(admin_id); }
    if (method === 'credit') sql += ' AND s.credit_amount>0';
    else if (method) { sql += ' AND p.method=?'; p.push(method); }
    if (status) { sql += ' AND s.status=?'; p.push(status); }
    res.json(db.prepare(sql + ' ORDER BY s.id DESC LIMIT 300').all(...p).map(saleView));
  });
  app.get('/api/sales/:id', requireAuth, (req, res) => {
    const sale = db.prepare('SELECT * FROM sales WHERE id=?').get(req.params.id);
    if (!sale) return err(res, 404, 'Sale not found.');
    res.json(saleView(sale));
  });
  app.post('/api/sales/:id/reverse', requireAuth, requirePerm('reverse_sale'), (req, res) => {
    const sale = db.prepare('SELECT * FROM sales WHERE id=?').get(req.params.id);
    if (!sale) return err(res, 404, 'Sale not found.');
    if (sale.status === 'REVERSED') return err(res, 400, 'This sale is already reversed.');
    const reason = String((req.body || {}).reason || '').trim();
    if (!reason) return err(res, 400, 'Give a reason for the reversal (it is kept in history).');
    try {
      const tx = db.transaction(() => {
        // If credit from this sale was already partly repaid, block reversal to protect the ledger.
        const creditItems = db.prepare('SELECT DISTINCT credit_account_id FROM credit_items WHERE sale_id=?').all(sale.id);
        for (const ci of creditItems) {
          const acct = db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(ci.credit_account_id);
          if (acct && sale.credit_amount > 0 && acct.balance < sale.credit_amount - 0.009 && acct.amount_paid > 0)
            throw new Error('Part of this credit was already repaid. Record a repayment adjustment instead of reversing, or contact the owner.');
        }
        for (const item of db.prepare('SELECT * FROM sale_items WHERE sale_id=?').all(sale.id)) {
          if (!item.product_id) continue;
          const product = db.prepare('SELECT * FROM products WHERE id=?').get(item.product_id);
          if (product) moveStock(product, item.quantity, 'SALE_REVERSAL', 'sale', sale.id, req.user, reason);
        }
        for (const ci of creditItems) {
          const acct = db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(ci.credit_account_id);
          if (acct && sale.credit_amount > 0) {
            const principal = Math.max(0, round2(acct.principal - sale.credit_amount));
            const balance = Math.max(0, round2(principal + acct.interest_amount - acct.amount_paid));
            db.prepare('UPDATE credit_accounts SET principal=?, balance=? WHERE id=?').run(principal, balance, acct.id);
            refreshCreditStatus(db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(acct.id));
          }
        }
        db.prepare("UPDATE payments SET status='REVERSED' WHERE sale_id=?").run(sale.id);
        db.prepare("UPDATE sales SET status='REVERSED', reversed_at=?, reversal_reason=? WHERE id=?")
          .run(nowNairobi(), reason, sale.id);
        audit(req.user, 'SALE_REVERSAL', `${sale.receipt_number}: ${reason}`);
      });
      tx();
      res.json(saleView(db.prepare('SELECT * FROM sales WHERE id=?').get(sale.id)));
    } catch (e) { return err(res, 400, e.message); }
  });

  // ---------- credit / debtors ----------
  app.get('/api/credit-accounts', requireAuth, requirePerm('debtors'), (req, res) => {
    refreshAllCreditStatuses();
    const { status, search } = req.query;
    let sql = `SELECT ca.*, c.name customer_name, c.phone customer_phone FROM credit_accounts ca
      JOIN customers c ON c.id=ca.customer_id WHERE 1=1`;
    const p = [];
    if (status) { sql += ' AND ca.status=?'; p.push(status); }
    if (search) { sql += ' AND (c.name LIKE ? OR IFNULL(c.phone,\'\') LIKE ? OR ca.account_number LIKE ?)'; p.push(`%${search}%`, `%${search}%`, `%${search}%`); }
    res.json(db.prepare(sql + ' ORDER BY ca.id DESC LIMIT 300').all(...p).map(creditView));
  });
  app.get('/api/credit-accounts/:id', requireAuth, requirePerm('debtors'), (req, res) => {
    refreshAllCreditStatuses();
    const a = db.prepare(`SELECT ca.*, c.name customer_name, c.phone customer_phone FROM credit_accounts ca
      JOIN customers c ON c.id=ca.customer_id WHERE ca.id=?`).get(req.params.id);
    if (!a) return err(res, 404, 'Credit account not found.');
    res.json(creditView(a));
  });
  app.post('/api/credit-accounts/:id/repay', requireAuth, requirePerm('debtors'), (req, res) => {
    const b = req.body || {};
    const amount = round2(b.amount);
    const method = b.method === 'mpesa' ? 'mpesa' : 'cash';
    if (amount <= 0) return err(res, 400, 'Enter a repayment amount greater than zero.');
    try {
      const tx = db.transaction(() => {
        const acct = db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(req.params.id);
        if (!acct) throw new Error('Credit account not found.');
        if (acct.balance <= 0.009) throw new Error('This account is already fully paid.');
        if (amount > acct.balance + 0.009) throw new Error(`Repayment is more than the outstanding balance (${acct.balance}).`);
        const pay = db.prepare(`INSERT INTO payments(credit_account_id,kind,method,amount,mpesa_code,phone,admin_id,status,created_at)
          VALUES(?,'repayment',?,?,?,?,?,'RECORDED',?)`).run(acct.id, method, amount,
          String(b.mpesa_code || '').trim() || null, String(b.phone || '').trim() || null, req.user.id, nowNairobi());
        db.prepare(`INSERT INTO credit_payments(credit_account_id,payment_id,amount,method,mpesa_code,admin_id,created_at)
          VALUES(?,?,?,?,?,?,?)`).run(acct.id, pay.lastInsertRowid, amount, method,
          String(b.mpesa_code || '').trim() || null, req.user.id, nowNairobi());
        const amountPaid = round2(acct.amount_paid + amount);
        const balance = round2(acct.principal + acct.interest_amount - amountPaid);
        db.prepare('UPDATE credit_accounts SET amount_paid=?, balance=? WHERE id=?').run(amountPaid, balance, acct.id);
        const updated = db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(acct.id);
        refreshCreditStatus(updated);
        audit(req.user, 'CREDIT_REPAYMENT', `${acct.account_number} ${method} ${amount} balance=${balance}`);
        return db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(acct.id);
      });
      const acct = tx();
      const cust = db.prepare('SELECT name customer_name, phone customer_phone FROM customers WHERE id=?').get(acct.customer_id);
      res.json(creditView({ ...acct, ...cust }));
    } catch (e) { return err(res, 400, e.message); }
  });
  app.post('/api/credit-accounts/:id/apply-interest', requireAuth, requirePerm('apply_interest'), (req, res) => {
    const b = req.body || {};
    const percent = Number(b.percent ?? getSetting('credit_interest_percent') ?? 0);
    if (!(percent > 0)) return err(res, 400, 'Set an interest percent greater than zero (in Settings or in this request). Interest is never added silently.');
    try {
      const tx = db.transaction(() => {
        const acct = db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(req.params.id);
        if (!acct) throw new Error('Credit account not found.');
        if (acct.balance <= 0.009) throw new Error('This account is already paid; interest cannot be added.');
        const interest = round2(acct.balance * percent / 100);
        const interestAmount = round2(acct.interest_amount + interest);
        const balance = round2(acct.principal + interestAmount - acct.amount_paid);
        db.prepare('UPDATE credit_accounts SET interest_amount=?, balance=? WHERE id=?').run(interestAmount, balance, acct.id);
        refreshCreditStatus(db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(acct.id));
        audit(req.user, 'CREDIT_INTEREST', `${acct.account_number} +${interest} (${percent}%)`);
        return db.prepare('SELECT * FROM credit_accounts WHERE id=?').get(acct.id);
      });
      res.json(creditView(tx()));
    } catch (e) { return err(res, 400, e.message); }
  });
  app.put('/api/credit-accounts/:id/due-date', requireAuth, requirePerm('debtors'), (req, res) => {
    const due = String((req.body || {}).due_date || '');
    if (!isDate(due)) return err(res, 400, 'Choose a valid due date.');
    db.prepare('UPDATE credit_accounts SET due_date=? WHERE id=?').run(due, req.params.id);
    refreshAllCreditStatuses();
    audit(req.user, 'CREDIT_DUE_DATE', `Account ${req.params.id} due ${due}`);
    res.json({ ok: true });
  });

  // ---------- milk suppliers ----------
  app.get('/api/milk/suppliers', requireAuth, requirePerm('milk_suppliers'), (req, res) => {
    const suppliers = db.prepare('SELECT * FROM milk_suppliers ORDER BY name').all();
    res.json(suppliers.map((s) => {
      const weeks = db.prepare('SELECT * FROM milk_weeks WHERE supplier_id=?').all(s.id).map(milkWeekView);
      return { ...s,
        total_earnings: round2(weeks.reduce((a, w) => a + w.earnings, 0)),
        total_goods: round2(weeks.reduce((a, w) => a + w.goods_total, 0)),
        total_paid: round2(weeks.reduce((a, w) => a + w.paid_total, 0)),
        outstanding: round2(weeks.reduce((a, w) => a + Math.max(0, w.balance), 0)),
        weeks_count: weeks.length };
    }));
  });
  app.post('/api/milk/suppliers', requireAuth, requirePerm('milk_suppliers'), (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) return err(res, 400, 'Supplier name is required.');
    const rate = round2(b.rate_per_cup);
    if (rate < 0) return err(res, 400, 'Rate cannot be negative.');
    const tx = db.transaction(() => {
      const info = db.prepare('INSERT INTO milk_suppliers(name,phone,rate_per_cup,status,created_at) VALUES(?,?,?,?,?)')
        .run(name, String(b.phone || '').trim() || null, rate, 'ACTIVE', nowNairobi());
      db.prepare('INSERT INTO milk_supplier_rates(supplier_id,rate,effective_from,admin_id,created_at) VALUES(?,?,?,?,?)')
        .run(info.lastInsertRowid, rate, todayNairobi(), req.user.id, nowNairobi());
      audit(req.user, 'MILK_SUPPLIER_CREATE', `${name} rate=${rate}/cup`);
      return db.prepare('SELECT * FROM milk_suppliers WHERE id=?').get(info.lastInsertRowid);
    });
    res.json(tx());
  });
  app.put('/api/milk/suppliers/:id', requireAuth, requirePerm('milk_suppliers'), (req, res) => {
    const b = req.body || {};
    const old = db.prepare('SELECT * FROM milk_suppliers WHERE id=?').get(req.params.id);
    if (!old) return err(res, 404, 'Supplier not found.');
    const newRate = b.rate_per_cup === undefined ? old.rate_per_cup : round2(b.rate_per_cup);
    const tx = db.transaction(() => {
      db.prepare('UPDATE milk_suppliers SET name=?,phone=?,rate_per_cup=?,status=? WHERE id=?').run(
        String(b.name ?? old.name).trim(), String(b.phone ?? old.phone ?? '').trim() || null, newRate,
        b.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE', old.id);
      if (newRate !== old.rate_per_cup) {
        // New rate applies to NEW weeks only; existing weeks keep their snapshot.
        db.prepare('INSERT INTO milk_supplier_rates(supplier_id,rate,effective_from,admin_id,created_at) VALUES(?,?,?,?,?)')
          .run(old.id, newRate, todayNairobi(), req.user.id, nowNairobi());
      }
      audit(req.user, 'MILK_SUPPLIER_EDIT', `${old.name} rate ${old.rate_per_cup} -> ${newRate}`);
      return db.prepare('SELECT * FROM milk_suppliers WHERE id=?').get(old.id);
    });
    res.json(tx());
  });
  app.get('/api/milk/suppliers/:id', requireAuth, requirePerm('milk_suppliers'), (req, res) => {
    const s = db.prepare('SELECT * FROM milk_suppliers WHERE id=?').get(req.params.id);
    if (!s) return err(res, 404, 'Supplier not found.');
    res.json({ ...s,
      rate_history: db.prepare('SELECT * FROM milk_supplier_rates WHERE supplier_id=? ORDER BY id DESC').all(s.id),
      weeks: db.prepare('SELECT * FROM milk_weeks WHERE supplier_id=? ORDER BY week_start DESC').all(s.id).map(milkWeekView) });
  });

  // ---------- milk daily records ----------
  app.get('/api/milk/weeks', requireAuth, requirePerm('milk_records'), (req, res) => {
    const weekStart = mondayOf(isDate(req.query.week_start) ? req.query.week_start : todayNairobi());
    const suppliers = db.prepare("SELECT * FROM milk_suppliers WHERE status='ACTIVE' ORDER BY name").all();
    const tx = db.transaction(() => suppliers.map((s) => milkWeekView(getOrCreateMilkWeek(s, weekStart))));
    res.json({ week_start: weekStart, week_end: addDays(weekStart, 6), weeks: tx() });
  });
  app.get('/api/milk/weeks/:id', requireAuth, (req, res) => {
    const week = db.prepare('SELECT * FROM milk_weeks WHERE id=?').get(req.params.id);
    if (!week) return err(res, 404, 'Milk week not found.');
    res.json(milkWeekView(week));
  });
  app.post('/api/milk/deliveries', requireAuth, requirePerm('milk_records'), (req, res) => {
    const b = req.body || {};
    const supplier = db.prepare('SELECT * FROM milk_suppliers WHERE id=?').get(b.supplier_id);
    if (!supplier) return err(res, 404, 'Supplier not found.');
    const date = isDate(b.date) ? b.date : todayNairobi();
    const cups = round2(b.cups);
    if (cups < 0) return err(res, 400, 'Cups cannot be negative.');
    const tx = db.transaction(() => {
      const week = getOrCreateMilkWeek(supplier, date);
      const existing = db.prepare('SELECT * FROM milk_deliveries WHERE supplier_id=? AND delivery_date=?').get(supplier.id, date);
      if (existing) {
        db.prepare('UPDATE milk_deliveries SET cups=?, admin_id=?, updated_at=? WHERE id=?')
          .run(cups, req.user.id, nowNairobi(), existing.id);
        audit(req.user, 'MILK_DELIVERY_CORRECTION', `${supplier.name} ${date}: ${existing.cups} -> ${cups} cups`);
      } else {
        db.prepare('INSERT INTO milk_deliveries(week_id,supplier_id,delivery_date,cups,admin_id,updated_at) VALUES(?,?,?,?,?,?)')
          .run(week.id, supplier.id, date, cups, req.user.id, nowNairobi());
        audit(req.user, 'MILK_DELIVERY', `${supplier.name} ${date}: ${cups} cups`);
      }
      return milkWeekView(db.prepare('SELECT * FROM milk_weeks WHERE id=?').get(week.id));
    });
    res.json(tx());
  });
  // Save a whole week (Mon..Sun cups array) in one go
  app.post('/api/milk/weeks/save', requireAuth, requirePerm('milk_records'), (req, res) => {
    const b = req.body || {};
    const supplier = db.prepare('SELECT * FROM milk_suppliers WHERE id=?').get(b.supplier_id);
    if (!supplier) return err(res, 404, 'Supplier not found.');
    const weekStart = mondayOf(isDate(b.week_start) ? b.week_start : todayNairobi());
    const cupsArr = Array.isArray(b.cups) ? b.cups : [];
    try {
      const tx = db.transaction(() => {
        const week = getOrCreateMilkWeek(supplier, weekStart);
        for (let i = 0; i < 7; i++) {
          const date = addDays(weekStart, i);
          const cups = round2(cupsArr[i] || 0);
          if (cups < 0) throw new Error('Cups cannot be negative.');
          const existing = db.prepare('SELECT * FROM milk_deliveries WHERE supplier_id=? AND delivery_date=?').get(supplier.id, date);
          if (existing) {
            if (existing.cups !== cups) {
              db.prepare('UPDATE milk_deliveries SET cups=?, admin_id=?, updated_at=? WHERE id=?').run(cups, req.user.id, nowNairobi(), existing.id);
              audit(req.user, 'MILK_DELIVERY_CORRECTION', `${supplier.name} ${date}: ${existing.cups} -> ${cups} cups`);
            }
          } else if (cups > 0) {
            db.prepare('INSERT INTO milk_deliveries(week_id,supplier_id,delivery_date,cups,admin_id,updated_at) VALUES(?,?,?,?,?,?)')
              .run(week.id, supplier.id, date, cups, req.user.id, nowNairobi());
          }
        }
        audit(req.user, 'MILK_WEEK_SAVE', `${supplier.name} week ${weekStart}`);
        return milkWeekView(db.prepare('SELECT * FROM milk_weeks WHERE id=?').get(week.id));
      });
      res.json(tx());
    } catch (e) { return err(res, 400, e.message); }
  });

  // ---------- milk goods deductions ----------
  app.get('/api/milk/goods', requireAuth, requirePerm('milk_goods'), (req, res) => {
    const { supplier_id, from, to } = req.query;
    let sql = `SELECT mg.*, ms.name supplier_name, a.name admin_name FROM milk_goods mg
      JOIN milk_suppliers ms ON ms.id=mg.supplier_id LEFT JOIN administrators a ON a.id=mg.admin_id WHERE 1=1`;
    const p = [];
    if (supplier_id) { sql += ' AND mg.supplier_id=?'; p.push(supplier_id); }
    if (from) { sql += ' AND mg.date>=?'; p.push(from); }
    if (to) { sql += ' AND mg.date<=?'; p.push(to); }
    res.json(db.prepare(sql + ' ORDER BY mg.id DESC LIMIT 300').all(...p));
  });
  app.post('/api/milk/goods', requireAuth, requirePerm('milk_goods'), (req, res) => {
    const b = req.body || {};
    const supplier = db.prepare('SELECT * FROM milk_suppliers WHERE id=?').get(b.supplier_id);
    if (!supplier) return err(res, 404, 'Choose a milk supplier.');
    const date = isDate(b.date) ? b.date : todayNairobi();
    const qty = round2(b.quantity);
    if (qty <= 0) return err(res, 400, 'Quantity must be greater than zero.');
    try {
      const tx = db.transaction(() => {
        const week = getOrCreateMilkWeek(supplier, date);
        let name; let barcode = null; let product = null; let unitPrice; let isCustom = 0;
        if (b.product_id) {
          product = db.prepare('SELECT * FROM products WHERE id=? AND active=1').get(b.product_id);
          if (!product) throw new Error('Product not found or deactivated.');
          name = product.name; barcode = product.barcode;
          unitPrice = product.selling_price;
          if (b.unit_price !== undefined && b.unit_price !== null && round2(b.unit_price) !== round2(unitPrice)) {
            if (req.user.role !== 'owner' && !req.perms.price_override)
              throw new Error('You do not have permission to override the price.');
            unitPrice = round2(b.unit_price);
          }
          if (product.quantity < qty)
            throw new Error(`Not enough stock for ${product.name}. Available: ${product.quantity} ${product.unit}.`);
        } else {
          name = String(b.custom_name || '').trim();
          if (!name) throw new Error('Choose a shop product or type a custom item name.');
          unitPrice = round2(b.unit_price);
          if (unitPrice < 0) throw new Error('Unit price cannot be negative.');
          isCustom = 1;
        }
        const total = round2(qty * unitPrice);
        const info = db.prepare(`INSERT INTO milk_goods(supplier_id,week_id,date,product_id,name_snapshot,barcode_snapshot,quantity,unit_price,total,is_custom,admin_id,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(supplier.id, week.id, date, product ? product.id : null,
          name, barcode, qty, unitPrice, total, isCustom, req.user.id, nowNairobi());
        if (product) {
          // Stock is deducted NOW, when goods are taken — never again at settlement.
          const fresh = db.prepare('SELECT * FROM products WHERE id=?').get(product.id);
          moveStock(fresh, -qty, 'MILK_GOODS', 'milk_goods', info.lastInsertRowid, req.user,
            `Taken by milk supplier ${supplier.name}`);
        }
        audit(req.user, 'MILK_GOODS', `${supplier.name} took ${qty} x ${name} = ${total} (stock deducted immediately)`);
        return { goods: db.prepare('SELECT * FROM milk_goods WHERE id=?').get(info.lastInsertRowid),
          week: milkWeekView(db.prepare('SELECT * FROM milk_weeks WHERE id=?').get(week.id)) };
      });
      res.json(tx());
    } catch (e) { return err(res, 400, e.message); }
  });

  // ---------- milk settlements ----------
  app.get('/api/milk/settlements', requireAuth, requirePerm('milk_settlements'), (req, res) => {
    const weekStart = mondayOf(isDate(req.query.week_start) ? req.query.week_start : todayNairobi());
    let weeks = db.prepare('SELECT * FROM milk_weeks WHERE week_start=?').all(weekStart);
    if (req.query.all === '1') weeks = db.prepare('SELECT * FROM milk_weeks ORDER BY week_start DESC').all();
    res.json({ week_start: weekStart, week_end: addDays(weekStart, 6), weeks: weeks.map(milkWeekView) });
  });
  app.post('/api/milk/settlements/:weekId/pay', requireAuth, requirePerm('milk_settlements'), (req, res) => {
    const b = req.body || {};
    const amount = round2(b.amount);
    const method = b.method === 'mpesa' ? 'mpesa' : 'cash';
    if (amount <= 0) return err(res, 400, 'Enter a payment amount greater than zero.');
    try {
      const tx = db.transaction(() => {
        const week = db.prepare('SELECT * FROM milk_weeks WHERE id=?').get(req.params.weekId);
        if (!week) throw new Error('Milk week not found.');
        const view = milkWeekView(week);
        if (view.balance <= 0.009) throw new Error('This week is already fully settled (balance is zero).');
        if (amount > view.balance + 0.009) throw new Error(`Payment is more than the remaining balance (${view.balance}).`);
        // NOTE: no stock is touched here. Goods were deducted when taken.
        db.prepare(`INSERT INTO milk_payments(supplier_id,week_id,amount,method,mpesa_reference,admin_id,created_at)
          VALUES(?,?,?,?,?,?,?)`).run(week.supplier_id, week.id, amount, method,
          String(b.mpesa_reference || '').trim() || null, req.user.id, nowNairobi());
        audit(req.user, 'MILK_PAYMENT', `${view.supplier_name} week ${week.week_start} ${method} ${amount}`);
        return milkWeekView(db.prepare('SELECT * FROM milk_weeks WHERE id=?').get(week.id));
      });
      res.json(tx());
    } catch (e) { return err(res, 400, e.message); }
  });

  // ---------- receipts ----------
  app.get('/api/receipts', requireAuth, requirePerm('receipts'), (req, res) => {
    const q = `%${String(req.query.search || '').trim()}%`;
    res.json(db.prepare(`SELECT s.* FROM sales s WHERE s.receipt_number LIKE ? OR IFNULL(s.customer_name,'') LIKE ?
      OR IFNULL(s.customer_phone,'') LIKE ? ORDER BY s.id DESC LIMIT 200`).all(q, q, q).map(saleView));
  });

  // ---------- reports ----------
  app.get('/api/reports', requireAuth, requirePerm('reports'), (req, res) => {
    refreshAllCreditStatuses();
    const from = isDate(req.query.from) ? req.query.from : addDays(todayNairobi(), -29);
    const to = isDate(req.query.to) ? req.query.to : todayNairobi();
    const sum = (sql, ...p) => round2((db.prepare(sql).get(...p) || {}).v || 0);
    const milkWeeks = db.prepare('SELECT * FROM milk_weeks WHERE week_start BETWEEN ? AND ?').all(mondayOf(from), to).map(milkWeekView);
    res.json({
      from, to,
      sales: {
        total: sum("SELECT COALESCE(SUM(total),0) v FROM sales WHERE status='COMPLETED' AND date(created_at) BETWEEN ? AND ?", from, to),
        count: db.prepare("SELECT COUNT(*) c FROM sales WHERE status='COMPLETED' AND date(created_at) BETWEEN ? AND ?").get(from, to).c,
        discount_total: sum("SELECT COALESCE(SUM(discount),0) v FROM sales WHERE status='COMPLETED' AND date(created_at) BETWEEN ? AND ?", from, to),
        by_day: db.prepare(`SELECT date(created_at) day, COUNT(*) sales, SUM(total) total FROM sales
          WHERE status='COMPLETED' AND date(created_at) BETWEEN ? AND ? GROUP BY day ORDER BY day`).all(from, to),
        top_products: db.prepare(`SELECT si.name_snapshot name, SUM(si.quantity) qty, SUM(si.line_total) total
          FROM sale_items si JOIN sales s ON s.id=si.sale_id
          WHERE s.status='COMPLETED' AND date(s.created_at) BETWEEN ? AND ?
          GROUP BY si.name_snapshot ORDER BY qty DESC LIMIT 20`).all(from, to),
        by_admin: db.prepare(`SELECT a.name admin, COUNT(*) sales, SUM(s.total) total FROM sales s
          JOIN administrators a ON a.id=s.admin_id WHERE s.status='COMPLETED' AND date(s.created_at) BETWEEN ? AND ?
          GROUP BY a.name ORDER BY total DESC`).all(from, to),
        by_method: db.prepare(`SELECT method, COUNT(*) count, SUM(amount) total FROM payments
          WHERE status='RECORDED' AND date(created_at) BETWEEN ? AND ? GROUP BY method`).all(from, to),
      },
      payments: {
        cash: sum("SELECT COALESCE(SUM(amount),0) v FROM payments WHERE method='cash' AND status='RECORDED' AND date(created_at) BETWEEN ? AND ?", from, to),
        mpesa: sum("SELECT COALESCE(SUM(amount),0) v FROM payments WHERE method='mpesa' AND status='RECORDED' AND date(created_at) BETWEEN ? AND ?", from, to),
        repayments: sum('SELECT COALESCE(SUM(amount),0) v FROM credit_payments WHERE date(created_at) BETWEEN ? AND ?', from, to),
        mpesa_references: db.prepare(`SELECT created_at, amount, mpesa_code, phone, kind FROM payments
          WHERE method='mpesa' AND status='RECORDED' AND date(created_at) BETWEEN ? AND ? ORDER BY id DESC LIMIT 200`).all(from, to),
      },
      credit: {
        credit_sales: sum("SELECT COALESCE(SUM(credit_amount),0) v FROM sales WHERE status='COMPLETED' AND date(created_at) BETWEEN ? AND ?", from, to),
        repayments: sum('SELECT COALESCE(SUM(amount),0) v FROM credit_payments WHERE date(created_at) BETWEEN ? AND ?', from, to),
        outstanding: sum("SELECT COALESCE(SUM(balance),0) v FROM credit_accounts WHERE status!='PAID'"),
        by_status: db.prepare('SELECT status, COUNT(*) count, COALESCE(SUM(balance),0) balance FROM credit_accounts GROUP BY status').all(),
        accounts: db.prepare(`SELECT ca.*, c.name customer_name, c.phone customer_phone FROM credit_accounts ca
          JOIN customers c ON c.id=ca.customer_id ORDER BY ca.id DESC LIMIT 200`).all(),
      },
      stock: {
        current: db.prepare(`SELECT p.*, c.name category_name FROM products p LEFT JOIN product_categories c ON c.id=p.category_id
          WHERE p.active=1 ORDER BY p.name`).all(),
        value_buying: sum('SELECT COALESCE(SUM(quantity*buying_price),0) v FROM products WHERE active=1'),
        value_selling: sum('SELECT COALESCE(SUM(quantity*selling_price),0) v FROM products WHERE active=1'),
        low_stock: db.prepare('SELECT * FROM products WHERE active=1 AND quantity<=min_stock ORDER BY quantity').all(),
        movements_by_type: db.prepare(`SELECT type, COUNT(*) count, SUM(quantity_change) net FROM stock_movements
          WHERE date(created_at) BETWEEN ? AND ? GROUP BY type`).all(from, to),
        movements: db.prepare(`SELECT sm.*, a.name admin_name FROM stock_movements sm LEFT JOIN administrators a ON a.id=sm.admin_id
          WHERE date(sm.created_at) BETWEEN ? AND ? ORDER BY sm.id DESC LIMIT 300`).all(from, to),
      },
      milk: {
        weeks: milkWeeks,
        total_cups: round2(milkWeeks.reduce((a, w) => a + w.total_cups, 0)),
        earnings: round2(milkWeeks.reduce((a, w) => a + w.earnings, 0)),
        goods: round2(milkWeeks.reduce((a, w) => a + w.goods_total, 0)),
        paid: round2(milkWeeks.reduce((a, w) => a + w.paid_total, 0)),
        outstanding: round2(milkWeeks.reduce((a, w) => a + Math.max(0, w.balance), 0)),
        deliveries: db.prepare(`SELECT md.*, ms.name supplier_name FROM milk_deliveries md JOIN milk_suppliers ms ON ms.id=md.supplier_id
          WHERE md.delivery_date BETWEEN ? AND ? ORDER BY md.delivery_date DESC LIMIT 300`).all(from, to),
      },
    });
  });

  // ---------- users ----------
  app.get('/api/users', requireAuth, requirePerm('users'), (req, res) =>
    res.json(db.prepare('SELECT * FROM administrators ORDER BY id').all().map(publicUser)));
  app.post('/api/users', requireAuth, requirePerm('users'), (req, res) => {
    const b = req.body || {};
    const username = String(b.username || '').trim();
    if (!username || !String(b.name || '').trim()) return err(res, 400, 'Username and name are required.');
    if (!b.password || String(b.password).length < 8) return err(res, 400, 'Password must be at least 8 characters.');
    const role = ['owner','admin','cashier'].includes(b.role) ? b.role : 'admin';
    try {
      const info = db.prepare(`INSERT INTO administrators(username,name,password_hash,role,permissions,active,must_change_password,created_at)
        VALUES(?,?,?,?,?,1,1,?)`).run(username, String(b.name).trim(), bcrypt.hashSync(String(b.password), 10),
        role, JSON.stringify(b.permissions || {}), nowNairobi());
      audit(req.user, 'USER_CREATE', `${username} role=${role}`);
      res.json(publicUser(db.prepare('SELECT * FROM administrators WHERE id=?').get(info.lastInsertRowid)));
    } catch (_) { return err(res, 400, 'That username is already taken.'); }
  });
  app.put('/api/users/:id', requireAuth, requirePerm('users'), (req, res) => {
    const b = req.body || {};
    const old = db.prepare('SELECT * FROM administrators WHERE id=?').get(req.params.id);
    if (!old) return err(res, 404, 'User not found.');
    if (old.id === req.user.id && b.active === false) return err(res, 400, 'You cannot deactivate your own account.');
    const role = ['owner','admin','cashier'].includes(b.role) ? b.role : old.role;
    db.prepare('UPDATE administrators SET name=?, role=?, active=?, permissions=? WHERE id=?').run(
      String(b.name ?? old.name).trim(), role, b.active === undefined ? old.active : (b.active ? 1 : 0),
      JSON.stringify(b.permissions ?? JSON.parse(old.permissions || '{}')), old.id);
    audit(req.user, 'USER_EDIT', `${old.username} role=${role} active=${b.active === undefined ? old.active : b.active}`);
    res.json(publicUser(db.prepare('SELECT * FROM administrators WHERE id=?').get(old.id)));
  });
  app.post('/api/users/:id/reset-password', requireAuth, requirePerm('users'), (req, res) => {
    const pw = String((req.body || {}).password || '');
    if (pw.length < 8) return err(res, 400, 'Password must be at least 8 characters.');
    const old = db.prepare('SELECT * FROM administrators WHERE id=?').get(req.params.id);
    if (!old) return err(res, 404, 'User not found.');
    db.prepare('UPDATE administrators SET password_hash=?, must_change_password=1 WHERE id=?')
      .run(bcrypt.hashSync(pw, 10), old.id);
    audit(req.user, 'USER_PASSWORD_RESET', old.username);
    res.json({ ok: true });
  });


  // ---------- M-PESA prompt (pay.payhost.eu.cc gateway) ----------
  const gatewayBase = () => (process.env.PAYHOST_API_BASE || 'https://pay.payhost.eu.cc').replace(/\/$/, '');
  function normalizeKenyaPhone(raw) {
    let v = String(raw || '').replace(/[\s()-]/g, '');
    if (v.startsWith('+')) v = v.slice(1);
    if (/^0[17]\d{8}$/.test(v)) v = '254' + v.slice(1);
    if (/^254[17]\d{8}$/.test(v)) return '+' + v;
    return null;
  }
  async function gatewayFetch(pathname, options = {}) {
    const creds = gatewayCredentials();
    const res = await fetch(gatewayBase() + pathname, {
      ...options,
      headers: { 'Content-Type': 'application/json', 'X-API-Key': creds.key, 'X-API-Secret': creds.secret,
        ...(options.headers || {}) },
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
  }
  const promptRow = (id) => db.prepare('SELECT * FROM mpesa_prompts WHERE id=?').get(id);

  app.get('/api/mpesa/prompts', requireAuth, requirePerm('mpesa_prompt'), (req, res) => {
    const creds = gatewayCredentials();
    res.json({ configured: !!(creds.key && creds.secret),
      prompts: db.prepare('SELECT * FROM mpesa_prompts ORDER BY id DESC LIMIT 50').all() });
  });

  app.post('/api/mpesa/prompt', requireAuth, requirePerm('mpesa_prompt'), async (req, res) => {
    const b = req.body || {};
    const phone = normalizeKenyaPhone(b.phone);
    if (!phone) return err(res, 400, 'Enter a valid Kenyan M-PESA number, e.g. 0712345678.');
    const amount = Number(b.amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > 70000) {
      return err(res, 400, 'Amount must be a whole number between KSh 1 and KSh 70,000.');
    }
    const creds = gatewayCredentials();
    if (!creds.key || !creds.secret) {
      return err(res, 400, 'M-PESA prompt is not set up yet — owner: add PAYHOST_API_KEY and PAYHOST_API_SECRET in the server .env file and restart.');
    }
    const reference = (String(b.reference || '').trim() || `EB-${Date.now().toString(36).toUpperCase()}`).slice(0, 12);
    const description = (String(b.description || '').trim() || 'Ebenezer Shop').slice(0, 13);
    const accountIdRaw = process.env.PAYHOST_PAYMENT_ACCOUNT_ID || '';
    const idempotencyKey = crypto.randomUUID();
    const now = nowNairobi();
    let status = 'PENDING', requestId = null, checkoutId = null, txId = null, resultDesc = null, gwError = null;
    try {
      const payload = { phone_number: phone, amount_kes: amount, reference, description };
      if (accountIdRaw) payload.payment_account_id = /^\d+$/.test(String(accountIdRaw)) ? Number(accountIdRaw) : accountIdRaw;
      const gw = await gatewayFetch('/api/v2/b2c/stk', { method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(payload) });
      const d = gw.data || {};
      requestId = idempotencyKey; // docs: requestId for status polling IS the Idempotency-Key
      checkoutId = d.checkoutRequestId || d.checkout_request_id || null;
      txId = d.transactionId || d.transaction_id || null;
      if (!gw.ok || d.success === false) {
        status = 'ERROR';
        const code = d.code || d.error_code || '';
        resultDesc = `${d.message || d.error || 'Gateway rejected the prompt.'} (HTTP ${gw.status}${code ? ', ' + code : ''})`;
        gwError = resultDesc;
      }
    } catch (e) {
      status = 'ERROR';
      resultDesc = 'Could not reach the payment gateway. No prompt was confirmed sent — check before retrying.';
      gwError = resultDesc;
    }
    const info = db.prepare(`INSERT INTO mpesa_prompts(phone,amount,reference,description,request_id,checkout_request_id,
      transaction_id,status,receipt,result_desc,admin_id,admin_name,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(phone, amount, reference, description, requestId, checkoutId,
      txId ? String(txId) : null, status, null, resultDesc, req.user.id, req.user.name, now, now);
    const row = promptRow(info.lastInsertRowid);
    audit(req.user, status === 'PENDING' ? 'MPESA_PROMPT_SENT' : 'MPESA_PROMPT_ERROR',
      `${phone} KSh ${amount} ref ${reference}${resultDesc ? ' — ' + resultDesc : ''}`);
    if (gwError) return res.status(502).json({ error: gwError, prompt: row });
    res.json({ prompt: row });
  });

  app.get('/api/mpesa/prompts/:id/status', requireAuth, requirePerm('mpesa_prompt'), async (req, res) => {
    let row = promptRow(req.params.id);
    if (!row) return err(res, 404, 'Prompt not found.');
    if (['COMPLETED', 'FAILED', 'CANCELLED', 'ERROR'].includes(row.status)) return res.json({ prompt: row });
    const creds = gatewayCredentials();
    if (!creds.key || !creds.secret) return res.json({ prompt: row });
    let tx = null;
    try {
      if (row.request_id) {
        const gw = await gatewayFetch(`/api/v2/b2c/status?request_id=${encodeURIComponent(row.request_id)}`);
        if (gw.ok && gw.data && gw.data.success !== false) tx = gw.data.transaction || gw.data.data || gw.data;
      }
    } catch (_) { /* gateway unreachable: stay pending, UI keeps waiting */ }
    if (tx) {
      const raw = String(tx.status || tx.paymentStatus || tx.payment_status || tx.dispatchStatus || tx.dispatch_status || tx.state || '').toLowerCase();
      const receipt = tx.receipt || tx.mpesa_receipt || tx.mpesaReceipt || tx.transaction_code || tx.receipt_number || null;
      const desc = tx.resultDesc || tx.result_desc || tx.description || tx.message || null;
      let next = null;
      if (['completed','complete','success','successful','paid','confirmed','settled','approved','done'].includes(raw)) next = 'COMPLETED';
      else if (['failed', 'failure', 'error', 'declined', 'rejected'].includes(raw)) next = 'FAILED';
      else if (['cancelled', 'canceled', 'cancel'].includes(raw)) next = 'CANCELLED';
      if (next) {
        db.prepare('UPDATE mpesa_prompts SET status=?, receipt=?, result_desc=?, updated_at=? WHERE id=?')
          .run(next, receipt, desc, nowNairobi(), row.id);
        audit(req.user, 'MPESA_PROMPT_' + next,
          `${row.phone} KSh ${row.amount} ref ${row.reference}${receipt ? ' receipt ' + receipt : ''}${desc ? ' — ' + desc : ''}`);
        row = promptRow(row.id);
      } else if (row.status === 'PENDING' && Date.parse(nowNairobi().replace(' ', 'T') + 'Z') - Date.parse(row.created_at.replace(' ', 'T') + 'Z') > 5 * 60 * 1000) {
        db.prepare("UPDATE mpesa_prompts SET status='TIMEOUT', updated_at=? WHERE id=?").run(nowNairobi(), row.id);
        row = promptRow(row.id);
      }
    }
    res.json({ prompt: row });
  });

  app.get('/api/mpesa/accounts', requireAuth, requirePerm('settings'), async (req, res) => {
    if (req.user.role !== 'owner') return err(res, 403, 'Only the owner can test the gateway connection.');
    const creds = gatewayCredentials();
    if (!creds.key || !creds.secret) return err(res, 400, 'Add PAYHOST_API_KEY and PAYHOST_API_SECRET in the server .env file, restart, then test the connection.');
    try {
      const gw = await gatewayFetch('/api/v2/b2c/accounts');
      const d = gw.data || {};
      if (!gw.ok || d.success === false) {
        const code = d.code || d.error_code || '';
        return err(res, 502, `${d.message || d.error || 'Gateway rejected the request.'} (HTTP ${gw.status}${code ? ', ' + code : ''})`);
      }
      const accounts = d.accounts || d.data || d.payment_accounts || (Array.isArray(d) ? d : []);
      res.json({ accounts: (Array.isArray(accounts) ? accounts : []).map((a) => ({
        payment_account_id: a.payment_account_id ?? a.id ?? a.account_id,
        type: a.type || a.account_type || a.kind || '',
        name: a.name || a.account_name || a.shortcode || a.paybill || a.till || '',
      })) });
    } catch (_) {
      return err(res, 502, 'Could not reach pay.payhost.eu.cc. Check the connection and try again.');
    }
  });

  // ---------- settings, audit, backup/export ----------
  app.get('/api/settings', requireAuth, (req, res) => res.json(publicSettings()));
  app.put('/api/settings', requireAuth, requirePerm('settings'), (req, res) => {
    const allowed = ['shop_name','shop_phone','shop_location','logo_url','receipt_footer','currency','timezone',
      'low_stock_threshold','credit_due_days','credit_interest_percent','allow_multiple_open_credit',
      'milk_settlement_day','default_payment_method'];
    const stmt = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    for (const k of allowed) if (req.body && req.body[k] !== undefined) stmt.run(k, String(req.body[k]));
    // Gateway config is .env-only; ignore any frontend-supplied values.
    audit(req.user, 'SETTINGS_UPDATE', Object.keys(req.body || {}).join(', '));
    res.json(publicSettings());
  });
  app.get('/api/audit-logs', requireAuth, requirePerm('reports'), (req, res) =>
    res.json(db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300').all()));
  app.get('/api/backup', requireAuth, requirePerm('settings'), (req, res) => {
    audit(req.user, 'BACKUP_DOWNLOAD', 'Database backup downloaded');
    const tmp = path.join(path.dirname(path.resolve(dbPath)), `backup-${Date.now()}.db`);
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    res.download(tmp, `ebenezer-shop-backup-${todayNairobi()}.db`, () => fs.unlink(tmp, () => {}));
  });
  app.get('/api/export', requireAuth, requirePerm('settings'), (req, res) => {
    const tables = ['administrators','customers','product_categories','products','sales','sale_items','payments',
      'credit_accounts','credit_items','credit_payments','stock_movements','milk_suppliers','milk_supplier_rates',
      'milk_weeks','milk_deliveries','milk_goods','milk_payments','receipts','mpesa_prompts','audit_logs','settings'];
    const out = { exported_at: nowNairobi(), shop: getSetting('shop_name'), tables: {} };
    for (const t of tables) {
      out.tables[t] = db.prepare(`SELECT * FROM ${t}`).all().map((row) => {
        const r = { ...row }; delete r.password_hash;
        if (t === 'settings' && SECRET_SETTING_KEYS.includes(r.key)) r.value = '[hidden]';
        return r;
      });
    }
    audit(req.user, 'DATA_EXPORT', 'JSON data export downloaded');
    res.setHeader('Content-Disposition', `attachment; filename="ebenezer-shop-export-${todayNairobi()}.json"`);
    res.json(out);
  });

  app.use('/api', (req, res) => err(res, 404, 'Not found.'));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

  return { app, db };
}

module.exports = { createApp, ALL_PERMISSIONS, ROLE_DEFAULTS };
