'use strict';
/* EBENEZER SHOP — frontend SPA. All data comes from the backend API (SQLite). */
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let ME = null, SETTINGS = {};
const money = (n) => `${SETTINGS.currency || 'KSh'} ${Number(n || 0).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n) => Number(n || 0).toLocaleString('en-KE', { maximumFractionDigits: 2 });
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(new Date());
function mondayOf(dateStr) { const d = new Date(dateStr + 'T12:00:00Z'); const dow = d.getUTCDay(); d.setUTCDate(d.getUTCDate() + (dow === 0 ? -6 : 1 - dow)); return d.toISOString().slice(0, 10); }
function addDays(dateStr, days) { const d = new Date(dateStr + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
const DAY_NAMES = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];

async function api(path, options = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options,
    body: options.body ? JSON.stringify(options.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}
let toastTimer;
function toast(msg, isError) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 3800);
}
function openModal(html, wide) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-overlay"><div class="modal ${wide ? 'wide' : ''}">${html}</div></div>`;
  $('.modal-overlay', root).addEventListener('click', (e) => { if (e.target.classList.contains('modal-overlay')) closeModal(); });
  return $('.modal', root);
}
function closeModal() { $('#modal-root').innerHTML = ''; }
function confirmAction(message) {
  return new Promise((resolve) => {
    const m = openModal(`<h3>Please confirm</h3><p class="mb">${esc(message)}</p>
      <div class="flex"><button class="btn" id="cf-yes">Yes, continue</button>
      <button class="btn secondary" id="cf-no">Cancel</button></div>`);
    $('#cf-yes', m).onclick = () => { closeModal(); resolve(true); };
    $('#cf-no', m).onclick = () => { closeModal(); resolve(false); };
  });
}
function statusBadge(status) {
  const cls = status === 'PAID' || status === 'COMPLETED' || status === 'ACTIVE' ? '' :
    status === 'OVERDUE' || status === 'REVERSED' || status === 'INACTIVE' || status === 'FAILED' || status === 'CANCELLED' || status === 'ERROR' ? 'red' :
    status === 'PARTIALLY PAID' || status === 'PENDING' || status === 'TIMEOUT' ? 'amber' : 'grey';
  return `<span class="badge ${cls}">${esc(status)}</span>`;
}
function downloadCSV(filename, rows) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = filename; a.click(); URL.revokeObjectURL(a.href);
}
function drawChart(canvas, data, color) {
  if (!canvas || !data.length) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  const max = Math.max(...data.map((d) => d.value), 1);
  const pad = 26, bw = (w - pad) / data.length;
  ctx.fillStyle = '#66706a'; ctx.font = '10px sans-serif';
  ctx.fillText(money(max), 2, 12);
  data.forEach((d, i) => {
    const bh = Math.max(2, (d.value / max) * (h - 44));
    ctx.fillStyle = color || '#147a3d';
    ctx.fillRect(pad + i * bw + 2, h - 22 - bh, Math.max(3, bw - 5), bh);
    ctx.fillStyle = '#66706a';
    if (data.length <= 14 || i % 2 === 0) ctx.fillText(String(d.label).slice(-5), pad + i * bw + 2, h - 8);
  });
}
const can = (perm) => ME && (ME.role === 'owner' || ME.permissions[perm]);

const NAV = [
  ['dashboard', 'Dashboard', '▦'], ['pos', 'New Sale / POS', '🧾'], ['mpesa-prompt', 'M-PESA Prompt', '📲'], ['products', 'Products & Prices', '🏷'],
  ['stock', 'Stock Management', '📦'], ['sales', 'Sales History', '🗂'], ['debtors', 'Debtors & Credit', '📒'],
  ['customers', 'Customers', '👥'], ['milk-suppliers', 'Milk Suppliers', '🥛'], ['milk-records', 'Milk Daily Records', '🗓'],
  ['milk-goods', 'Milk Goods Deductions', '🛒'], ['milk-settlements', 'Milk Settlements', '💵'],
  ['receipts', 'Receipts', '🧾'], ['reports', 'Reports', '📊'], ['users', 'User Management', '🔐'], ['settings', 'Settings', '⚙'],
];
const NAV_PERM = { dashboard:'dashboard', pos:'pos', 'mpesa-prompt':'mpesa_prompt', products:'products', stock:'stock', sales:'sales_history',
  debtors:'debtors', customers:'customers', 'milk-suppliers':'milk_suppliers', 'milk-records':'milk_records',
  'milk-goods':'milk_goods', 'milk-settlements':'milk_settlements', receipts:'receipts', reports:'reports',
  users:'users', settings:'settings' };

function renderShell(route) {
  const logo = SETTINGS.logo_url ? `<img src="${esc(SETTINGS.logo_url)}" alt="">` : 'E';
  $('#app').innerHTML = `<div class="layout">
    <aside class="sidebar" id="sidebar">
      <div class="brand"><div class="logo">${logo}</div><h2>${esc(SETTINGS.shop_name || 'EBENEZER SHOP')}</h2>
      <p>Internal management system</p></div>
      <nav class="nav">${NAV.filter(([r]) => can(NAV_PERM[r])).map(([r, label, icon]) =>
        `<a href="#/${r}" class="${r === route ? 'active' : ''}"><span>${icon}</span>${label}</a>`).join('')}</nav>
    </aside>
    <main class="main">
      <div class="topbar">
        <button class="hamburger" id="hamburger">☰</button>
        <div class="muted">${new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())} · Africa/Nairobi</div>
        <div class="userbox"><span><strong>${esc(ME.name)}</strong> <span class="badge grey">${esc(ME.role)}</span></span>
        <button class="btn secondary small" id="change-pw">Change password</button>
        <button class="btn secondary small" id="logout">Log out</button></div>
      </div>
      ${ME.must_change_password ? '<div class="alert">⚠ You are using a temporary password. Please click “Change password” now and set your own strong password.</div>' : ''}
      <div id="page"><p class="muted">Loading…</p></div>
    </main></div>`;
  $('#hamburger').onclick = () => $('#sidebar').classList.toggle('open');
  $$('.nav a').forEach((a) => a.onclick = () => $('#sidebar').classList.remove('open'));
  $('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }); ME = null; location.hash = '#/login'; renderLogin(); };
  $('#change-pw').onclick = () => {
    const m = openModal(`<h3>Change my password</h3>
      <div class="form-grid"><div class="full"><label>Current password</label><input type="password" id="cp-cur"></div>
      <div class="full"><label>New password (at least 8 characters)</label><input type="password" id="cp-new"></div></div>
      <div class="flex mt"><button class="btn" id="cp-save">Save new password</button>
      <button class="btn secondary" onclick="closeModal()">Cancel</button></div>`);
    $('#cp-save', m).onclick = async () => {
      try {
        await api('/api/change-password', { method: 'POST', body: { current_password: $('#cp-cur', m).value, new_password: $('#cp-new', m).value } });
        ME.must_change_password = false; closeModal(); toast('Password changed.'); route2();
      } catch (e) { toast(e.message, true); }
    };
  };
}
function pageHead(title, sub) { return `<h1 class="page-title">${esc(title)}</h1><p class="page-sub">${esc(sub || '')}</p>`; }
function renderLogin() {
  $('#app').innerHTML = `<div class="login-wrap"><div class="login-card">
    <div class="logo">E</div><h1>EBENEZER SHOP</h1><p class="sub">Management System — authorized administrators only</p>
    <div id="login-error"></div>
    <form id="login-form">
      <div class="field"><label>Username</label><input id="li-user" autocomplete="username" required></div>
      <div class="field"><label>Password</label><input id="li-pass" type="password" autocomplete="current-password" required></div>
      <button class="btn" type="submit">Log in</button>
    </form></div></div>`;
  $('#login-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await api('/api/login', { method: 'POST', body: { username: $('#li-user').value, password: $('#li-pass').value } });
      ME = data.user; SETTINGS = data.settings; location.hash = '#/dashboard'; route2();
    } catch (err) { $('#login-error').innerHTML = `<div class="alert error">${esc(err.message)}</div>`; }
  };
}

// ---------- Dashboard ----------
async function pageDashboard(el) {
  const d = await api('/api/dashboard');
  const stat = (label, value, cls) => `<div class="stat ${cls || ''}"><div class="label">${label}</div><div class="value">${value}</div></div>`;
  el.innerHTML = pageHead('Dashboard', 'Real figures from your saved records — nothing here is typed in by hand.') + `
    <div class="grid cols4">
      ${stat('Sales today', money(d.sales_today))}${stat('Sales this week', money(d.sales_week))}
      ${stat('Sales this month', money(d.sales_month))}${stat('Credit sales (month)', money(d.credit_sales_month), 'warn')}
      ${stat('Cash received today', money(d.cash_today))}${stat('M-PESA received today', money(d.mpesa_today))}
      ${stat('Cash (month)', money(d.cash_month))}${stat('M-PESA (month)', money(d.mpesa_month))}
      ${stat('Outstanding customer debts', money(d.outstanding_debts), d.outstanding_debts > 0 ? 'bad' : '')}
      ${stat('Customer repayments (month)', money(d.repayments_month))}
      ${stat('Products in stock', num(d.products_in_stock))}${stat('Stock value (buying)', money(d.stock_value))}
      ${stat('Low-stock products', num(d.low_stock_count), d.low_stock_count ? 'warn' : '')}
      ${stat('Milk earnings (all weeks)', money(d.milk_earnings))}
      ${stat('Milk goods deductions', money(d.milk_goods_total))}
      ${stat('Paid to milk suppliers', money(d.milk_paid_total))}
      ${stat('Milk supplier balances owed', money(d.milk_outstanding), d.milk_outstanding > 0 ? 'warn' : '')}
    </div>
    <div class="grid cols3 mt">
      <div class="card"><h3>Daily sales (14 days)</h3><canvas class="chart" id="ch-daily"></canvas></div>
      <div class="card"><h3>Weekly sales (8 weeks)</h3><canvas class="chart" id="ch-weekly"></canvas></div>
      <div class="card"><h3>Monthly sales (6 months)</h3><canvas class="chart" id="ch-monthly"></canvas></div>
    </div>
    <div class="grid cols2">
      <div class="card"><h3>Recent sales</h3><div class="table-wrap"><table><tr><th>Receipt</th><th>Customer</th><th>Total</th><th>Balance</th></tr>
        ${d.recent_sales.map((s) => `<tr><td><a href="#/receipts" data-receipt="${s.id}">${esc(s.receipt_number)}</a><br><span class="muted">${esc(s.created_at)}</span></td>
        <td>${esc(s.customer_name || 'Walk-in')}</td><td>${money(s.total)}</td><td>${money(s.balance)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No sales yet.</td></tr>'}</table></div></div>
      <div class="card"><h3>⚠ Low-stock alerts</h3><div class="table-wrap"><table><tr><th>Product</th><th>Stock</th><th>Minimum</th></tr>
        ${d.low_stock.map((p) => `<tr><td>${esc(p.name)}</td><td><span class="badge ${p.quantity <= 0 ? 'red' : 'amber'}">${num(p.quantity)} ${esc(p.unit)}</span></td><td>${num(p.min_stock)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">All products are above minimum stock. 🎉</td></tr>'}</table></div></div>
      <div class="card"><h3>Top-selling products</h3><div class="table-wrap"><table><tr><th>Product</th><th>Qty sold</th><th>Amount</th></tr>
        ${d.top_products.map((p) => `<tr><td>${esc(p.name)}</td><td>${num(p.qty)}</td><td>${money(p.total)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No sales yet.</td></tr>'}</table></div></div>
      <div class="card"><h3>Debtors (biggest first)</h3><div class="table-wrap"><table><tr><th>Customer</th><th>Account</th><th>Balance</th><th>Status</th></tr>
        ${d.debtors.map((a) => `<tr><td>${esc(a.customer_name)}<br><span class="muted">${esc(a.customer_phone || '')}</span></td><td>${esc(a.account_number)}</td><td>${money(a.balance)}</td><td>${statusBadge(a.status)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No outstanding debts.</td></tr>'}</table></div></div>
      <div class="card"><h3>Recent repayments</h3><div class="table-wrap"><table><tr><th>Customer</th><th>Method</th><th>Amount</th><th>When</th></tr>
        ${d.recent_repayments.map((r) => `<tr><td>${esc(r.customer_name)}<br><span class="muted">${esc(r.account_number)}</span></td><td>${esc(r.method)} ${esc(r.mpesa_code || '')}</td><td>${money(r.amount)}</td><td>${esc(r.created_at)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No repayments yet.</td></tr>'}</table></div></div>
      <div class="card"><h3>Milk supplier balances</h3><div class="table-wrap"><table><tr><th>Supplier</th><th>Week</th><th>Earnings</th><th>Balance owed</th></tr>
        ${d.milk_balances.map((w) => `<tr><td>${esc(w.supplier_name)}</td><td>${esc(w.week_start)}</td><td>${money(w.earnings)}</td><td>${money(w.balance)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No unpaid milk balances.</td></tr>'}</table></div>
        <h3 class="mt">Recent milk deliveries</h3><div class="table-wrap"><table><tr><th>Supplier</th><th>Date</th><th>Cups</th></tr>
        ${d.recent_milk.map((m) => `<tr><td>${esc(m.supplier_name)}</td><td>${esc(m.delivery_date)}</td><td>${num(m.cups)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No deliveries recorded yet.</td></tr>'}</table></div></div>
      <div class="card"><h3>Administrator activity</h3><div class="table-wrap"><table><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr>
        ${d.recent_activity.map((a) => `<tr><td>${esc(a.created_at)}</td><td>${esc(a.admin_name || '')}</td><td>${esc(a.action)}</td><td>${esc(a.details || '')}</td></tr>`).join('')}</table></div></div>
    </div>`;
  drawChart($('#ch-daily', el), d.charts.daily);
  drawChart($('#ch-weekly', el), d.charts.weekly, '#0d5c2e');
  drawChart($('#ch-monthly', el), d.charts.monthly, '#31373d');
  $$('[data-receipt]', el).forEach((a) => a.onclick = (e) => { e.preventDefault(); showReceipt(Number(a.dataset.receipt)); });
}

// ---------- Receipt view (shared) ----------
async function showReceipt(saleId) {
  const s = await api(`/api/sales/${saleId}`);
  const logo = SETTINGS.logo_url ? `<img src="${esc(SETTINGS.logo_url)}" alt="">` : 'E';
  const payLines = s.payments.map((p) => `<div class="spread"><span>${p.method === 'mpesa' ? 'M-PESA' : 'Cash'}${p.mpesa_code ? ' · ' + esc(p.mpesa_code) : ''}${p.status === 'REVERSED' ? ' (REVERSED)' : ''}</span><span>${money(p.amount)}</span></div>`).join('');
  const text = `${SETTINGS.shop_name || 'EBENEZER SHOP'} receipt ${s.receipt_number}\nTotal: ${money(s.total)}\nPaid: ${money(s.amount_paid)}\nBalance: ${money(s.balance)}\n${SETTINGS.receipt_footer || ''}`;
  const waPhone = String(s.customer_phone || '').replace(/\D/g, '').replace(/^0/, '254');
  const m = openModal(`<div class="receipt" id="receipt-print">
    <div class="r-head"><div class="logo">${logo}</div><h2>${esc(SETTINGS.shop_name || 'EBENEZER SHOP')}</h2>
    <div class="muted">${esc(SETTINGS.shop_location || '')}${SETTINGS.shop_phone ? ' · ' + esc(SETTINGS.shop_phone) : ''}</div>
    <div><strong>Receipt ${esc(s.receipt_number)}</strong></div><div class="muted">${esc(s.created_at)} (Africa/Nairobi)</div>
    ${s.status === 'REVERSED' ? '<div class="badge red">REVERSED</div>' : ''}</div>
    <div class="spread"><span>Customer</span><strong>${esc(s.customer_name || 'Walk-in customer')}</strong></div>
    ${s.customer_phone ? `<div class="spread"><span>Phone</span><span>${esc(s.customer_phone)}</span></div>` : ''}
    <div class="spread"><span>Served by</span><span>${esc(s.admin_name)}</span></div>
    <table class="mt"><tr><th>Item</th><th>Qty</th><th>Price</th><th class="right">Amount</th></tr>
    ${s.items.map((i) => `<tr><td>${esc(i.name_snapshot)}${i.barcode_snapshot ? `<br><span class="muted">${esc(i.barcode_snapshot)}</span>` : ''}</td>
      <td>${num(i.quantity)}</td><td>${money(i.unit_price)}</td><td class="right">${money(i.line_total)}</td></tr>`).join('')}</table>
    <div class="r-total">
      <div class="spread"><span>Subtotal</span><span>${money(s.subtotal)}</span></div>
      ${s.discount > 0 ? `<div class="spread"><span>Discount</span><span>-${money(s.discount)}</span></div>` : ''}
      <div class="spread"><strong>GRAND TOTAL</strong><strong>${money(s.total)}</strong></div>
      ${payLines}
      <div class="spread"><span>Amount paid</span><span>${money(s.amount_paid)}</span></div>
      <div class="spread"><strong>Outstanding balance</strong><strong>${money(s.balance)}</strong></div>
      ${s.credit_account ? `<div class="spread"><span>Credit account</span><span>${esc(s.credit_account.account_number)}</span></div>` : ''}
    </div>
    <p class="thanks">${esc(SETTINGS.receipt_footer || 'Thank you!')}</p></div>
    <div class="flex mt no-print" style="justify-content:center">
      <button class="btn" id="rc-print">🖨 Print / Save PDF</button>
      <a class="btn secondary" target="_blank" rel="noopener" href="https://wa.me/${waPhone}?text=${encodeURIComponent(text)}">Share on WhatsApp</a>
      <button class="btn secondary" onclick="closeModal()">Close</button></div>`);
  $('#rc-print', m).onclick = () => window.print();
}

// ---------- POS ----------
let posCart = [], posIdempotencyKey = null;
async function pagePOS(el) {
  posCart = []; posIdempotencyKey = 'sale-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  const customers = await api('/api/customers').catch(() => []);
  el.innerHTML = pageHead('New Sale / POS', 'Scan the existing barcode on the product, or search by name. Scanning the same product again increases its quantity.') + `
  <div class="pos-grid"><div>
    <div class="scan-box"><label>📷 Scan barcode (or type it and press Enter)</label>
      <div class="flex"><input id="pos-barcode" placeholder="Barcode…" autocomplete="off" style="flex:2">
      <button class="btn secondary" id="pos-camera">Use camera</button></div>
      <div id="pos-camera-box" class="mt"></div>
      <label class="mt">Or search product by name / barcode</label>
      <input id="pos-search" placeholder="Start typing product name…" autocomplete="off">
      <div id="pos-results" class="mt"></div></div>
    <div class="card"><h3>Items in this sale</h3><div class="table-wrap"><table>
      <tr><th>Product</th><th>Stock</th><th>Qty</th><th>Unit price</th><th>Subtotal</th><th></th></tr>
      <tbody id="pos-lines"></tbody></table></div>
      <p class="muted" id="pos-empty">No items yet — scan or search above.</p></div>
  </div>
  <div class="card"><h3>Customer & payment</h3>
    <div class="form-grid">
      <div><label>Customer (existing)</label><select id="pos-customer"><option value="">Walk-in / new customer</option>
        ${customers.map((c) => `<option value="${c.id}" data-name="${esc(c.name)}" data-phone="${esc(c.phone || '')}">${esc(c.name)} ${esc(c.phone || '')}</option>`).join('')}</select></div>
      <div><label>Customer name</label><input id="pos-cust-name" placeholder="Name (needed for credit)"></div>
      <div><label>Customer phone</label><input id="pos-cust-phone" placeholder="07…"></div>
      <div><label>Discount (${esc(SETTINGS.currency || 'KSh')})</label><input id="pos-discount" type="number" min="0" step="0.01" value="0"></div>
      <div><label>Cash paid</label><input id="pos-cash" type="number" min="0" step="0.01" value="0"></div>
      <div><label>M-PESA paid</label><input id="pos-mpesa" type="number" min="0" step="0.01" value="0"></div>
      <div><label>M-PESA code</label><input id="pos-mpesa-code" placeholder="e.g. QK12ABC345"></div>
      <div><label>M-PESA phone</label><input id="pos-mpesa-phone" placeholder="07…"></div>
    </div>
    <p class="muted mt">Send prompt below, or record M-PESA manually from the confirmation message — the system does not verify it with Safaricom.</p>
    <hr class="mt mb">
    <div class="spread"><span>Total quantity</span><strong id="pos-qty">0</strong></div>
    <div class="spread"><span>Subtotal</span><span id="pos-subtotal">${money(0)}</span></div>
    <div class="spread"><span>GRAND TOTAL</span><span class="pos-total" id="pos-total">${money(0)}</span></div>
    <div class="spread"><span>Amount paid (cash + M-PESA)</span><strong id="pos-paid">${money(0)}</strong></div>
    <div class="spread"><span>Remaining balance (credit)</span><strong id="pos-balance">${money(0)}</strong></div>
    <div class="flex mt">
      <button class="btn secondary small" data-pay="cash">Pay full cash</button>
      <button class="btn secondary small" data-pay="mpesa">Pay full M-PESA</button>
      <button class="btn secondary small" data-pay="credit">Full credit</button></div>
    <button class="btn secondary mt" id="pos-prompt" style="width:100%;justify-content:center;padding:12px">📲 Send M-PESA prompt for M-PESA amount</button><div id="pos-prompt-status" class="mt"></div>
    <button class="btn mt" id="pos-complete" style="width:100%;justify-content:center;padding:14px;font-size:16px">✅ Complete sale & print receipt</button>
  </div></div>`;

  const totals = () => {
    const subtotal = posCart.reduce((s, l) => s + l.quantity * l.selling_price, 0);
    const discount = Number($('#pos-discount', el).value || 0);
    const total = Math.max(0, subtotal - discount);
    const paid = Number($('#pos-cash', el).value || 0) + Number($('#pos-mpesa', el).value || 0);
    return { subtotal, discount, total, paid, balance: total - paid,
      qty: posCart.reduce((s, l) => s + l.quantity, 0) };
  };
  const renderCart = () => {
    $('#pos-lines', el).innerHTML = posCart.map((l, i) => `<tr>
      <td><strong>${esc(l.name)}</strong><br><span class="muted">${esc(l.barcode || '')}</span></td>
      <td>${num(l.stock)} ${esc(l.unit)}</td>
      <td><input class="qty-input" type="number" min="0.01" step="any" value="${l.quantity}" data-qty="${i}"></td>
      <td>${money(l.selling_price)}</td><td>${money(l.quantity * l.selling_price)}</td>
      <td><button class="btn danger small" data-remove="${i}">Remove</button></td></tr>`).join('');
    $('#pos-empty', el).style.display = posCart.length ? 'none' : '';
    const t = totals();
    $('#pos-qty', el).textContent = num(t.qty);
    $('#pos-subtotal', el).textContent = money(t.subtotal);
    $('#pos-total', el).textContent = money(t.total);
    $('#pos-paid', el).textContent = money(t.paid);
    $('#pos-balance', el).textContent = money(t.balance);
    $$('[data-qty]', el).forEach((inp) => inp.onchange = () => {
      const v = Number(inp.value); if (v > 0) posCart[Number(inp.dataset.qty)].quantity = v; renderCart();
    });
    $$('[data-remove]', el).forEach((btn) => btn.onclick = () => { posCart.splice(Number(btn.dataset.remove), 1); renderCart(); });
  };
  const addProduct = (p) => {
    const existing = posCart.find((l) => l.product_id === p.id);
    if (existing) existing.quantity += 1;
    else posCart.push({ product_id: p.id, name: p.name, barcode: p.barcode, selling_price: p.selling_price, stock: p.quantity, unit: p.unit, quantity: 1 });
    renderCart(); toast(`${p.name} added — ${money(p.selling_price)} · stock ${num(p.quantity)} ${p.unit}`);
  };
  const barcodeInput = $('#pos-barcode', el);
  barcodeInput.focus();
  barcodeInput.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = barcodeInput.value.trim(); if (!code) return;
    try { addProduct(await api('/api/products/barcode/' + encodeURIComponent(code))); barcodeInput.value = ''; }
    catch (err) { toast(err.message, true); }
    barcodeInput.focus();
  });
  let searchTimer;
  $('#pos-search', el).addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      const q = e.target.value.trim();
      if (!q) { $('#pos-results', el).innerHTML = ''; return; }
      const rows = await api('/api/products?search=' + encodeURIComponent(q));
      $('#pos-results', el).innerHTML = rows.slice(0, 10).map((p) =>
        `<div class="spread" style="padding:7px 0;border-bottom:1px solid var(--border)">
          <span><strong>${esc(p.name)}</strong> <span class="muted">${esc(p.barcode || '')} · stock ${num(p.quantity)} ${esc(p.unit)}</span></span>
          <span>${money(p.selling_price)} <button class="btn small" data-add="${p.id}">Add</button></span></div>`).join('')
        || '<p class="muted">No product found.</p>';
      $$('[data-add]', el).forEach((btn) => btn.onclick = () => addProduct(rows.find((p) => p.id === Number(btn.dataset.add))));
    }, 250);
  });
  $('#pos-camera', el).onclick = async () => {
    const box = $('#pos-camera-box', el);
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices) {
      box.innerHTML = '<div class="alert">Camera barcode scanning is not supported in this browser. Use a USB/Bluetooth scanner or type the barcode.</div>'; return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      box.innerHTML = '<video id="pos-video" autoplay playsinline style="width:100%;border-radius:10px;filter:brightness(1.25) contrast(1.1)"></video><div class="flex mt"><button class="btn secondary small" id="pos-cam-torch">🔦 Torch ON (night)</button><button class="btn secondary small" id="pos-cam-stop">Stop camera</button></div><p class="muted mt">Night scanning: torch turns on automatically if phone supports it.</p>';
      const video = $('#pos-video', el); video.srcObject = stream;
      const detector = new BarcodeDetector();
      const track = stream.getVideoTracks()[0];
      let torchOn = false;
      const setTorch = async (on) => { try { await track.applyConstraints({ advanced: [{ torch: on }] }); torchOn = on; const b = $('#pos-cam-torch', el); if (b) b.textContent = on ? '🔦 Torch OFF' : '🔦 Torch ON (night)'; return true; } catch (_) { return false; } };
      await setTorch(true);
      const torchBtn = $('#pos-cam-torch', el);
      if (torchBtn) torchBtn.onclick = async () => { if (!(await setTorch(!torchOn))) toast('Torch not supported on this phone/browser — use shop light or type barcode.', true); };
      let stopped = false;
      $('#pos-cam-stop', el).onclick = () => { stopped = true; stream.getTracks().forEach((t) => t.stop()); box.innerHTML = ''; };
      const scan = async () => {
        if (stopped) return;
        try {
          const codes = await detector.detect(video);
          if (codes.length) {
            const code = codes[0].rawValue;
            try { addProduct(await api('/api/products/barcode/' + encodeURIComponent(code))); } catch (err) { toast(err.message, true); }
            await new Promise((r) => setTimeout(r, 1200));
          }
        } catch (_) { /* keep scanning */ }
        requestAnimationFrame(scan);
      };
      scan();
    } catch (_) { box.innerHTML = '<div class="alert error">Could not open the camera. Allow camera permission or type the barcode.</div>'; }
  };
  $('#pos-customer', el).onchange = (e) => {
    const opt = e.target.selectedOptions[0];
    if (opt && opt.value) { $('#pos-cust-name', el).value = opt.dataset.name; $('#pos-cust-phone', el).value = opt.dataset.phone; }
  };
  ['pos-discount', 'pos-cash', 'pos-mpesa'].forEach((id) => $('#' + id, el).addEventListener('input', renderCart));
  $$('[data-pay]', el).forEach((btn) => btn.onclick = () => {
    const t = totals();
    $('#pos-cash', el).value = btn.dataset.pay === 'cash' ? t.total : 0;
    $('#pos-mpesa', el).value = btn.dataset.pay === 'mpesa' ? t.total : 0;
    renderCart();
  });
  $('#pos-prompt', el).onclick = async (e) => {
    const amt = Number($('#pos-mpesa', el).value || 0) || Math.round(totals().total);
    const phone = $('#pos-mpesa-phone', el).value.trim() || $('#pos-cust-phone', el).value.trim();
    e.target.disabled = true;
    try {
      const p = await sendMpesaPromptAndWait(phone, Math.round(amt), 'SALE', 'Goods', $('#pos-prompt-status', el));
      $('#pos-mpesa', el).value = p.amount; $('#pos-mpesa-code', el).value = p.receipt || ''; $('#pos-mpesa-phone', el).value = phone;
      renderCart(); toast('M-PESA confirmed — now Complete sale.');
    } catch (err) { $('#pos-prompt-status', el).innerHTML = `<div class="alert error">${esc(err.message)}</div>`; }
    e.target.disabled = false;
  };
  $('#pos-complete', el).onclick = async (e) => {
    if (!posCart.length) return toast('Add at least one product first.', true);
    const t = totals();
    if (t.balance > 0.009 && !$('#pos-cust-name', el).value.trim() && !$('#pos-customer', el).value)
      return toast('This sale has a credit balance — enter the customer name first.', true);
    if (!(await confirmAction(`Complete sale of ${money(t.total)}? Paid ${money(t.paid)}, credit balance ${money(Math.max(0, t.balance))}. Stock will be deducted.`))) return;
    e.target.disabled = true;
    try {
      const payments = [];
      const cash = Number($('#pos-cash', el).value || 0), mpesa = Number($('#pos-mpesa', el).value || 0);
      if (cash > 0) payments.push({ method: 'cash', amount: cash });
      if (mpesa > 0) payments.push({ method: 'mpesa', amount: mpesa, mpesa_code: $('#pos-mpesa-code', el).value, phone: $('#pos-mpesa-phone', el).value || $('#pos-cust-phone', el).value });
      const data = await api('/api/sales', { method: 'POST', body: {
        idempotency_key: posIdempotencyKey,
        customer_id: $('#pos-customer', el).value || null,
        customer_name: $('#pos-cust-name', el).value, customer_phone: $('#pos-cust-phone', el).value,
        items: posCart.map((l) => ({ product_id: l.product_id, quantity: l.quantity })),
        discount: t.discount, payments } });
      toast(`Sale saved: ${data.sale.receipt_number}`);
      await showReceipt(data.sale.id);
      pagePOS(el);
    } catch (err) { toast(err.message, true); e.target.disabled = false; }
  };
  renderCart();
}

// ---------- Products ----------
async function pageProducts(el) {
  const [products, categories] = await Promise.all([api('/api/products?include_inactive=1'), api('/api/categories')]);
  el.innerHTML = pageHead('Products & Prices', 'Register the EXISTING barcode printed on each product — the system never generates new barcodes.') + `
    <div class="toolbar"><div class="grow"><label>Search name or barcode</label><input id="pr-search" placeholder="Search…"></div>
      <div style="flex:0"><button class="btn" id="pr-add">➕ Add product</button></div>
      <div style="flex:0"><button class="btn secondary" id="pr-cats">Categories</button></div></div>
    <div class="card"><div class="table-wrap"><table><tr><th>Product</th><th>Barcode</th><th>Category</th><th>Buying</th><th>Selling</th><th>Stock</th><th>Min</th><th>Status</th><th></th></tr>
    <tbody id="pr-rows"></tbody></table></div></div>`;
  const render = (rows) => {
    $('#pr-rows', el).innerHTML = rows.map((p) => `<tr>
      <td><strong>${esc(p.name)}</strong></td><td>${esc(p.barcode || '—')}</td><td>${esc(p.category_name || '—')}</td>
      <td>${money(p.buying_price)}</td><td><strong>${money(p.selling_price)}</strong></td>
      <td><span class="badge ${p.quantity <= 0 ? 'red' : p.quantity <= p.min_stock ? 'amber' : ''}">${num(p.quantity)} ${esc(p.unit)}</span></td>
      <td>${num(p.min_stock)}</td><td>${p.active ? statusBadge('ACTIVE') : statusBadge('INACTIVE')}</td>
      <td class="flex"><button class="btn secondary small" data-edit="${p.id}">Edit</button>
      <button class="btn secondary small" data-toggle="${p.id}">${p.active ? 'Deactivate' : 'Activate'}</button></td></tr>`).join('')
      || '<tr><td colspan="9" class="muted">No products yet. Click “Add product”.</td></tr>';
    $$('[data-edit]', el).forEach((b) => b.onclick = () => productForm(products.find((p) => p.id === Number(b.dataset.edit)), categories, () => pageProducts(el)));
    $$('[data-toggle]', el).forEach((b) => b.onclick = async () => {
      const p = products.find((x) => x.id === Number(b.dataset.toggle));
      await api(`/api/products/${p.id}`, { method: 'PUT', body: { active: !p.active } });
      toast(p.active ? 'Product deactivated.' : 'Product activated.'); pageProducts(el);
    });
  };
  render(products);
  $('#pr-search', el).addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    render(products.filter((p) => p.name.toLowerCase().includes(q) || String(p.barcode || '').includes(q)));
  });
  $('#pr-add', el).onclick = () => productForm(null, categories, () => pageProducts(el));
  $('#pr-cats', el).onclick = () => {
    const m = openModal(`<h3>Product categories</h3>
      <div class="flex mb"><input id="cat-name" placeholder="New category name" style="flex:2"><button class="btn" id="cat-add">Add</button></div>
      ${categories.map((c) => `<div class="spread" style="padding:7px 0;border-bottom:1px solid var(--border)"><span>${esc(c.name)}</span>
        <span class="flex"><button class="btn secondary small" data-cat-edit="${c.id}">Rename</button>
        <button class="btn danger small" data-cat-del="${c.id}">Delete</button></span></div>`).join('') || '<p class="muted">No categories yet.</p>'}
      <button class="btn secondary mt" onclick="closeModal()">Close</button>`);
    $('#cat-add', m).onclick = async () => {
      try { await api('/api/categories', { method: 'POST', body: { name: $('#cat-name', m).value } }); closeModal(); pageProducts(el); }
      catch (e) { toast(e.message, true); }
    };
    $$('[data-cat-edit]', m).forEach((b) => b.onclick = async () => {
      const c = categories.find((x) => x.id === Number(b.dataset.catEdit));
      const name = prompt('New name for category:', c.name); if (!name) return;
      try { await api(`/api/categories/${c.id}`, { method: 'PUT', body: { name } }); closeModal(); pageProducts(el); } catch (e) { toast(e.message, true); }
    });
    $$('[data-cat-del]', m).forEach((b) => b.onclick = async () => {
      if (!(await confirmAction('Delete this category? Products keep existing, just without a category.'))) return;
      await api(`/api/categories/${b.dataset.catDel}`, { method: 'DELETE' }); closeModal(); pageProducts(el);
    });
  };
}
function productForm(p, categories, done) {
  const m = openModal(`<h3>${p ? 'Edit product' : 'Add product'}</h3>
    <div class="form-grid">
      <div class="full"><label>Product name *</label><input id="pf-name" value="${esc(p ? p.name : '')}"></div>
      <div><label>Existing barcode (scan or type)</label><input id="pf-barcode" value="${esc(p ? p.barcode || '' : '')}" placeholder="Barcode already on the product"></div>
      <div><label>Category</label><select id="pf-cat"><option value="">No category</option>
        ${categories.map((c) => `<option value="${c.id}" ${p && p.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div><label>Buying price (${esc(SETTINGS.currency || 'KSh')})</label><input id="pf-buy" type="number" min="0" step="0.01" value="${p ? p.buying_price : 0}"></div>
      <div><label>Selling price (${esc(SETTINGS.currency || 'KSh')})</label><input id="pf-sell" type="number" min="0" step="0.01" value="${p ? p.selling_price : 0}"></div>
      ${p ? '' : '<div><label>Opening quantity</label><input id="pf-qty" type="number" min="0" step="any" value="0"></div>'}
      <div><label>Minimum stock (low-stock alert)</label><input id="pf-min" type="number" min="0" step="any" value="${p ? p.min_stock : (SETTINGS.low_stock_threshold || 5)}"></div>
      <div><label>Unit</label><input id="pf-unit" value="${esc(p ? p.unit : 'pcs')}" placeholder="pcs, kg, litres…"></div>
    </div>
    ${p ? '<p class="muted mt">To change quantity, use Stock Management so every movement is recorded.</p>' : ''}
    <div class="flex mt"><button class="btn" id="pf-save">${p ? 'Save changes' : 'Add product'}</button>
    <button class="btn secondary" onclick="closeModal()">Cancel</button></div>`);
  $('#pf-barcode', m).focus();
  $('#pf-save', m).onclick = async () => {
    const body = { name: $('#pf-name', m).value, barcode: $('#pf-barcode', m).value,
      category_id: $('#pf-cat', m).value || null, buying_price: Number($('#pf-buy', m).value),
      selling_price: Number($('#pf-sell', m).value), min_stock: Number($('#pf-min', m).value), unit: $('#pf-unit', m).value };
    if (!p) body.quantity = Number($('#pf-qty', m).value);
    try {
      if (p) await api(`/api/products/${p.id}`, { method: 'PUT', body });
      else await api('/api/products', { method: 'POST', body });
      closeModal(); toast('Product saved.'); done();
    } catch (e) { toast(e.message, true); }
  };
}

// ---------- Stock ----------
async function pageStock(el) {
  const [products, movements] = await Promise.all([api('/api/products'), api('/api/stock/movements')]);
  const low = products.filter((p) => p.quantity <= p.min_stock);
  el.innerHTML = pageHead('Stock Management', 'Every stock change is recorded: received, sold, milk goods, damaged/expired, adjustments.') + `
    ${low.length ? `<div class="alert">⚠ ${low.length} product(s) at or below minimum stock: ${low.map((p) => esc(p.name)).join(', ')}</div>` : ''}
    <div class="card"><h3>Receive stock / adjust / damaged / expired</h3>
      <div class="form-grid">
        <div><label>Product</label><select id="st-product">${products.map((p) => `<option value="${p.id}">${esc(p.name)} — stock ${num(p.quantity)} ${esc(p.unit)}</option>`).join('')}</select></div>
        <div><label>Type</label><select id="st-type">
          <option value="RECEIVED">New stock received (+)</option>
          <option value="DAMAGED">Damaged (−)</option><option value="EXPIRED">Expired (−)</option>
          <option value="ADJUSTMENT">Adjustment (use + or − quantity)</option></select></div>
        <div><label>Quantity</label><input id="st-qty" type="number" step="any" placeholder="e.g. 20"></div>
        <div><label>Note</label><input id="st-note" placeholder="Supplier, reason…"></div>
      </div>
      <button class="btn mt" id="st-save">Save stock movement</button></div>
    <div class="card"><h3>Current stock</h3><div class="table-wrap"><table><tr><th>Product</th><th>Barcode</th><th>Stock</th><th>Min</th><th>Selling price</th><th>Stock value (selling)</th></tr>
      ${products.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.barcode || '—')}</td>
        <td><span class="badge ${p.quantity <= 0 ? 'red' : p.quantity <= p.min_stock ? 'amber' : ''}">${num(p.quantity)} ${esc(p.unit)}</span></td>
        <td>${num(p.min_stock)}</td><td>${money(p.selling_price)}</td><td>${money(p.quantity * p.selling_price)}</td></tr>`).join('')}</table></div></div>
    <div class="card"><div class="spread"><h3>Stock movement history</h3>
      <span class="flex"><input type="date" id="st-from" style="width:auto"><input type="date" id="st-to" style="width:auto">
      <button class="btn secondary small" id="st-filter">Filter</button>
      <button class="btn secondary small" id="st-csv">Export CSV</button></span></div>
      <div class="table-wrap"><table><tr><th>When</th><th>Product</th><th>Barcode</th><th>Change</th><th>Previous</th><th>New</th><th>Type</th><th>Admin</th><th>Note</th></tr>
      <tbody id="st-rows"></tbody></table></div></div>`;
  let current = movements;
  const renderMoves = (rows) => {
    current = rows;
    $('#st-rows', el).innerHTML = rows.map((m) => `<tr><td>${esc(m.created_at)}</td><td>${esc(m.product_name)}</td>
      <td>${esc(m.barcode || '—')}</td><td><strong>${m.quantity_change > 0 ? '+' : ''}${num(m.quantity_change)}</strong></td>
      <td>${num(m.previous_stock)}</td><td>${num(m.new_stock)}</td><td><span class="badge grey">${esc(m.type)}</span></td>
      <td>${esc(m.admin_name || '')}</td><td>${esc(m.note || '')}</td></tr>`).join('')
      || '<tr><td colspan="9" class="muted">No movements yet.</td></tr>';
  };
  renderMoves(movements);
  $('#st-save', el).onclick = async () => {
    try {
      await api('/api/stock/adjust', { method: 'POST', body: { product_id: Number($('#st-product', el).value),
        type: $('#st-type', el).value, quantity: Number($('#st-qty', el).value), note: $('#st-note', el).value } });
      toast('Stock updated and movement recorded.'); pageStock(el);
    } catch (e) { toast(e.message, true); }
  };
  $('#st-filter', el).onclick = async () => {
    const q = new URLSearchParams();
    if ($('#st-from', el).value) q.set('from', $('#st-from', el).value);
    if ($('#st-to', el).value) q.set('to', $('#st-to', el).value);
    renderMoves(await api('/api/stock/movements?' + q));
  };
  $('#st-csv', el).onclick = () => downloadCSV('stock-movements.csv',
    [['When','Product','Barcode','Change','Previous','New','Type','Admin','Note'],
     ...current.map((m) => [m.created_at, m.product_name, m.barcode, m.quantity_change, m.previous_stock, m.new_stock, m.type, m.admin_name, m.note])]);
}

// ---------- Sales history ----------
async function pageSales(el) {
  const users = can('users') ? await api('/api/users').catch(() => []) : [];
  el.innerHTML = pageHead('Sales History', 'Complete history. Corrections are reversals with a reason — records are never silently deleted.') + `
    <div class="toolbar">
      <div><label>From</label><input type="date" id="sa-from"></div>
      <div><label>To</label><input type="date" id="sa-to"></div>
      <div class="grow"><label>Search receipt / customer / phone</label><input id="sa-search" placeholder="Search…"></div>
      <div><label>Payment</label><select id="sa-method"><option value="">All</option><option value="cash">Cash</option>
        <option value="mpesa">M-PESA</option><option value="credit">Credit</option></select></div>
      ${users.length ? `<div><label>Administrator</label><select id="sa-admin"><option value="">All</option>
        ${users.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></div>` : ''}
      <div style="flex:0"><button class="btn" id="sa-filter">Filter</button></div>
      <div style="flex:0"><button class="btn secondary" id="sa-csv">Export CSV</button></div></div>
    <div class="card"><div class="table-wrap"><table><tr><th>Receipt</th><th>Customer</th><th>Items</th><th>Total</th><th>Paid</th><th>Balance</th><th>Payment</th><th>Admin</th><th>Status</th><th></th></tr>
    <tbody id="sa-rows"></tbody></table></div></div>`;
  let current = [];
  const load = async () => {
    const q = new URLSearchParams();
    if ($('#sa-from', el).value) q.set('from', $('#sa-from', el).value);
    if ($('#sa-to', el).value) q.set('to', $('#sa-to', el).value);
    if ($('#sa-search', el).value) q.set('search', $('#sa-search', el).value);
    if ($('#sa-method', el).value) q.set('method', $('#sa-method', el).value);
    const adminSel = $('#sa-admin', el); if (adminSel && adminSel.value) q.set('admin_id', adminSel.value);
    current = await api('/api/sales?' + q);
    $('#sa-rows', el).innerHTML = current.map((s) => `<tr>
      <td><strong>${esc(s.receipt_number)}</strong><br><span class="muted">${esc(s.created_at)}</span></td>
      <td>${esc(s.customer_name || 'Walk-in')}<br><span class="muted">${esc(s.customer_phone || '')}</span></td>
      <td>${s.items.map((i) => `${num(i.quantity)} × ${esc(i.name_snapshot)}`).join('<br>')}</td>
      <td>${money(s.total)}</td><td>${money(s.amount_paid)}</td><td>${money(s.balance)}</td>
      <td>${s.payments.map((p) => `${p.method === 'mpesa' ? 'M-PESA' : 'Cash'} ${money(p.amount)}${p.mpesa_code ? ' (' + esc(p.mpesa_code) + ')' : ''}`).join('<br>')}${s.credit_amount > 0 ? `<br>Credit ${money(s.credit_amount)}` : ''}</td>
      <td>${esc(s.admin_name)}</td><td>${statusBadge(s.status)}</td>
      <td class="flex"><button class="btn secondary small" data-view="${s.id}">Receipt</button>
      ${s.status === 'COMPLETED' && can('reverse_sale') ? `<button class="btn danger small" data-reverse="${s.id}">Reverse</button>` : ''}</td></tr>`).join('')
      || '<tr><td colspan="10" class="muted">No sales match.</td></tr>';
    $$('[data-view]', el).forEach((b) => b.onclick = () => showReceipt(Number(b.dataset.view)));
    $$('[data-reverse]', el).forEach((b) => b.onclick = async () => {
      const reason = prompt('Reason for reversing this sale (kept in history, stock will be restored):');
      if (!reason) return;
      try { await api(`/api/sales/${b.dataset.reverse}/reverse`, { method: 'POST', body: { reason } });
        toast('Sale reversed and stock restored.'); load(); } catch (e) { toast(e.message, true); }
    });
  };
  $('#sa-filter', el).onclick = load;
  $('#sa-csv', el).onclick = () => downloadCSV('sales-history.csv',
    [['Receipt','Date','Customer','Phone','Items','Total','Paid','Balance','Admin','Status'],
     ...current.map((s) => [s.receipt_number, s.created_at, s.customer_name, s.customer_phone,
       s.items.map((i) => `${i.quantity} x ${i.name_snapshot}`).join('; '), s.total, s.amount_paid, s.balance, s.admin_name, s.status])]);
  load();
}

// ---------- Debtors & credit ----------
async function pageDebtors(el) {
  el.innerHTML = pageHead('Debtors & Credit Accounts', 'When an account is fully PAID it stays in history forever. The next credit sale creates a brand-new account with a new number.') + `
    <div class="toolbar"><div class="grow"><label>Search customer / phone / account</label><input id="de-search" placeholder="Search…"></div>
      <div><label>Status</label><select id="de-status"><option value="">All</option><option>OPEN</option>
      <option>PARTIALLY PAID</option><option>PAID</option><option>OVERDUE</option></select></div>
      <div style="flex:0"><button class="btn" id="de-filter">Filter</button></div></div>
    <div id="de-summary"></div>
    <div class="card"><div class="table-wrap"><table><tr><th>Customer</th><th>Account</th><th>Opened</th><th>Due</th><th>Borrowed</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr>
    <tbody id="de-rows"></tbody></table></div></div>`;
  const load = async () => {
    const q = new URLSearchParams();
    if ($('#de-search', el).value) q.set('search', $('#de-search', el).value);
    if ($('#de-status', el).value) q.set('status', $('#de-status', el).value);
    const rows = await api('/api/credit-accounts?' + q);
    const outstanding = rows.filter((a) => a.status !== 'PAID').reduce((s, a) => s + a.balance, 0);
    $('#de-summary', el).innerHTML = `<div class="grid cols3 mb">
      <div class="stat bad"><div class="label">Outstanding (shown)</div><div class="value">${money(outstanding)}</div></div>
      <div class="stat warn"><div class="label">Open / partial / overdue</div><div class="value">${rows.filter((a) => a.status !== 'PAID').length}</div></div>
      <div class="stat"><div class="label">Paid accounts (history)</div><div class="value">${rows.filter((a) => a.status === 'PAID').length}</div></div></div>`;
    $('#de-rows', el).innerHTML = rows.map((a) => `<tr>
      <td><strong>${esc(a.customer_name)}</strong><br><span class="muted">${esc(a.customer_phone || '')}</span></td>
      <td>${esc(a.account_number)}</td><td>${esc(String(a.opened_at).slice(0, 10))}</td><td>${esc(a.due_date || '—')}</td>
      <td>${money(a.total_borrowed)}</td><td>${money(a.amount_paid)}</td><td><strong>${money(a.balance)}</strong></td>
      <td>${statusBadge(a.status)}</td>
      <td><button class="btn small" data-open="${a.id}">Open / repay</button></td></tr>`).join('')
      || '<tr><td colspan="9" class="muted">No credit accounts match.</td></tr>';
    $$('[data-open]', el).forEach((b) => b.onclick = () => creditDetail(Number(b.dataset.open), load));
  };
  $('#de-filter', el).onclick = load;
  load();
}
async function creditDetail(id, done) {
  const a = await api(`/api/credit-accounts/${id}`);
  const m = openModal(`<h3>Credit account ${esc(a.account_number)} — ${esc(a.customer_name)}</h3>
    <div class="spread"><span>Phone</span><span>${esc(a.customer_phone || '—')}</span></div>
    <div class="spread"><span>Opened</span><span>${esc(a.opened_at)}</span></div>
    <div class="spread"><span>Due date</span><span>${esc(a.due_date || '—')} ${statusBadge(a.status)}</span></div>
    <h3 class="mt">Items borrowed</h3>
    <div class="table-wrap"><table><tr><th>Item</th><th>Qty</th><th>Price</th><th>Amount</th></tr>
    ${a.items.map((i) => `<tr><td>${esc(i.name_snapshot)}</td><td>${num(i.quantity)}</td><td>${money(i.unit_price)}</td><td>${money(i.line_total)}</td></tr>`).join('')}</table></div>
    <div class="r-total mt">
      <div class="spread"><span>Principal borrowed</span><span>${money(a.principal)}</span></div>
      <div class="spread"><span>Interest (only if applied by admin)</span><span>${money(a.interest_amount)}</span></div>
      <div class="spread"><span>Total borrowed</span><strong>${money(a.total_borrowed)}</strong></div>
      <div class="spread"><span>Repayments</span><span>${money(a.amount_paid)}</span></div>
      <div class="spread"><strong>Outstanding balance</strong><strong>${money(a.balance)}</strong></div></div>
    <h3 class="mt">Repayment history</h3>
    <div class="table-wrap"><table><tr><th>Date</th><th>Method</th><th>M-PESA code</th><th>Amount</th></tr>
    ${a.repayments.map((r) => `<tr><td>${esc(r.created_at)}</td><td>${esc(r.method)}</td><td>${esc(r.mpesa_code || '—')}</td><td>${money(r.amount)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No repayments yet.</td></tr>'}</table></div>
    ${a.balance > 0 ? `<h3 class="mt">Record repayment</h3>
    <div class="form-grid">
      <div><label>Amount</label><input id="cr-amount" type="number" min="0" step="0.01" value="${a.balance}"></div>
      <div><label>Method</label><select id="cr-method"><option value="cash">Cash</option><option value="mpesa">M-PESA</option></select></div>
      <div><label>M-PESA phone</label><input id="cr-phone" placeholder="07…" value="${esc(a.customer_phone || '')}"></div>
      <div><label>M-PESA code (if M-PESA)</label><input id="cr-code" placeholder="Transaction code"></div>
      <div><label>New due date</label><div class="flex"><input type="date" id="cr-due" value="${esc(a.due_date || '')}">
        <button class="btn secondary small" id="cr-due-save">Save</button></div></div>
    </div>
    <div id="cr-prompt-status" class="mt"></div><div class="flex mt"><button class="btn secondary" id="cr-prompt">📲 Send M-PESA prompt</button><button class="btn" id="cr-pay">Record repayment</button>
    ${can('apply_interest') ? '<button class="btn secondary" id="cr-interest">Apply interest…</button>' : ''}
    <button class="btn secondary" onclick="closeModal()">Close</button></div>`
    : '<div class="alert mt" style="background:var(--green-soft);border-color:#bfe3cf;color:var(--green2)">✅ Fully paid. This account stays in history. A new credit sale will open a NEW account.</div><button class="btn secondary mt" onclick="closeModal()">Close</button>'}`, true);
  if (a.balance > 0) {
    $('#cr-prompt', m).onclick = async (e) => {
      if ($('#cr-method', m).value !== 'mpesa') $('#cr-method', m).value = 'mpesa';
      e.target.disabled = true;
      try {
        const p = await sendMpesaPromptAndWait($('#cr-phone', m).value.trim(), Math.round(Number($('#cr-amount', m).value)), a.account_number.slice(0,12), 'Debt', $('#cr-prompt-status', m));
        $('#cr-amount', m).value = p.amount; $('#cr-code', m).value = p.receipt || '';
        toast('M-PESA confirmed — now Record repayment.');
      } catch (err) { $('#cr-prompt-status', m).innerHTML = `<div class="alert error">${esc(err.message)}</div>`; }
      e.target.disabled = false;
    };
    $('#cr-pay', m).onclick = async () => {
      try {
        const updated = await api(`/api/credit-accounts/${id}/repay`, { method: 'POST', body: {
          amount: Number($('#cr-amount', m).value), method: $('#cr-method', m).value, mpesa_code: $('#cr-code', m).value } });
        toast(`Repayment recorded. Balance now ${money(updated.balance)} (${updated.status}).`);
        closeModal(); if (done) done();
      } catch (e) { toast(e.message, true); }
    };
    $('#cr-due-save', m).onclick = async () => {
      try { await api(`/api/credit-accounts/${id}/due-date`, { method: 'PUT', body: { due_date: $('#cr-due', m).value } });
        toast('Due date updated.'); closeModal(); if (done) done(); } catch (e) { toast(e.message, true); }
    };
    const intBtn = $('#cr-interest', m);
    if (intBtn) intBtn.onclick = async () => {
      const pct = prompt(`Interest percent to apply to the current balance (${money(a.balance)}). This is recorded openly — never added silently:`,
        SETTINGS.credit_interest_percent || '0');
      if (pct === null) return;
      try { const updated = await api(`/api/credit-accounts/${id}/apply-interest`, { method: 'POST', body: { percent: Number(pct) } });
        toast(`Interest applied. Balance now ${money(updated.balance)}.`); closeModal(); if (done) done(); }
      catch (e) { toast(e.message, true); }
    };
  }
}

// ---------- Customers ----------
async function pageCustomers(el) {
  el.innerHTML = pageHead('Customers', 'Customers are reused by phone number — borrowing again does not create a duplicate.') + `
    <div class="toolbar"><div class="grow"><label>Search name or phone</label><input id="cu-search" placeholder="Search…"></div>
      <div style="flex:0"><button class="btn" id="cu-add">➕ Add customer</button></div></div>
    <div class="card"><div class="table-wrap"><table><tr><th>Customer</th><th>Phone</th><th>Registered</th><th>Purchases</th><th>Total credit</th><th>Repaid</th><th>Outstanding</th><th></th></tr>
    <tbody id="cu-rows"></tbody></table></div></div>`;
  const load = async () => {
    const rows = await api('/api/customers?search=' + encodeURIComponent($('#cu-search', el).value));
    $('#cu-rows', el).innerHTML = rows.map((c) => `<tr><td><strong>${esc(c.name)}</strong></td><td>${esc(c.phone || '—')}</td>
      <td>${esc(String(c.created_at).slice(0, 10))}</td><td>${money(c.total_purchases)}</td><td>${money(c.total_credit)}</td>
      <td>${money(c.total_repayments)}</td><td><strong>${money(c.outstanding)}</strong></td>
      <td class="flex"><button class="btn small" data-view="${c.id}">History</button>
      <button class="btn secondary small" data-edit="${c.id}">Edit</button></td></tr>`).join('')
      || '<tr><td colspan="8" class="muted">No customers yet.</td></tr>';
    $$('[data-view]', el).forEach((b) => b.onclick = () => customerDetail(Number(b.dataset.view)));
    $$('[data-edit]', el).forEach((b) => b.onclick = () => customerForm(rows.find((c) => c.id === Number(b.dataset.edit)), load));
  };
  $('#cu-search', el).addEventListener('input', () => load());
  $('#cu-add', el).onclick = () => customerForm(null, load);
  load();
}
function customerForm(c, done) {
  const m = openModal(`<h3>${c ? 'Edit customer' : 'Add customer'}</h3>
    <div class="form-grid"><div class="full"><label>Full name *</label><input id="cf-name" value="${esc(c ? c.name : '')}"></div>
    <div class="full"><label>Phone number</label><input id="cf-phone" value="${esc(c ? c.phone || '' : '')}" placeholder="07…"></div></div>
    <div class="flex mt"><button class="btn" id="cf-save">Save</button><button class="btn secondary" onclick="closeModal()">Cancel</button></div>`);
  $('#cf-save', m).onclick = async () => {
    try {
      const body = { name: $('#cf-name', m).value, phone: $('#cf-phone', m).value };
      const saved = c ? await api(`/api/customers/${c.id}`, { method: 'PUT', body })
        : await api('/api/customers', { method: 'POST', body });
      toast(saved.reused ? 'That phone already exists — existing customer reused.' : 'Customer saved.');
      closeModal(); done();
    } catch (e) { toast(e.message, true); }
  };
}
async function customerDetail(id) {
  const c = await api(`/api/customers/${id}`);
  openModal(`<h3>${esc(c.name)} <span class="muted">${esc(c.phone || '')}</span></h3>
    <div class="grid cols2">
      <div class="stat"><div class="label">Total purchases</div><div class="value">${money(c.total_purchases)}</div></div>
      <div class="stat ${c.outstanding > 0 ? 'bad' : ''}"><div class="label">Outstanding</div><div class="value">${money(c.outstanding)}</div></div>
      <div class="stat"><div class="label">Total credit</div><div class="value">${money(c.total_credit)}</div></div>
      <div class="stat"><div class="label">Total repayments</div><div class="value">${money(c.total_repayments)}</div></div></div>
    <h3 class="mt">Credit accounts (old paid accounts stay here)</h3>
    <div class="table-wrap"><table><tr><th>Account</th><th>Opened</th><th>Borrowed</th><th>Paid</th><th>Balance</th><th>Status</th></tr>
    ${c.credit_accounts.map((a) => `<tr><td>${esc(a.account_number)}</td><td>${esc(String(a.opened_at).slice(0, 10))}</td>
      <td>${money(a.total_borrowed)}</td><td>${money(a.amount_paid)}</td><td>${money(a.balance)}</td><td>${statusBadge(a.status)}</td></tr>`).join('')
      || '<tr><td colspan="6" class="muted">No credit accounts.</td></tr>'}</table></div>
    <h3 class="mt">Recent purchases</h3>
    <div class="table-wrap"><table><tr><th>Receipt</th><th>Date</th><th>Total</th><th>Balance</th></tr>
    ${c.sales.map((s) => `<tr><td>${esc(s.receipt_number)}</td><td>${esc(s.created_at)}</td><td>${money(s.total)}</td><td>${money(s.balance)}</td></tr>`).join('')
      || '<tr><td colspan="4" class="muted">No purchases yet.</td></tr>'}</table></div>
    <button class="btn secondary mt" onclick="closeModal()">Close</button>`, true);
}

// ---------- Milk suppliers ----------
async function pageMilkSuppliers(el) {
  const suppliers = await api('/api/milk/suppliers');
  el.innerHTML = pageHead('Milk Suppliers', 'Each supplier has their own price per cup. Changing a rate affects new weeks only — old weeks keep their rate.') + `
    <div class="toolbar"><div style="flex:0"><button class="btn" id="ms-add">➕ Add milk supplier</button></div></div>
    <div class="card"><div class="table-wrap"><table><tr><th>Supplier</th><th>Phone</th><th>Rate / cup</th><th>Registered</th><th>Earnings</th><th>Goods taken</th><th>Paid</th><th>Balance owed</th><th>Status</th><th></th></tr>
    ${suppliers.map((s) => `<tr><td><strong>${esc(s.name)}</strong></td><td>${esc(s.phone || '—')}</td>
      <td>${money(s.rate_per_cup)}</td><td>${esc(String(s.created_at).slice(0, 10))}</td>
      <td>${money(s.total_earnings)}</td><td>${money(s.total_goods)}</td><td>${money(s.total_paid)}</td>
      <td><strong>${money(s.outstanding)}</strong></td><td>${statusBadge(s.status)}</td>
      <td class="flex"><button class="btn small" data-history="${s.id}">History</button>
      <button class="btn secondary small" data-edit="${s.id}">Edit</button></td></tr>`).join('')
      || '<tr><td colspan="10" class="muted">No milk suppliers yet. Add the first one.</td></tr>'}</table></div></div>`;
  $('#ms-add', el).onclick = () => supplierForm(null, () => pageMilkSuppliers(el));
  $$('[data-edit]', el).forEach((b) => b.onclick = () => supplierForm(suppliers.find((s) => s.id === Number(b.dataset.edit)), () => pageMilkSuppliers(el)));
  $$('[data-history]', el).forEach((b) => b.onclick = async () => {
    const s = await api(`/api/milk/suppliers/${b.dataset.history}`);
    openModal(`<h3>${esc(s.name)} — history</h3>
      <p class="muted mb">Rate history: ${s.rate_history.map((r) => `${money(r.rate)}/cup from ${esc(r.effective_from)}`).join(' · ') || '—'}</p>
      <div class="table-wrap"><table><tr><th>Week (Mon–Sun)</th><th>Rate</th><th>Cups</th><th>Earnings</th><th>Goods</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr>
      ${s.weeks.map((w) => `<tr><td>${esc(w.week_start)} → ${esc(w.week_end)}</td><td>${money(w.rate_snapshot)}</td>
        <td>${num(w.total_cups)}</td><td>${money(w.earnings)}</td><td>${money(w.goods_total)}</td><td>${money(w.paid_total)}</td>
        <td><strong>${money(w.balance)}</strong></td><td>${statusBadge(w.status)}</td>
        <td><button class="btn secondary small" data-statement="${w.id}">Statement</button></td></tr>`).join('')
        || '<tr><td colspan="9" class="muted">No weeks yet.</td></tr>'}</table></div>
      <button class="btn secondary mt" onclick="closeModal()">Close</button>`, true);
    $$('[data-statement]').forEach((btn) => btn.onclick = () => milkStatement(Number(btn.dataset.statement)));
  });
}
function supplierForm(s, done) {
  const m = openModal(`<h3>${s ? 'Edit milk supplier' : 'Add milk supplier'}</h3>
    <div class="form-grid">
      <div class="full"><label>Name *</label><input id="sf-name" value="${esc(s ? s.name : '')}"></div>
      <div><label>Phone</label><input id="sf-phone" value="${esc(s ? s.phone || '' : '')}"></div>
      <div><label>Price per cup (${esc(SETTINGS.currency || 'KSh')})</label><input id="sf-rate" type="number" min="0" step="0.01" value="${s ? s.rate_per_cup : ''}" placeholder="e.g. 18"></div>
      ${s ? `<div><label>Status</label><select id="sf-status"><option ${s.status === 'ACTIVE' ? 'selected' : ''}>ACTIVE</option><option ${s.status === 'INACTIVE' ? 'selected' : ''}>INACTIVE</option></select></div>` : ''}
    </div>
    <div class="flex mt"><button class="btn" id="sf-save">Save supplier</button>
    <button class="btn secondary" onclick="closeModal()">Cancel</button></div>`);
  $('#sf-save', m).onclick = async () => {
    const body = { name: $('#sf-name', m).value, phone: $('#sf-phone', m).value, rate_per_cup: Number($('#sf-rate', m).value) };
    if (s) body.status = $('#sf-status', m).value;
    try {
      if (s) await api(`/api/milk/suppliers/${s.id}`, { method: 'PUT', body });
      else await api('/api/milk/suppliers', { method: 'POST', body });
      closeModal(); toast('Milk supplier saved.'); done();
    } catch (e) { toast(e.message, true); }
  };
}

// ---------- Milk daily records ----------
async function pageMilkRecords(el, weekStart) {
  const start = mondayOf(weekStart || todayStr());
  const data = await api('/api/milk/weeks?week_start=' + start);
  el.innerHTML = pageHead('Milk Daily Records', `Weekly sheet Monday ${data.week_start} to Sunday ${data.week_end}. Earnings = total cups × supplier rate for that week.`) + `
    <div class="toolbar">
      <div style="flex:0"><button class="btn secondary" id="mr-prev">← Previous week</button></div>
      <div><label>Jump to week (pick any day)</label><input type="date" id="mr-date" value="${start}"></div>
      <div style="flex:0"><button class="btn secondary" id="mr-this">This week</button></div>
      <div style="flex:0"><button class="btn secondary" id="mr-next">Next week →</button></div></div>
    ${data.weeks.map((w) => `<div class="card"><div class="spread"><h3>🥛 ${esc(w.supplier_name)}
      <span class="muted">rate ${money(w.rate_snapshot)}/cup · ${statusBadge(w.status)}</span></h3>
      <span class="flex"><button class="btn secondary small" data-statement="${w.id}">🖨 Statement</button>
      <button class="btn small" data-save-week="${w.supplier_id}">Save week</button></span></div>
      <div class="table-wrap"><table><tr>${DAY_NAMES.map((d, i) => `<th>${d}<br><span class="muted">${esc(w.days[i].date.slice(5))}</span></th>`).join('')}<th>Total cups</th><th>Weekly earnings</th></tr>
      <tr>${w.days.map((d, i) => `<td><input type="number" min="0" step="any" value="${d.cups || ''}" placeholder="0"
        data-cups="${w.supplier_id}-${i}" style="min-width:74px"><div class="muted">${money(d.earnings)}</div></td>`).join('')}
      <td><strong>${num(w.total_cups)}</strong></td><td><strong>${money(w.earnings)}</strong></td></tr></table></div>
      <p class="muted mt">Goods taken this week: ${money(w.goods_total)} · Paid: ${money(w.paid_total)} · Balance owed: <strong>${money(w.balance)}</strong></p></div>`).join('')
      || '<div class="card"><p class="muted">No active milk suppliers. Add suppliers first.</p></div>'}`;
  $('#mr-prev', el).onclick = () => pageMilkRecords(el, addDays(start, -7));
  $('#mr-next', el).onclick = () => pageMilkRecords(el, addDays(start, 7));
  $('#mr-this', el).onclick = () => pageMilkRecords(el, todayStr());
  $('#mr-date', el).onchange = (e) => pageMilkRecords(el, e.target.value);
  $$('[data-statement]', el).forEach((b) => b.onclick = () => milkStatement(Number(b.dataset.statement)));
  $$('[data-save-week]', el).forEach((b) => b.onclick = async () => {
    const supplierId = Number(b.dataset.saveWeek);
    const cups = DAY_NAMES.map((_, i) => Number(($(`[data-cups="${supplierId}-${i}"]`, el) || {}).value || 0));
    try {
      const w = await api('/api/milk/weeks/save', { method: 'POST', body: { supplier_id: supplierId, week_start: start, cups } });
      toast(`${w.supplier_name}: ${num(w.total_cups)} cups = ${money(w.earnings)} saved.`);
      pageMilkRecords(el, start);
    } catch (e) { toast(e.message, true); }
  });
}
async function milkStatement(weekId) {
  const w = await api(`/api/milk/weeks/${weekId}`);
  const m = openModal(`<div class="receipt" style="max-width:560px">
    <div class="r-head"><div class="logo">E</div><h2>${esc(SETTINGS.shop_name || 'EBENEZER SHOP')}</h2>
    <div><strong>Milk supplier statement</strong></div>
    <div class="muted">Week ${esc(w.week_start)} (Mon) to ${esc(w.week_end)} (Sun)</div></div>
    <div class="spread"><span>Supplier</span><strong>${esc(w.supplier_name)}</strong></div>
    <div class="spread"><span>Phone</span><span>${esc(w.supplier_phone || '—')}</span></div>
    <div class="spread"><span>Rate per cup</span><span>${money(w.rate_snapshot)}</span></div>
    <table class="mt"><tr><th>Day</th><th>Date</th><th>Cups</th><th class="right">Earnings</th></tr>
    ${w.days.map((d, i) => `<tr><td>${DAY_NAMES[i]}</td><td>${esc(d.date)}</td><td>${num(d.cups)}</td><td class="right">${money(d.earnings)}</td></tr>`).join('')}
    <tr><td colspan="2"><strong>Total</strong></td><td><strong>${num(w.total_cups)}</strong></td><td class="right"><strong>${money(w.earnings)}</strong></td></tr></table>
    <h3 class="mt">Goods taken from shop</h3>
    <table><tr><th>Date</th><th>Item</th><th>Qty</th><th>Price</th><th class="right">Amount</th></tr>
    ${w.goods.map((g) => `<tr><td>${esc(g.date)}</td><td>${esc(g.name_snapshot)}</td><td>${num(g.quantity)}</td><td>${money(g.unit_price)}</td><td class="right">${money(g.total)}</td></tr>`).join('')
      || '<tr><td colspan="5" class="muted">No goods taken.</td></tr>'}</table>
    <h3 class="mt">Payments</h3>
    <table><tr><th>Date</th><th>Method</th><th>Reference</th><th class="right">Amount</th></tr>
    ${w.payments.map((p) => `<tr><td>${esc(String(p.created_at).slice(0, 10))}</td><td>${esc(p.method)}</td><td>${esc(p.mpesa_reference || '—')}</td><td class="right">${money(p.amount)}</td></tr>`).join('')
      || '<tr><td colspan="4" class="muted">No payments yet.</td></tr>'}</table>
    <div class="r-total">
      <div class="spread"><span>Milk earnings</span><span>${money(w.earnings)}</span></div>
      <div class="spread"><span>Less goods taken</span><span>-${money(w.goods_total)}</span></div>
      <div class="spread"><span>Less payments made</span><span>-${money(w.paid_total)}</span></div>
      <div class="spread"><strong>Remaining payable</strong><strong>${money(w.balance)}</strong></div>
      <div class="spread"><span>Status</span><span>${statusBadge(w.status)}</span></div></div>
    <p class="thanks">${esc(SETTINGS.receipt_footer || 'Thank you!')}</p></div>
    <div class="flex mt no-print" style="justify-content:center">
      <button class="btn" id="ms-print">🖨 Print / Save PDF</button>
      <button class="btn secondary" onclick="closeModal()">Close</button></div>`, true);
  $('#ms-print', m).onclick = () => window.print();
}

// ---------- Milk goods deductions ----------
async function pageMilkGoods(el) {
  const [suppliers, products, goods] = await Promise.all([
    api('/api/milk/suppliers'), api('/api/products'), api('/api/milk/goods')]);
  el.innerHTML = pageHead('Milk Goods Deductions', 'When a supplier takes shop goods, stock is deducted IMMEDIATELY (not at Sunday settlement) and never deducted twice.') + `
    <div class="card"><h3>Record goods taken by a supplier</h3>
      <div class="form-grid">
        <div><label>Milk supplier *</label><select id="mg-supplier">${suppliers.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
        <div><label>Date taken</label><input type="date" id="mg-date" value="${todayStr()}"></div>
        <div class="full"><label>Scan barcode or search product</label>
          <div class="flex"><input id="mg-barcode" placeholder="Scan / type barcode, press Enter" style="flex:2">
          <input id="mg-search" placeholder="Search product name…" style="flex:2"></div>
          <div id="mg-results" class="mt"></div></div>
        <div><label>Shop product</label><select id="mg-product"><option value="">— Custom item (not in shop list) —</option>
          ${products.map((p) => `<option value="${p.id}" data-price="${p.selling_price}" data-stock="${p.quantity}" data-unit="${esc(p.unit)}">${esc(p.name)} — ${money(p.selling_price)} · stock ${num(p.quantity)} ${esc(p.unit)}</option>`).join('')}</select></div>
        <div><label>Custom item name (if not a shop product)</label><input id="mg-custom" placeholder="e.g. Transport"></div>
        <div><label>Quantity *</label><input id="mg-qty" type="number" min="0" step="any" value="1"></div>
        <div><label>Unit price (${esc(SETTINGS.currency || 'KSh')})</label><input id="mg-price" type="number" min="0" step="0.01" value="0"></div>
      </div>
      <p class="muted mt" id="mg-stock-note"></p>
      <div class="spread mt"><span>Total to deduct from supplier earnings</span><strong class="pos-total" id="mg-total">${money(0)}</strong></div>
      <button class="btn mt" id="mg-save">Record goods & deduct stock now</button></div>
    <div class="card"><h3>Goods taken — history</h3><div class="table-wrap"><table>
      <tr><th>Date</th><th>Supplier</th><th>Item</th><th>Barcode</th><th>Qty</th><th>Unit price</th><th>Total</th><th>Admin</th></tr>
      ${goods.map((g) => `<tr><td>${esc(g.date)}</td><td>${esc(g.supplier_name)}</td><td>${esc(g.name_snapshot)}${g.is_custom ? ' <span class="badge grey">custom</span>' : ''}</td>
        <td>${esc(g.barcode_snapshot || '—')}</td><td>${num(g.quantity)}</td><td>${money(g.unit_price)}</td>
        <td>${money(g.total)}</td><td>${esc(g.admin_name || '')}</td></tr>`).join('')
        || '<tr><td colspan="8" class="muted">No goods deductions recorded yet.</td></tr>'}</table></div></div>`;
  const updateTotal = () => {
    $('#mg-total', el).textContent = money(Number($('#mg-qty', el).value || 0) * Number($('#mg-price', el).value || 0));
  };
  const selectProduct = (p) => {
    $('#mg-product', el).value = String(p.id);
    $('#mg-price', el).value = p.selling_price;
    $('#mg-stock-note', el).textContent = `${p.name}: stock ${num(p.quantity)} ${p.unit}. Taking goods will reduce it immediately.`;
    updateTotal();
  };
  $('#mg-product', el).onchange = (e) => {
    const opt = e.target.selectedOptions[0];
    if (opt && opt.value) { $('#mg-price', el).value = opt.dataset.price;
      $('#mg-stock-note', el).textContent = `Stock available: ${opt.dataset.stock} ${opt.dataset.unit}.`; }
    updateTotal();
  };
  ['mg-qty', 'mg-price'].forEach((id) => $('#' + id, el).addEventListener('input', updateTotal));
  $('#mg-barcode', el).addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return; e.preventDefault();
    try { selectProduct(await api('/api/products/barcode/' + encodeURIComponent(e.target.value.trim()))); e.target.value = ''; }
    catch (err) { toast(err.message, true); }
  });
  let timer;
  $('#mg-search', el).addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = e.target.value.trim(); if (!q) { $('#mg-results', el).innerHTML = ''; return; }
      const rows = await api('/api/products?search=' + encodeURIComponent(q));
      $('#mg-results', el).innerHTML = rows.slice(0, 8).map((p) =>
        `<div class="spread" style="padding:6px 0;border-bottom:1px solid var(--border)"><span>${esc(p.name)} <span class="muted">stock ${num(p.quantity)}</span></span>
        <span>${money(p.selling_price)} <button class="btn small" data-pick="${p.id}">Select</button></span></div>`).join('');
      $$('[data-pick]', el).forEach((b) => b.onclick = () => selectProduct(rows.find((p) => p.id === Number(b.dataset.pick))));
    }, 250);
  });
  $('#mg-save', el).onclick = async () => {
    const productId = $('#mg-product', el).value;
    const body = { supplier_id: Number($('#mg-supplier', el).value), date: $('#mg-date', el).value,
      quantity: Number($('#mg-qty', el).value), unit_price: Number($('#mg-price', el).value) };
    if (productId) body.product_id = Number(productId); else body.custom_name = $('#mg-custom', el).value;
    if (!(await confirmAction(`Record ${body.quantity} × item = ${$('#mg-total', el).textContent}? Shop stock will be reduced now.`))) return;
    try {
      const data = await api('/api/milk/goods', { method: 'POST', body });
      toast(`Recorded. Supplier week balance now ${money(data.week.balance)}.`);
      pageMilkGoods(el);
    } catch (e) { toast(e.message, true); }
  };
  updateTotal();
}

// ---------- Milk settlements ----------
async function pageMilkSettlements(el, weekStart) {
  const start = mondayOf(weekStart || todayStr());
  const data = await api('/api/milk/settlements?week_start=' + start);
  el.innerHTML = pageHead('Milk Settlements', `Week ${data.week_start} to ${data.week_end}. Balance = milk earnings − goods taken − payments already made. Goods are NOT deducted again here.`) + `
    <div class="toolbar">
      <div style="flex:0"><button class="btn secondary" id="mt-prev">← Previous week</button></div>
      <div><label>Jump to week</label><input type="date" id="mt-date" value="${start}"></div>
      <div style="flex:0"><button class="btn secondary" id="mt-this">This week</button></div>
      <div style="flex:0"><button class="btn secondary" id="mt-next">Next week →</button></div></div>
    ${data.weeks.map((w) => `<div class="card"><div class="spread"><h3>🥛 ${esc(w.supplier_name)} ${statusBadge(w.status)}</h3>
      <button class="btn secondary small" data-statement="${w.id}">🖨 Weekly statement</button></div>
      <div class="grid cols4">
        <div class="stat"><div class="label">Cups (${num(w.total_cups)} × ${money(w.rate_snapshot)})</div><div class="value">${money(w.earnings)}</div></div>
        <div class="stat warn"><div class="label">Goods taken</div><div class="value">-${money(w.goods_total)}</div></div>
        <div class="stat"><div class="label">Already paid</div><div class="value">-${money(w.paid_total)}</div></div>
        <div class="stat ${w.balance > 0 ? 'bad' : ''}"><div class="label">Remaining payable</div><div class="value">${money(w.balance)}</div></div></div>
      ${w.payments.length ? `<p class="muted mt">Payments: ${w.payments.map((p) => `${esc(String(p.created_at).slice(0, 10))} ${esc(p.method)} ${money(p.amount)}${p.mpesa_reference ? ' (' + esc(p.mpesa_reference) + ')' : ''}`).join(' · ')}</p>` : ''}
      ${w.balance > 0 ? `<div class="form-grid mt">
        <div><label>Payment amount</label><input type="number" min="0" step="0.01" value="${w.balance}" id="mt-amount-${w.id}"></div>
        <div><label>Method</label><select id="mt-method-${w.id}"><option value="cash">Cash</option><option value="mpesa">M-PESA</option></select></div>
        <div><label>M-PESA reference (if M-PESA)</label><input id="mt-ref-${w.id}" placeholder="Transaction code"></div>
        <div style="align-self:end"><button class="btn" data-pay="${w.id}">Pay supplier</button></div></div>`
      : '<p class="mt"><span class="badge">PAID — week fully settled ✅</span></p>'}
      </div>`).join('')
      || '<div class="card"><p class="muted">No milk weeks for this period yet. Record deliveries in Milk Daily Records first.</p></div>'}`;
  $('#mt-prev', el).onclick = () => pageMilkSettlements(el, addDays(start, -7));
  $('#mt-next', el).onclick = () => pageMilkSettlements(el, addDays(start, 7));
  $('#mt-this', el).onclick = () => pageMilkSettlements(el, todayStr());
  $('#mt-date', el).onchange = (e) => pageMilkSettlements(el, e.target.value);
  $$('[data-statement]', el).forEach((b) => b.onclick = () => milkStatement(Number(b.dataset.statement)));
  $$('[data-pay]', el).forEach((b) => b.onclick = async () => {
    const weekId = b.dataset.pay;
    const amount = Number($(`#mt-amount-${weekId}`, el).value);
    if (!(await confirmAction(`Pay supplier ${money(amount)} for this week?`))) return;
    try {
      const w = await api(`/api/milk/settlements/${weekId}/pay`, { method: 'POST', body: {
        amount, method: $(`#mt-method-${weekId}`, el).value, mpesa_reference: $(`#mt-ref-${weekId}`, el).value } });
      toast(`Payment recorded. Remaining balance ${money(w.balance)} (${w.status}).`);
      pageMilkSettlements(el, start);
    } catch (e) { toast(e.message, true); }
  });
}

// ---------- Receipts ----------
async function pageReceipts(el) {
  el.innerHTML = pageHead('Receipts', 'Open any receipt to print, save as PDF, share on WhatsApp, or reprint.') + `
    <div class="toolbar"><div class="grow"><label>Search receipt number / customer / phone</label>
    <input id="rc-search" placeholder="Search…"></div></div>
    <div class="card"><div class="table-wrap"><table><tr><th>Receipt</th><th>Date & time</th><th>Customer</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr>
    <tbody id="rc-rows"></tbody></table></div></div>`;
  const load = async () => {
    const rows = await api('/api/receipts?search=' + encodeURIComponent($('#rc-search', el).value));
    $('#rc-rows', el).innerHTML = rows.map((s) => `<tr><td><strong>${esc(s.receipt_number)}</strong></td>
      <td>${esc(s.created_at)}</td><td>${esc(s.customer_name || 'Walk-in')}</td><td>${money(s.total)}</td>
      <td>${money(s.amount_paid)}</td><td>${money(s.balance)}</td><td>${statusBadge(s.status)}</td>
      <td><button class="btn small" data-open="${s.id}">Open receipt</button></td></tr>`).join('')
      || '<tr><td colspan="8" class="muted">No receipts found.</td></tr>';
    $$('[data-open]', el).forEach((b) => b.onclick = () => showReceipt(Number(b.dataset.open)));
  };
  $('#rc-search', el).addEventListener('input', load);
  load();
}

// ---------- Reports ----------
async function pageReports(el) {
  const from = addDays(todayStr(), -29), to = todayStr();
  el.innerHTML = pageHead('Reports', 'Sales, payments, credit, stock and milk reports with date filters. Export to CSV (opens in Excel) or print / save PDF.') + `
    <div class="toolbar">
      <div><label>From</label><input type="date" id="rp-from" value="${from}"></div>
      <div><label>To</label><input type="date" id="rp-to" value="${to}"></div>
      <div style="flex:0"><button class="btn" id="rp-load">Generate report</button></div>
      <div style="flex:0"><button class="btn secondary" id="rp-print">🖨 Print / PDF</button></div></div>
    <div id="rp-body"><p class="muted">Loading…</p></div>`;
  const table = (heads, rows) => `<div class="table-wrap"><table><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr>
    ${rows.join('') || `<tr><td colspan="${heads.length}" class="muted">No records in this period.</td></tr>`}</table></div>`;
  const load = async () => {
    const r = await api(`/api/reports?from=${$('#rp-from', el).value}&to=${$('#rp-to', el).value}`);
    $('#rp-body', el).innerHTML = `
    <div class="grid cols4">
      <div class="stat"><div class="label">Total sales</div><div class="value">${money(r.sales.total)}</div><div class="muted">${r.sales.count} sales · discounts ${money(r.sales.discount_total)}</div></div>
      <div class="stat"><div class="label">Cash received</div><div class="value">${money(r.payments.cash)}</div></div>
      <div class="stat"><div class="label">M-PESA received</div><div class="value">${money(r.payments.mpesa)}</div></div>
      <div class="stat bad"><div class="label">Outstanding debts</div><div class="value">${money(r.credit.outstanding)}</div></div>
      <div class="stat"><div class="label">Stock value (buying)</div><div class="value">${money(r.stock.value_buying)}</div><div class="muted">Selling value ${money(r.stock.value_selling)}</div></div>
      <div class="stat"><div class="label">Milk earnings</div><div class="value">${money(r.milk.earnings)}</div><div class="muted">${num(r.milk.total_cups)} cups</div></div>
      <div class="stat warn"><div class="label">Milk goods deductions</div><div class="value">${money(r.milk.goods)}</div></div>
      <div class="stat"><div class="label">Milk outstanding</div><div class="value">${money(r.milk.outstanding)}</div><div class="muted">Paid ${money(r.milk.paid)}</div></div>
    </div>
    <div class="card mt"><div class="spread"><h3>Sales by day</h3><button class="btn secondary small no-print" data-csv="daily">CSV</button></div>
      ${table(['Day','Sales','Total'], r.sales.by_day.map((d) => `<tr><td>${esc(d.day)}</td><td>${d.sales}</td><td>${money(d.total)}</td></tr>`))}</div>
    <div class="grid cols2">
      <div class="card"><div class="spread"><h3>Top-selling products</h3><button class="btn secondary small no-print" data-csv="top">CSV</button></div>
        ${table(['Product','Qty','Amount'], r.sales.top_products.map((p) => `<tr><td>${esc(p.name)}</td><td>${num(p.qty)}</td><td>${money(p.total)}</td></tr>`))}</div>
      <div class="card"><h3>Sales by administrator</h3>
        ${table(['Admin','Sales','Total'], r.sales.by_admin.map((a) => `<tr><td>${esc(a.admin)}</td><td>${a.sales}</td><td>${money(a.total)}</td></tr>`))}
        <h3 class="mt">Payments by method (reconciliation)</h3>
        ${table(['Method','Count','Total'], r.sales.by_method.map((m) => `<tr><td>${esc(m.method)}</td><td>${m.count}</td><td>${money(m.total)}</td></tr>`))}</div>
      <div class="card"><div class="spread"><h3>M-PESA references</h3><button class="btn secondary small no-print" data-csv="mpesa">CSV</button></div>
        ${table(['When','Kind','Code','Phone','Amount'], r.payments.mpesa_references.map((p) => `<tr><td>${esc(p.created_at)}</td><td>${esc(p.kind)}</td><td>${esc(p.mpesa_code || '—')}</td><td>${esc(p.phone || '—')}</td><td>${money(p.amount)}</td></tr>`))}</div>
      <div class="card"><h3>Credit summary</h3>
        <div class="spread"><span>Credit sales (period)</span><span>${money(r.credit.credit_sales)}</span></div>
        <div class="spread"><span>Repayments (period)</span><span>${money(r.credit.repayments)}</span></div>
        ${table(['Status','Accounts','Balance'], r.credit.by_status.map((s) => `<tr><td>${statusBadge(s.status)}</td><td>${s.count}</td><td>${money(s.balance)}</td></tr>`))}
        <h3 class="mt">Credit accounts</h3>
        ${table(['Account','Customer','Borrowed','Paid','Balance','Status'], r.credit.accounts.slice(0, 30).map((a) =>
          `<tr><td>${esc(a.account_number)}</td><td>${esc(a.customer_name)}</td><td>${money(a.principal + a.interest_amount)}</td><td>${money(a.amount_paid)}</td><td>${money(a.balance)}</td><td>${statusBadge(a.status)}</td></tr>`))}</div>
      <div class="card"><div class="spread"><h3>Current stock</h3><button class="btn secondary small no-print" data-csv="stock">CSV</button></div>
        ${table(['Product','Barcode','Stock','Min','Selling'], r.stock.current.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.barcode || '—')}</td><td>${num(p.quantity)} ${esc(p.unit)}</td><td>${num(p.min_stock)}</td><td>${money(p.selling_price)}</td></tr>`))}
        <h3 class="mt">Stock movements by type</h3>
        ${table(['Type','Count','Net change'], r.stock.movements_by_type.map((m) => `<tr><td>${esc(m.type)}</td><td>${m.count}</td><td>${num(m.net)}</td></tr>`))}</div>
      <div class="card"><div class="spread"><h3>Milk weekly statements</h3><button class="btn secondary small no-print" data-csv="milk">CSV</button></div>
        ${table(['Supplier','Week','Cups','Earnings','Goods','Paid','Balance','Status'], r.milk.weeks.map((w) =>
          `<tr><td>${esc(w.supplier_name)}</td><td>${esc(w.week_start)}</td><td>${num(w.total_cups)}</td><td>${money(w.earnings)}</td><td>${money(w.goods_total)}</td><td>${money(w.paid_total)}</td><td>${money(w.balance)}</td><td>${statusBadge(w.status)}</td></tr>`))}
        <h3 class="mt">Milk deliveries (period)</h3>
        ${table(['Date','Supplier','Cups'], r.milk.deliveries.slice(0, 30).map((d) => `<tr><td>${esc(d.delivery_date)}</td><td>${esc(d.supplier_name)}</td><td>${num(d.cups)}</td></tr>`))}</div>
    </div>
    <div class="card"><h3>Administrator audit log (latest)</h3><div id="rp-audit"><p class="muted">Loading…</p></div></div>`;
    const audit = await api('/api/audit-logs').catch(() => []);
    const auditEl = $('#rp-audit', el);
    if (auditEl) auditEl.innerHTML = table(['When','Admin','Action','Details'],
      audit.slice(0, 50).map((a) => `<tr><td>${esc(a.created_at)}</td><td>${esc(a.admin_name || '')}</td><td>${esc(a.action)}</td><td>${esc(a.details || '')}</td></tr>`));
    const csvData = {
      daily: [['Day','Sales','Total'], ...r.sales.by_day.map((d) => [d.day, d.sales, d.total])],
      top: [['Product','Qty','Amount'], ...r.sales.top_products.map((p) => [p.name, p.qty, p.total])],
      mpesa: [['When','Kind','Code','Phone','Amount'], ...r.payments.mpesa_references.map((p) => [p.created_at, p.kind, p.mpesa_code, p.phone, p.amount])],
      stock: [['Product','Barcode','Stock','Unit','Min','Buying','Selling'], ...r.stock.current.map((p) => [p.name, p.barcode, p.quantity, p.unit, p.min_stock, p.buying_price, p.selling_price])],
      milk: [['Supplier','Week start','Cups','Rate','Earnings','Goods','Paid','Balance','Status'],
        ...r.milk.weeks.map((w) => [w.supplier_name, w.week_start, w.total_cups, w.rate_snapshot, w.earnings, w.goods_total, w.paid_total, w.balance, w.status])],
    };
    $$('[data-csv]', el).forEach((b) => b.onclick = () => downloadCSV(`report-${b.dataset.csv}.csv`, csvData[b.dataset.csv]));
  };
  $('#rp-load', el).onclick = load;
  $('#rp-print', el).onclick = () => window.print();
  load();
}

// ---------- Users ----------
const PERM_LABELS = { dashboard:'Dashboard', pos:'New Sale / POS', products:'Products & Prices', stock:'Stock Management',
  sales_history:'Sales History', debtors:'Debtors & Credit', customers:'Customers', milk_suppliers:'Milk Suppliers',
  milk_records:'Milk Daily Records', milk_goods:'Milk Goods Deductions', milk_settlements:'Milk Settlements',
  receipts:'Receipts', reports:'Reports & audit log', users:'User Management', settings:'Settings & backup',
  mpesa_prompt:'Send M-PESA prompts', discount:'Give discounts', price_override:'Override prices', stock_adjust:'Adjust stock',
  reverse_sale:'Reverse sales', apply_interest:'Apply credit interest' };
async function pageUsers(el) {
  const users = await api('/api/users');
  el.innerHTML = pageHead('User Management', 'Owner has full control. Shop Admin and Cashier get sensible defaults — tick or untick permissions per person.') + `
    <div class="toolbar"><div style="flex:0"><button class="btn" id="us-add">➕ Add administrator</button></div></div>
    <div class="card"><div class="table-wrap"><table><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Since</th><th></th></tr>
    ${users.map((u) => `<tr><td><strong>${esc(u.name)}</strong>${u.must_change_password ? ' <span class="badge amber">must change password</span>' : ''}</td>
      <td>${esc(u.username)}</td><td><span class="badge grey">${esc(u.role)}</span></td>
      <td>${u.active ? statusBadge('ACTIVE') : statusBadge('INACTIVE')}</td><td>${esc(String(u.created_at).slice(0, 10))}</td>
      <td class="flex"><button class="btn secondary small" data-edit="${u.id}">Edit & permissions</button>
      <button class="btn secondary small" data-reset="${u.id}">Reset password</button>
      <button class="btn ${u.active ? 'danger' : ''} small" data-toggle="${u.id}">${u.active ? 'Deactivate' : 'Activate'}</button></td></tr>`).join('')}
    </table></div></div>`;
  $('#us-add', el).onclick = () => userForm(null, () => pageUsers(el));
  $$('[data-edit]', el).forEach((b) => b.onclick = () => userForm(users.find((u) => u.id === Number(b.dataset.edit)), () => pageUsers(el)));
  $$('[data-reset]', el).forEach((b) => b.onclick = async () => {
    const pw = prompt('New temporary password for this user (at least 8 characters). They must change it at next login:');
    if (!pw) return;
    try { await api(`/api/users/${b.dataset.reset}/reset-password`, { method: 'POST', body: { password: pw } });
      toast('Password reset. Tell the user their temporary password privately.'); pageUsers(el); }
    catch (e) { toast(e.message, true); }
  });
  $$('[data-toggle]', el).forEach((b) => b.onclick = async () => {
    const u = users.find((x) => x.id === Number(b.dataset.toggle));
    try { await api(`/api/users/${u.id}`, { method: 'PUT', body: { active: !u.active } });
      toast(u.active ? 'Account deactivated — they can no longer log in.' : 'Account activated.'); pageUsers(el); }
    catch (e) { toast(e.message, true); }
  });
}
function userForm(u, done) {
  const perms = u ? u.permissions : {};
  const m = openModal(`<h3>${u ? 'Edit administrator' : 'Add administrator'}</h3>
    <div class="form-grid">
      <div><label>Full name *</label><input id="uf-name" value="${esc(u ? u.name : '')}"></div>
      <div><label>Username *</label><input id="uf-user" value="${esc(u ? u.username : '')}" ${u ? 'disabled' : ''}></div>
      ${u ? '' : '<div><label>Temporary password *</label><input id="uf-pass" type="text" placeholder="At least 8 characters"></div>'}
      <div><label>Role</label><select id="uf-role">
        <option value="owner" ${u && u.role === 'owner' ? 'selected' : ''}>Owner / Super Admin (full control)</option>
        <option value="admin" ${!u || u.role === 'admin' ? 'selected' : ''}>Shop Admin</option>
        <option value="cashier" ${u && u.role === 'cashier' ? 'selected' : ''}>Cashier</option></select></div>
    </div>
    <h3 class="mt">Permissions</h3>
    <p class="muted mb">Defaults come from the role. Ticking/unticking here overrides the role for this person.</p>
    <div class="perm-grid">${Object.entries(PERM_LABELS).map(([key, label]) =>
      `<label class="checkrow"><input type="checkbox" data-perm="${key}" ${perms[key] ? 'checked' : ''}> ${label}</label>`).join('')}</div>
    <div class="flex mt"><button class="btn" id="uf-save">Save</button>
    <button class="btn secondary" onclick="closeModal()">Cancel</button></div>`, true);
  $('#uf-save', m).onclick = async () => {
    const permissions = {};
    $$('[data-perm]', m).forEach((c) => { permissions[c.dataset.perm] = c.checked; });
    const body = { name: $('#uf-name', m).value, role: $('#uf-role', m).value, permissions };
    try {
      if (u) await api(`/api/users/${u.id}`, { method: 'PUT', body });
      else await api('/api/users', { method: 'POST', body: { ...body, username: $('#uf-user', m).value, password: $('#uf-pass', m).value } });
      closeModal(); toast('Administrator saved.'); done();
    } catch (e) { toast(e.message, true); }
  };
}



// Shared M-PESA prompt: send + poll callback, resolve completed prompt or throw
async function sendMpesaPromptAndWait(phone, amount, reference, description, statusEl) {
  if (!phone) throw new Error('Enter customer M-PESA phone number.');
  if (!Number.isInteger(amount) || amount < 1 || amount > 70000) throw new Error('Prompt amount must be whole KSh 1-70,000.');
  const set = (t) => { if (statusEl) statusEl.innerHTML = t; };
  set('📲 Sending M-PESA prompt…');
  const { prompt } = await api('/api/mpesa/prompt', { method: 'POST', body: { phone, amount, reference, description } });
  set(`📱 Prompt sent to <strong>${esc(phone)}</strong> for <strong>${money(amount)}</strong> — waiting for PIN + callback confirmation…`);
  const started = Date.now();
  while (Date.now() - started < 120000) {
    await new Promise((r) => setTimeout(r, 800));
    const { prompt: p } = await api(`/api/mpesa/prompts/${prompt.id}/status`);
    if (p.status === 'COMPLETED') { set(`✅ Payment confirmed ${money(p.amount)} · Receipt <strong>${esc(p.receipt || '')}</strong>`); return p; }
    if (['FAILED','CANCELLED','ERROR'].includes(p.status)) throw new Error(`M-PESA payment ${p.status.toLowerCase()}${p.result_desc ? ': ' + p.result_desc : ''}`);
  }
  throw new Error('No callback confirmation in 120s. Check customer/SMS before retrying — do not double-charge.');
}

// ---------- M-PESA Prompt (pay.payhost.eu.cc) ----------
const localPhone = (p) => String(p || '').replace(/^\+254/, '0');
async function pageMpesaPrompt(el) {
  const data = await api('/api/mpesa/prompts');
  let busy = false, pollTimer = null, tickTimer = null;
  const stopTimers = () => { clearInterval(pollTimer); clearInterval(tickTimer); pollTimer = tickTimer = null; };

  el.innerHTML = pageHead('M-PESA Prompt', 'Send an M-PESA payment prompt (STK Push) to a customer phone via pay.payhost.eu.cc, then wait here for the callback confirmation (checked automatically every few seconds).') +
    (data.configured ? '' : `<div class="alert error">⚠ M-PESA prompt is not set up yet. The owner must add the pay.payhost.eu.cc
      PAYHOST_API_KEY and PAYHOST_API_SECRET in the server .env file, then restart, before prompts can be sent.</div>`) + `
    <div class="card"><h3>Request payment</h3>
      <div class="form-grid">
        <div><label>Customer M-PESA phone number *</label><input id="mp-phone" inputmode="tel" placeholder="0712345678" autocomplete="off"></div>
        <div><label>Amount (whole KSh, 1–70,000) *</label><input id="mp-amount" type="number" min="1" max="70000" step="1" placeholder="e.g. 500"></div>
        <div><label>Reference (optional, max 12 characters)</label><input id="mp-ref" maxlength="12" placeholder="e.g. SALE-001"></div>
        <div><label>Description (optional, max 13 characters)</label><input id="mp-desc" maxlength="13" placeholder="e.g. Goods"></div>
      </div>
      <button class="btn mt mp-send" id="mp-send" ${data.configured ? '' : 'disabled'}>📲 Send M-PESA prompt</button>
      <p class="muted mt">The customer gets a prompt on their phone and enters their M-PESA PIN.
      This page then waits for the callback confirmation — do not release goods until you see the green confirmation with a receipt code.</p>
    </div>
    <div id="mp-wait"></div>
    <div class="card"><h3>Recent prompts</h3><div id="mp-history"></div></div>`;

  function drawHistory(prompts) {
    const h = $('#mp-history', el); if (!h) return;
    h.innerHTML = prompts.length ? `<div class="table-wrap"><table>
      <tr><th>When</th><th>Phone</th><th>Amount</th><th>Reference</th><th>Status</th><th>Receipt</th><th>By</th><th></th></tr>
      ${prompts.map((p) => `<tr><td>${esc(p.created_at)}</td><td>${esc(localPhone(p.phone))}</td><td>${money(p.amount)}</td>
        <td>${esc(p.reference || '')}</td><td>${statusBadge(p.status)}</td><td>${esc(p.receipt || '—')}</td>
        <td>${esc(p.admin_name || '')}</td>
        <td>${['PENDING','TIMEOUT'].includes(p.status) ? `<button class="btn secondary small" data-check="${p.id}">Check status</button>` : ''}</td></tr>`).join('')}
      </table></div>` : '<p class="muted">No prompts sent yet.</p>';
    $$('[data-check]', h).forEach((b) => b.onclick = () => checkOnce(Number(b.dataset.check), true));
  }
  async function refreshHistory() {
    try { drawHistory((await api('/api/mpesa/prompts')).prompts); } catch (_) {}
  }
  drawHistory(data.prompts);

  function waitPanel(prompt) {
    const w = $('#mp-wait', el);
    w.innerHTML = `<div class="card mp-waiting">
      <div class="mp-spinner">📱</div>
      <h3>Prompt sent — waiting for callback confirmation…</h3>
      <p>Ask the customer on <strong>${esc(localPhone(prompt.phone))}</strong> to enter their M-PESA PIN to pay
      <strong>${money(prompt.amount)}</strong>${prompt.reference ? ` (ref ${esc(prompt.reference)})` : ''}.</p>
      <div class="mp-progress"><div id="mp-bar"></div></div>
      <p class="muted">Waiting <span id="mp-elapsed">0</span>s · auto-check stops in <span id="mp-left">120</span>s.
      Do not send another prompt to this customer yet.</p></div>`;
    w.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function resultPanel(prompt) {
    const w = $('#mp-wait', el);
    if (prompt.status === 'COMPLETED') {
      w.innerHTML = `<div class="card mp-success"><div class="mp-bigicon">✅</div>
        <h3>Payment confirmed!</h3>
        <p class="mp-amount">${money(prompt.amount)}</p>
        <p>From <strong>${esc(localPhone(prompt.phone))}</strong> · ${esc(prompt.updated_at)}</p>
        <p>M-PESA receipt code: <strong class="mp-receipt">${esc(prompt.receipt || '—')}</strong></p>
        ${prompt.reference ? `<p class="muted">Reference: ${esc(prompt.reference)}</p>` : ''}
        <div class="flex mt" style="justify-content:center"><button class="btn" id="mp-done">Done</button>
        <button class="btn secondary" id="mp-new">New prompt</button></div></div>`;
    } else if (prompt.status === 'TIMEOUT') {
      w.innerHTML = `<div class="card mp-timeout"><div class="mp-bigicon">⏳</div>
        <h3>No confirmation yet</h3>
        <p>We have not received the callback for <strong>${money(prompt.amount)}</strong> from
        <strong>${esc(localPhone(prompt.phone))}</strong>. The customer may not have entered their PIN,
        or confirmation is delayed.</p>
        <p><strong>Check with the customer / M-PESA SMS before retrying — do not double-charge.</strong></p>
        <div class="flex mt" style="justify-content:center"><button class="btn" id="mp-again">Check status again</button>
        <button class="btn secondary" id="mp-close">Close</button></div></div>`;
      $('#mp-again', w).onclick = () => startWaiting(prompt);
    } else {
      w.innerHTML = `<div class="card mp-failed"><div class="mp-bigicon">❌</div>
        <h3>Payment ${prompt.status === 'CANCELLED' ? 'cancelled' : 'failed'}</h3>
        <p>${money(prompt.amount)} from <strong>${esc(localPhone(prompt.phone))}</strong> was not completed.</p>
        ${prompt.result_desc ? `<p class="muted">${esc(prompt.result_desc)}</p>` : ''}
        <div class="flex mt" style="justify-content:center"><button class="btn" id="mp-retry">Try again</button>
        <button class="btn secondary" id="mp-close">Close</button></div></div>`;
      $('#mp-retry', w).onclick = () => { w.innerHTML = ''; $('#mp-send', el).disabled = false; busy = false; $('#mp-phone', el).focus(); };
    }
    const done = $('#mp-done', w) || $('#mp-close', w);
    if (done) done.onclick = () => { w.innerHTML = ''; busy = false; $('#mp-send', el).disabled = false; };
    const nw = $('#mp-new', w);
    if (nw) nw.onclick = () => { w.innerHTML = ''; busy = false; $('#mp-send', el).disabled = false;
      $('#mp-phone', el).value = ''; $('#mp-amount', el).value = ''; $('#mp-ref', el).value = ''; $('#mp-phone', el).focus(); };
    w.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  async function checkOnce(id, showResult) {
    try {
      const { prompt } = await api(`/api/mpesa/prompts/${id}/status`);
      await refreshHistory();
      if (showResult && prompt.status !== 'PENDING') resultPanel(prompt);
      else if (showResult) toast('Still waiting — no callback confirmation yet.');
      return prompt;
    } catch (e) { if (showResult) toast(e.message, true); return null; }
  }
  function startWaiting(prompt) {
    stopTimers(); busy = true; $('#mp-send', el).disabled = true;
    waitPanel(prompt);
    const started = Date.now(), LIMIT = 120;
    tickTimer = setInterval(() => {
      if (!document.contains(el)) return stopTimers();
      const secs = Math.floor((Date.now() - started) / 1000);
      const e1 = $('#mp-elapsed', el), e2 = $('#mp-left', el), bar = $('#mp-bar', el);
      if (e1) e1.textContent = secs;
      if (e2) e2.textContent = Math.max(0, LIMIT - secs);
      if (bar) bar.style.width = Math.min(100, (secs / LIMIT) * 100) + '%';
      if (secs >= LIMIT) { stopTimers(); resultPanel({ ...prompt, status: 'TIMEOUT' }); refreshHistory(); }
    }, 500);
    const poll = async () => {
      if (!document.contains(el)) return stopTimers();
      const p = await checkOnce(prompt.id, false);
      if (p && ['COMPLETED','FAILED','CANCELLED','ERROR'].includes(p.status)) { stopTimers(); resultPanel(p); }
    };
    pollTimer = setInterval(poll, 800);
    setTimeout(poll, 400);
  }

  $('#mp-send', el).onclick = async () => {
    if (busy) return;
    const phone = $('#mp-phone', el).value.trim(), amount = Number($('#mp-amount', el).value);
    if (!phone) return toast('Enter the customer M-PESA phone number.', true);
    if (!Number.isInteger(amount) || amount < 1 || amount > 70000) return toast('Amount must be a whole number between KSh 1 and 70,000.', true);
    busy = true; $('#mp-send', el).disabled = true; $('#mp-send', el).textContent = 'Sending prompt…';
    try {
      const { prompt } = await api('/api/mpesa/prompt', { method: 'POST', body: {
        phone, amount, reference: $('#mp-ref', el).value.trim(), description: $('#mp-desc', el).value.trim() } });
      await refreshHistory();
      startWaiting(prompt);
    } catch (e) {
      toast(e.message, true); await refreshHistory();
      busy = false; $('#mp-send', el).disabled = false;
    } finally { $('#mp-send', el).textContent = '📲 Send M-PESA prompt'; }
  };
}

// ---------- Settings ----------
async function pageSettings(el) {
  const s = await api('/api/settings');
  SETTINGS = s;
  const field = (key, label, type, extra) => `<div><label>${label}</label>
    <input id="set-${key}" type="${type || 'text'}" value="${esc(s[key] ?? '')}" ${extra || ''}></div>`;
  el.innerHTML = pageHead('Settings', 'Shop details, credit rules, milk settlement and backups.') + `
    <div class="card"><h3>Shop details (shown on receipts)</h3><div class="form-grid">
      ${field('shop_name', 'Shop name')}${field('shop_phone', 'Shop phone')}
      ${field('shop_location', 'Location')}${field('logo_url', 'Logo image URL (optional)')}
      <div class="full"><label>Receipt footer message</label><input id="set-receipt_footer" value="${esc(s.receipt_footer || '')}"></div>
      ${field('currency', 'Currency')}${field('timezone', 'Time zone')}
    </div></div>
    <div class="card"><h3>Stock, credit & milk rules</h3><div class="form-grid">
      ${field('low_stock_threshold', 'Default low-stock threshold for new products', 'number')}
      ${field('credit_due_days', 'Credit due after (days)', 'number')}
      ${field('credit_interest_percent', 'Credit interest % (only applied when an admin clicks Apply Interest)', 'number', 'step="0.01"')}
      <div><label>Allow more than one open credit account per customer?</label>
        <select id="set-allow_multiple_open_credit">
          <option value="0" ${s.allow_multiple_open_credit !== '1' ? 'selected' : ''}>No — one open account (recommended)</option>
          <option value="1" ${s.allow_multiple_open_credit === '1' ? 'selected' : ''}>Yes — new account for every credit sale</option></select></div>
      <div><label>Milk settlement day</label><select id="set-milk_settlement_day">
        ${DAY_NAMES.map((d) => `<option ${s.milk_settlement_day === d ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
      <div><label>Default payment method</label><select id="set-default_payment_method">
        <option value="cash" ${s.default_payment_method === 'cash' ? 'selected' : ''}>Cash</option>
        <option value="mpesa" ${s.default_payment_method === 'mpesa' ? 'selected' : ''}>M-PESA</option></select></div>
    </div>
    <button class="btn mt" id="set-save">Save settings</button></div>
    <div class="card"><h3>Backup & data export</h3>
      <p class="muted mb">Download a backup regularly and keep it somewhere safe (phone, flash disk, email to yourself).
      The backup is the full database file. The export is a readable JSON copy of all records (passwords excluded).</p>
      <div class="flex"><a class="btn" href="/api/backup">⬇ Download database backup</a>
      <a class="btn secondary" href="/api/export">⬇ Export all data (JSON)</a></div></div>
    <div class="card"><h3>M-PESA Prompt gateway (pay.payhost.eu.cc)</h3>
      <p class="muted mb">${s.mpesa_prompt_configured
        ? `✅ Configured${s.mpesa_api_key_last4 ? ` (API key ending …${esc(s.mpesa_api_key_last4)})` : ''}. Prompts can be sent from the M-PESA Prompt page.`
        : '⚠ Not configured yet. Add PAYHOST_API_KEY and PAYHOST_API_SECRET in the server .env file and restart.'}
      Keys are stored on the server only and are never shown back in full.</p>
      ${ME.role === 'owner' ? `<p class="muted mb">Add in server <code>.env</code>, then restart:<br><code>PAYHOST_API_KEY=your_key</code><br><code>PAYHOST_API_SECRET=your_secret</code><br><code>PAYHOST_PAYMENT_ACCOUNT_ID=</code> (optional, blank = B2C balance)</p>
      <div id="gw-accounts" class="mt"></div>
      <div class="flex mt">
      <button class="btn secondary" id="set-gateway-test">Test connection / List accounts</button>
</div>`
      : '<p class="muted">Only the owner can test the gateway connection.</p>'}
    </div>
    <div class="card"><h3>About M-PESA in this system</h3>
      <p class="muted">Sales M-PESA payments can be <strong>recorded manually</strong> (amount, transaction code, phone)
      from the confirmation SMS. The <strong>M-PESA Prompt</strong> page sends a real STK Push through your
      pay.payhost.eu.cc gateway and only shows success after the callback confirmation arrives with a receipt code.</p></div>`;
  $('#set-save', el).onclick = async () => {
    const body = {};
    ['shop_name','shop_phone','shop_location','logo_url','receipt_footer','currency','timezone',
     'low_stock_threshold','credit_due_days','credit_interest_percent','allow_multiple_open_credit',
     'milk_settlement_day','default_payment_method'].forEach((k) => { body[k] = $('#set-' + k, el).value; });
    try { SETTINGS = await api('/api/settings', { method: 'PUT', body }); toast('Settings saved.'); route2(); }
    catch (e) { toast(e.message, true); }
  };
  const gwTest = $('#set-gateway-test', el);
  if (gwTest) gwTest.onclick = async () => {
    const box = $('#gw-accounts', el);
    box.innerHTML = '<p class="muted">Contacting pay.payhost.eu.cc…</p>';
    try {
      const { accounts } = await api('/api/mpesa/accounts');
      box.innerHTML = accounts.length
        ? `<p class="muted mb">✅ Connection works. Your payment accounts — tap Use to collect directly to one, or leave the field blank for B2C collection:</p>
           ${accounts.map((a) => `<div class="flex mb"><span><strong>ID ${esc(a.payment_account_id)}</strong>
             ${a.type ? '· ' + esc(a.type) : ''} ${a.name ? '· ' + esc(a.name) : ''}</span>
             <button class="btn secondary small" data-acct="${esc(a.payment_account_id)}">Use this ID</button></div>`).join('')}`
        : '<p class="muted">✅ Connection works, but no paybill/till accounts were returned. Leave Payment Account ID blank for B2C collection.</p>';
      $$('[data-acct]', box).forEach((b) => b.onclick = () => {
        
        toast('Copy this ID into PAYHOST_PAYMENT_ACCOUNT_ID in .env, then restart.');
      });
    } catch (e) { box.innerHTML = `<div class="alert error">${esc(e.message)}</div>`; }
  };
}

// ---------- Router ----------
const PAGES = { dashboard: pageDashboard, pos: pagePOS, products: pageProducts, stock: pageStock,
  sales: pageSales, debtors: pageDebtors, customers: pageCustomers, 'milk-suppliers': pageMilkSuppliers,
  'milk-records': pageMilkRecords, 'milk-goods': pageMilkGoods, 'milk-settlements': pageMilkSettlements,
  receipts: pageReceipts, reports: pageReports, users: pageUsers, settings: pageSettings,
  'mpesa-prompt': pageMpesaPrompt };
async function route2() {
  if (!ME) { renderLogin(); return; }
  let route = (location.hash.replace('#/', '') || 'dashboard').split('?')[0];
  if (!PAGES[route]) route = 'dashboard';
  if (!can(NAV_PERM[route])) {
    renderShell(route);
    $('#page').innerHTML = pageHead('No access', 'Your account does not have permission for this page. Ask the owner to enable it in User Management.');
    return;
  }
  renderShell(route);
  try { await PAGES[route]($('#page')); }
  catch (e) {
    if (String(e.message).includes('log in')) { ME = null; renderLogin(); return; }
    $('#page').innerHTML = `<div class="alert error">${esc(e.message)}</div>`;
  }
}
window.addEventListener('hashchange', route2);
window.closeModal = closeModal;
(async function init() {
  try {
    const data = await api('/api/me');
    ME = data.user; SETTINGS = data.settings;
    if (!location.hash || location.hash === '#/login') location.hash = '#/dashboard';
    route2();
  } catch (_) { renderLogin(); }
})();
