'use strict';
/* EBENEZER SHOP — end-to-end API tests (spec section 21).
   Uses a temporary database, starts the real server, and drives it over HTTP.
   Run: npm test */
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD = 'ChangeMe123!';
process.env.SESSION_SECRET = 'test-secret';

const { createApp } = require('../src/app');

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}${extra ? ' — ' + extra : ''}`); }
}
const eq = (a, b) => Math.abs(Number(a) - Number(b)) < 0.009;

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ebenezer-test-'));
  const dbPath = path.join(tmpDir, 'test.db');
  let server, base, cookie = '';

  async function start() {
    const { app } = createApp({ dbPath, sessionSecret: 'test-secret' });
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  }
  async function stop() { await new Promise((r) => server.close(r)); }
  async function req(method, url, body, useCookie = true) {
    const res = await fetch(base + url, { method,
      headers: { 'Content-Type': 'application/json', ...(useCookie && cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie && setCookie.includes('ebenezer_session=') && !setCookie.includes('Max-Age=0'))
      cookie = setCookie.split(';')[0];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  await start();
  console.log('EBENEZER SHOP tests\n');

  // 1. Login
  let r = await req('POST', '/api/login', { username: 'admin', password: 'wrong' }, false);
  check('1a. Wrong password is rejected', r.status === 401);
  r = await req('POST', '/api/login', { username: 'admin', password: 'ChangeMe123!' }, false);
  check('1b. Owner login works', r.status === 200 && r.data.user.role === 'owner');
  check('1c. Must-change-password flag set on first login', r.data.user.must_change_password === true);
  r = await req('GET', '/api/dashboard', null, false);
  check('1d. API requires login', r.status === 401);

  // 2. Products with existing barcodes + categories
  r = await req('POST', '/api/categories', { name: 'Foodstuffs' });
  const catId = r.data.id;
  check('2a. Category created', !!catId);
  r = await req('POST', '/api/products', { name: 'Sugar 1kg', barcode: '616110000001', category_id: catId,
    buying_price: 120, selling_price: 150, quantity: 20, min_stock: 5, unit: 'kg' });
  const sugar = r.data;
  check('2b. Product with existing barcode created, opening stock 20', sugar.id && eq(sugar.quantity, 20));
  r = await req('POST', '/api/products', { name: 'Duplicate', barcode: '616110000001', selling_price: 10 });
  check('2c. Duplicate barcode rejected', r.status === 400);
  r = await req('POST', '/api/products', { name: 'Cooking Oil 1L', barcode: '616110000002',
    buying_price: 220, selling_price: 280, quantity: 10, min_stock: 2, unit: 'pcs' });
  const oil = r.data;
  r = await req('GET', '/api/products/barcode/616110000001');
  check('3. Barcode lookup returns product, price and stock',
    r.data.name === 'Sugar 1kg' && eq(r.data.selling_price, 150) && eq(r.data.quantity, 20));

  // 4. Cash sale (repeated scan merged server-side: 2+1 sugar)
  r = await req('POST', '/api/sales', { idempotency_key: 'test-sale-1',
    items: [{ product_id: sugar.id, quantity: 2 }, { product_id: sugar.id, quantity: 1 }],
    payments: [{ method: 'cash', amount: 450 }] });
  check('4a. Cash sale saved with receipt number', r.status === 200 && /^EB-/.test(r.data.sale.receipt_number));
  check('4b. Repeated scans merged into one line of qty 3',
    r.data.sale.items.length === 1 && eq(r.data.sale.items[0].quantity, 3));
  const sale1 = r.data.sale;
  r = await req('POST', '/api/sales', { idempotency_key: 'test-sale-1',
    items: [{ product_id: sugar.id, quantity: 3 }], payments: [{ method: 'cash', amount: 450 }] });
  check('4c. Duplicate submission prevented (idempotency)', r.data.duplicate_prevented === true);
  r = await req('GET', '/api/products/barcode/616110000001');
  check('8a. Stock auto-deducted once: 20 -> 17', eq(r.data.quantity, 17), `got ${r.data.quantity}`);

  // 5. M-PESA sale (manual recording)
  r = await req('POST', '/api/sales', { customer_name: 'Mary Wanjiru', customer_phone: '0712000001',
    items: [{ product_id: oil.id, quantity: 1 }],
    payments: [{ method: 'mpesa', amount: 280, mpesa_code: 'QKTEST1234', phone: '0712000001' }] });
  check('5. M-PESA sale recorded with code', r.status === 200 &&
    r.data.sale.payments[0].mpesa_code === 'QKTEST1234');

  // 6+7. Partial split sale: total 2000 example scaled — 4 oil (1120) + ... build exact:
  // 2 oil = 560, 2 sugar = 300 => 860. Pay cash 200 + mpesa 160, credit 500.
  r = await req('POST', '/api/sales', { customer_name: 'John Kamau', customer_phone: '0722000002',
    items: [{ product_id: oil.id, quantity: 2 }, { product_id: sugar.id, quantity: 2 }],
    payments: [{ method: 'cash', amount: 200 }, { method: 'mpesa', amount: 160, mpesa_code: 'QKTEST5678' }] });
  const splitSale = r.data.sale;
  check('7a. Split payment sale: total 860, paid 360, credit 500',
    eq(splitSale.total, 860) && eq(splitSale.amount_paid, 360) && eq(splitSale.credit_amount, 500),
    JSON.stringify({ t: splitSale.total, p: splitSale.amount_paid, c: splitSale.credit_amount }));
  check('9a. Credit account opened automatically', !!splitSale.credit_account);
  const acct1 = splitSale.credit_account;
  check('9b. Credit account OPEN with balance 500', acct1.status === 'OPEN' && eq(acct1.balance, 500));
  r = await req('GET', '/api/products/barcode/616110000002');
  check('8b. Oil stock deducted: 10-1-2 = 7', eq(r.data.quantity, 7), `got ${r.data.quantity}`);

  // Negative stock prevention
  r = await req('POST', '/api/sales', { items: [{ product_id: oil.id, quantity: 999 }],
    payments: [{ method: 'cash', amount: 999 * 280 }] });
  check('8c. Sale beyond stock rejected (no negative stock)', r.status === 400);

  // Discount
  r = await req('POST', '/api/sales', { items: [{ product_id: sugar.id, quantity: 1 }], discount: 20,
    payments: [{ method: 'cash', amount: 130 }] });
  check('7b. Discount applied: 150-20=130', eq(r.data.sale.total, 130));

  // 10. Partial then full repayment
  r = await req('POST', `/api/credit-accounts/${acct1.id}/repay`, { amount: 200, method: 'cash' });
  check('10a. Partial repayment -> PARTIALLY PAID, balance 300',
    r.data.status === 'PARTIALLY PAID' && eq(r.data.balance, 300));
  r = await req('POST', `/api/credit-accounts/${acct1.id}/repay`,
    { amount: 300, method: 'mpesa', mpesa_code: 'QKREPAY001' });
  check('10b. Full repayment -> PAID, balance 0', r.data.status === 'PAID' && eq(r.data.balance, 0));
  r = await req('POST', `/api/credit-accounts/${acct1.id}/repay`, { amount: 10, method: 'cash' });
  check('10c. Repaying a paid account is rejected', r.status === 400);

  // 11+12. New credit account after full payment, old preserved, customer reused
  r = await req('POST', '/api/sales', { customer_name: 'John Kamau', customer_phone: '0722000002',
    items: [{ product_id: sugar.id, quantity: 2 }], payments: [] });
  const acct2 = r.data.sale.credit_account;
  check('11a. New credit account created after old PAID', !!acct2 && acct2.id !== acct1.id);
  check('11b. New account has a NEW account number', acct2.account_number !== acct1.account_number,
    `${acct1.account_number} vs ${acct2.account_number}`);
  check('11c. New balance is only the new borrowing (300), old balance not carried', eq(acct2.balance, 300));
  r = await req('GET', `/api/credit-accounts/${acct1.id}`);
  check('12. Old PAID account preserved with history', r.data.status === 'PAID' &&
    eq(r.data.amount_paid, 500) && r.data.repayments.length === 2 && r.data.items.length === 2);
  r = await req('GET', '/api/customers?search=0722000002');
  check('12b. Customer reused by phone (no duplicate)', r.data.length === 1 && eq(r.data[0].outstanding, 300));

  // One-open-account default: another credit sale adds to acct2, not a third account
  r = await req('POST', '/api/sales', { customer_phone: '0722000002', customer_name: 'John Kamau',
    items: [{ product_id: sugar.id, quantity: 1 }], payments: [] });
  check('11d. Second credit while one is open adds to the same open account (default)',
    r.data.sale.credit_account.id === acct2.id && eq(r.data.sale.credit_account.balance, 450));

  // Interest: explicit only
  r = await req('POST', `/api/credit-accounts/${acct2.id}/apply-interest`, { percent: 10 });
  check('11e. Interest applied explicitly: +45, balance 495, principal separate',
    eq(r.data.interest_amount, 45) && eq(r.data.balance, 495) && eq(r.data.principal, 450));

  // Overdue status
  r = await req('PUT', `/api/credit-accounts/${acct2.id}/due-date`, { due_date: '2020-01-01' });
  r = await req('GET', `/api/credit-accounts/${acct2.id}`);
  check('11f. Past due date -> OVERDUE', r.data.status === 'OVERDUE');

  // 13. Milk suppliers with different rates
  r = await req('POST', '/api/milk/suppliers', { name: 'Supplier A', phone: '0733000001', rate_per_cup: 18 });
  const supA = r.data;
  r = await req('POST', '/api/milk/suppliers', { name: 'Supplier B', phone: '0733000002', rate_per_cup: 20 });
  const supB = r.data;
  check('13. Two suppliers with different rates (18 and 20)',
    eq(supA.rate_per_cup, 18) && eq(supB.rate_per_cup, 20));

  // 14+15. Daily deliveries Mon-Sun, weekly earnings
  const monday = (() => { const d = new Date(); const dow = d.getDay();
    d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow)); return d.toISOString().slice(0, 10); })();
  // Supplier A: 20 cups x 7 days = 140 cups x 18 = 2520
  r = await req('POST', '/api/milk/weeks/save', { supplier_id: supA.id, week_start: monday, cups: [20,20,20,20,20,20,20] });
  const weekA = r.data;
  check('14. Weekly cups totalled (140)', eq(weekA.total_cups, 140));
  check('15. Weekly earnings = 140 x 18 = 2520', eq(weekA.earnings, 2520), `got ${weekA.earnings}`);
  // Supplier B: 10 cups Monday only = 10 x 20 = 200
  r = await req('POST', '/api/milk/deliveries', { supplier_id: supB.id, date: monday, cups: 10 });
  check('15b. Supplier B earnings = 10 x 20 = 200 (own rate)', eq(r.data.earnings, 200));

  // Rate change must not rewrite history
  r = await req('PUT', `/api/milk/suppliers/${supA.id}`, { rate_per_cup: 25 });
  r = await req('GET', `/api/milk/weeks/${weekA.id}`);
  check('15c. Historical week keeps original rate after rate change',
    eq(r.data.rate_snapshot, 18) && eq(r.data.earnings, 2520));
  await req('PUT', `/api/milk/suppliers/${supA.id}`, { rate_per_cup: 18 }); // restore for later maths

  // 16+17. Milk goods deduction deducts stock immediately
  r = await req('GET', '/api/products/barcode/616110000001');
  const sugarBefore = r.data.quantity;
  r = await req('POST', '/api/milk/goods', { supplier_id: supA.id, date: monday,
    product_id: sugar.id, quantity: 3 });
  check('16a. Goods recorded at saved selling price (3 x 150 = 450)', eq(r.data.goods.total, 450));
  check('16b. Week balance reduced by goods: 2520-450=2070', eq(r.data.week.balance, 2070));
  r = await req('GET', '/api/products/barcode/616110000001');
  check('17. Stock deducted IMMEDIATELY when goods taken', eq(r.data.quantity, sugarBefore - 3),
    `${sugarBefore} -> ${r.data.quantity}`);
  // Custom item + price override
  r = await req('POST', '/api/milk/goods', { supplier_id: supA.id, date: monday,
    custom_name: 'Transport', quantity: 1, unit_price: 70 });
  check('16c. Custom item deduction works (balance 2000)', eq(r.data.week.balance, 2000));
  r = await req('POST', '/api/milk/goods', { supplier_id: supB.id, date: monday,
    product_id: sugar.id, quantity: 9999 });
  check('17b. Goods beyond stock rejected', r.status === 400);

  // 18+19. Settlement: partial then full, NO double stock deduction
  r = await req('GET', '/api/products/barcode/616110000001');
  const sugarBeforeSettle = r.data.quantity;
  r = await req('POST', `/api/milk/settlements/${weekA.id}/pay`, { amount: 500, method: 'cash' });
  check('19a. Partial milk payment: balance 2000-500=1500, PARTIALLY PAID',
    eq(r.data.balance, 1500) && r.data.status === 'PARTIALLY PAID');
  r = await req('POST', `/api/milk/settlements/${weekA.id}/pay`,
    { amount: 1500, method: 'mpesa', mpesa_reference: 'QKMILK001' });
  check('19b. Full milk payment: balance 0, week PAID', eq(r.data.balance, 0) && r.data.status === 'PAID');
  r = await req('GET', '/api/products/barcode/616110000001');
  check('18. Settlement did NOT deduct stock again', eq(r.data.quantity, sugarBeforeSettle));
  r = await req('POST', `/api/milk/settlements/${weekA.id}/pay`, { amount: 10, method: 'cash' });
  check('19c. Paying a settled week is rejected', r.status === 400);

  // Spec example: earnings 2880 - goods 800 - payment 500 = 1580 (verify formula on supplier B new week)
  const nextMonday = new Date(monday + 'T12:00:00Z'); nextMonday.setUTCDate(nextMonday.getUTCDate() + 7);
  const nm = nextMonday.toISOString().slice(0, 10);
  r = await req('POST', '/api/milk/weeks/save', { supplier_id: supB.id, week_start: nm, cups: [144,0,0,0,0,0,0] });
  const weekB2 = r.data; // 144 x 20 = 2880
  check('13b. Spec example earnings 2880', eq(weekB2.earnings, 2880));
  await req('POST', '/api/milk/goods', { supplier_id: supB.id, date: nm, custom_name: 'Goods', quantity: 1, unit_price: 800 });
  r = await req('POST', `/api/milk/settlements/${weekB2.id}/pay`, { amount: 500, method: 'cash' });
  check('13c. Spec example: 2880 - 800 - 500 = 1580 remaining', eq(r.data.balance, 1580), `got ${r.data.balance}`);

  // 20. Receipt data
  r = await req('GET', `/api/sales/${sale1.id}`);
  check('20. Receipt data complete (items, totals, admin, number)',
    r.data.receipt_number === sale1.receipt_number && r.data.items.length === 1 &&
    eq(r.data.total, 450) && !!r.data.admin_name);
  r = await req('GET', '/api/receipts?search=' + sale1.receipt_number);
  check('20b. Receipt searchable for reprint', r.data.length === 1);

  // Sales history filters + reversal restores stock
  r = await req('GET', '/api/sales?method=mpesa');
  check('14b. Sales history M-PESA filter works', r.data.length >= 2);
  r = await req('POST', '/api/sales', { items: [{ product_id: oil.id, quantity: 1 }],
    payments: [{ method: 'cash', amount: 280 }] });
  const toReverse = r.data.sale;
  r = await req('GET', '/api/products/barcode/616110000002');
  const oilBefore = r.data.quantity;
  r = await req('POST', `/api/sales/${toReverse.id}/reverse`, { reason: 'Test reversal' });
  check('14c. Sale reversal recorded (not deleted)', r.data.status === 'REVERSED' && !!r.data.reversal_reason);
  r = await req('GET', '/api/products/barcode/616110000002');
  check('14d. Reversal restores stock', eq(r.data.quantity, oilBefore + 1));

  // Stock movements recorded
  r = await req('GET', '/api/stock/movements?type=MILK_GOODS');
  check('17c. Milk goods stock movement recorded with previous/new stock',
    r.data.length >= 1 && r.data[0].previous_stock - r.data[0].new_stock === 3);
  r = await req('POST', '/api/stock/adjust', { product_id: oil.id, type: 'RECEIVED', quantity: 5, note: 'Delivery' });
  check('8d. Stock received increases quantity', r.status === 200);
  r = await req('POST', '/api/stock/adjust', { product_id: oil.id, type: 'DAMAGED', quantity: 9999 });
  check('8e. Damaged beyond stock rejected', r.status === 400);

  // 21. Reports + dashboard real figures
  r = await req('GET', '/api/reports');
  check('21a. Reports return sales/payments/credit/stock/milk sections',
    !!(r.data.sales && r.data.payments && r.data.credit && r.data.stock && r.data.milk));
  check('21b. Report M-PESA references include recorded codes',
    r.data.payments.mpesa_references.some((p) => p.mpesa_code === 'QKTEST1234'));
  r = await req('GET', '/api/dashboard');
  check('21c. Dashboard aggregates from real records',
    r.data.sales_today > 0 && r.data.outstanding_debts >= 495 && r.data.charts.daily.length === 14);

  // 22. Permissions: cashier cannot manage users/settings/reports
  r = await req('POST', '/api/users', { name: 'Cashier One', username: 'cashier1',
    password: 'CashierPass1', role: 'cashier' });
  check('22a. Owner creates cashier', r.status === 200);
  const ownerCookie = cookie; cookie = '';
  r = await req('POST', '/api/login', { username: 'cashier1', password: 'CashierPass1' }, false);
  check('22b. Cashier login works', r.status === 200);
  r = await req('GET', '/api/users');
  check('22c. Cashier denied user management (403)', r.status === 403);
  r = await req('PUT', '/api/settings', { shop_name: 'Hacked' });
  check('22d. Cashier denied settings change (403)', r.status === 403);
  r = await req('GET', '/api/reports');
  check('22e. Cashier denied reports (403)', r.status === 403);
  r = await req('POST', '/api/sales', { items: [{ product_id: sugar.id, quantity: 1 }],
    discount: 50, payments: [{ method: 'cash', amount: 100 }] });
  check('22f. Cashier denied discount (403)', r.status === 403);
  cookie = ownerCookie;
  // Deactivate cashier
  r = await req('GET', '/api/users');
  const cashier = r.data.find((u) => u.username === 'cashier1');
  await req('PUT', `/api/users/${cashier.id}`, { active: false });
  cookie = '';
  r = await req('POST', '/api/login', { username: 'cashier1', password: 'CashierPass1' }, false);
  check('22g. Deactivated user cannot log in', r.status === 401);
  cookie = ownerCookie;

  // Audit log
  r = await req('GET', '/api/audit-logs');
  check('22h. Audit log records actions with admin', r.data.length > 10 &&
    r.data.some((a) => a.action === 'SALE') && r.data.some((a) => a.action === 'MILK_GOODS'));

  // Settings update
  r = await req('PUT', '/api/settings', { shop_phone: '0700000000', shop_location: 'Test Town' });
  check('18b. Settings saved', r.data.shop_phone === '0700000000');


  // 24. M-PESA Prompt page (mock gateway via PAYHOST_API_BASE)
  r = await req('GET', '/api/mpesa/prompts');
  check('24a. Prompt history loads, not configured yet', r.status === 200 && r.data.configured === false && Array.isArray(r.data.prompts));
  r = await req('POST', '/api/mpesa/prompt', { phone: '12345', amount: 100 });
  check('24b. Invalid phone rejected', r.status === 400);
  r = await req('POST', '/api/mpesa/prompt', { phone: '0712345678', amount: 0 });
  check('24c. Amount below KSh 1 rejected', r.status === 400);
  r = await req('POST', '/api/mpesa/prompt', { phone: '0712345678', amount: 100 });
  check('24d. Prompt without API key gives setup message', r.status === 400 && /not set up/i.test(r.data.error || ''));

  const http = require('http');
  let statusCalls = 0, stkHeaders = null, stkBody = null;
  const mock = http.createServer((mreq, mres) => {
    let body = ''; mreq.on('data', (c) => body += c); mreq.on('end', () => {
      mres.setHeader('Content-Type', 'application/json');
      if (mreq.url === '/api/v2/b2c/stk') {
        stkHeaders = mreq.headers; stkBody = JSON.parse(body || '{}');
        mres.end(JSON.stringify({ success: true, requestId: 'req-test-1', transactionId: '381',
          checkoutRequestId: 'ws_CO_test', status: 'pending', paymentStatus: 'pending', dispatchStatus: 'sent' }));
      } else if (mreq.url.startsWith('/api/v2/b2c/status')) {
        statusCalls++;
        mres.end(JSON.stringify(statusCalls < 2
          ? { success: true, status: 'pending', paymentStatus: 'pending', dispatchStatus: 'sent' }
          : { success: true, status: 'completed', paymentStatus: 'completed', receipt: 'QKTEST9999', resultDesc: 'Success' }));
      } else if (mreq.url === '/api/v2/b2c/accounts') {
        mres.end(JSON.stringify({ success: true, accounts: [{ payment_account_id: 9, type: 'bank_paybill', name: 'Main' }] }));
      } else { mres.statusCode = 404; mres.end('{}'); }
    });
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  process.env.PAYHOST_API_BASE = `http://127.0.0.1:${mock.address().port}`;

  process.env.PAYHOST_API_KEY='test-key-1234'; process.env.PAYHOST_API_SECRET='test-secret-xyz';
  r = await req('GET', '/api/settings');
  check('24e. Env gateway keys configured; response masks them', r.data.mpesa_prompt_configured===true && r.data.mpesa_api_key===undefined && r.data.mpesa_api_secret===undefined);
  r = await req('GET', '/api/settings');
  check('24f. Settings never return full gateway keys', !JSON.stringify(r.data).includes('test-secret-xyz'));

  r = await req('POST', '/api/mpesa/prompt', { phone: '0712345678', amount: 250.5 });
  check('24e2. Non-whole amount rejected', r.status === 400);
  r = await req('POST', '/api/mpesa/prompt', { phone: '0712345678', amount: 70001 });
  check('24e3. Amount above 70,000 rejected', r.status === 400);
  r = await req('GET', '/api/mpesa/accounts');
  check('24e4. Test connection lists gateway accounts', r.status === 200 && r.data.accounts[0].payment_account_id === 9);
  r = await req('POST', '/api/mpesa/prompt', { phone: '0712345678', amount: 250, reference: 'TEST-REFERENCE-LONG', description: 'A very long description here' });
  const promptId = r.data.prompt && r.data.prompt.id;
  check('24g. Prompt sent via gateway, saved PENDING with +254 phone',
    r.status === 200 && r.data.prompt.status === 'PENDING' && r.data.prompt.phone === '+254712345678');
  check('24h. Gateway got API key/secret/idempotency headers + body',
    stkHeaders['x-api-key'] === 'test-key-1234' && stkHeaders['x-api-secret'] === 'test-secret-xyz' &&
    !!stkHeaders['idempotency-key'] && stkBody.phone_number === '+254712345678' && stkBody.amount_kes === 250 &&
    stkBody.reference.length <= 12 && stkBody.description.length <= 13 && stkBody.payment_account_id === undefined);
  r = await req('GET', `/api/mpesa/prompts/${promptId}/status`);
  check('24i. Callback not yet arrived: still PENDING', r.data.prompt.status === 'PENDING');
  r = await req('GET', `/api/mpesa/prompts/${promptId}/status`);
  check('24j. Callback confirmation: COMPLETED with receipt saved',
    r.data.prompt.status === 'COMPLETED' && r.data.prompt.receipt === 'QKTEST9999');
  r = await req('GET', '/api/mpesa/prompts');
  check('24k. History shows completed prompt', r.data.prompts.some((x) => x.id === promptId && x.status === 'COMPLETED'));

  // Cashier can use prompts but cannot change gateway keys
  r = await req('GET', '/api/users');
  const cashier2 = r.data.find((u) => u.username === 'cashier1');
  await req('PUT', `/api/users/${cashier2.id}`, { active: true });
  const ownerCookie2 = cookie; cookie = '';
  r = await req('POST', '/api/login', { username: 'cashier1', password: 'CashierPass1' }, false);
  r = await req('GET', '/api/mpesa/prompts');
  check('24l. Cashier can open M-PESA Prompt page', r.status === 200);
  r = await req('PUT', '/api/settings', { mpesa_api_key: 'x' });
  check('24m. Frontend cannot change gateway keys (ignored)', r.status===403);
  cookie = ownerCookie2;
  await new Promise((resolve) => mock.close(resolve));
  delete process.env.PAYHOST_API_BASE; delete process.env.PAYHOST_API_KEY; delete process.env.PAYHOST_API_SECRET;

  // 23. Persistence after restart
  await stop();
  await start();
  cookie = '';
  r = await req('POST', '/api/login', { username: 'admin', password: 'ChangeMe123!' }, false);
  check('23a. Login still works after restart', r.status === 200);
  r = await req('GET', '/api/products/barcode/616110000001');
  check('23b. Products/stock persisted after restart', r.status === 200 && r.data.quantity > 0);
  r = await req('GET', `/api/credit-accounts/${acct1.id}`);
  check('23c. Paid credit history persisted after restart', r.data.status === 'PAID');
  r = await req('GET', '/api/settings');
  check('23d. Settings persisted after restart', r.data.shop_phone === '0700000000');

  await stop();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error('Test run crashed:', e); process.exit(1); });
