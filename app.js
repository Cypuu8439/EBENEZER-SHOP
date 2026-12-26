const $ = (s, r = document) => r.querySelector(s);
const money = n => `KSh ${Number(n || 0).toLocaleString('en-KE', {minimumFractionDigits:2,maximumFractionDigits:2})}`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY = 'ebenezer-demo-data';

const seed = {
  products: [
    {id:'p1',name:'Unga 2kg',unit:'packet',price:180,stock:30,barcode:''},
    {id:'p2',name:'Sugar 1kg',unit:'packet',price:180,stock:25,barcode:''},
    {id:'p3',name:'Milk 500ml',unit:'packet',price:65,stock:40,barcode:''},
    {id:'p4',name:'Bread',unit:'loaf',price:70,stock:20,barcode:''},
    {id:'p5',name:'Cooking oil 1L',unit:'bottle',price:320,stock:12,barcode:''}
  ],
  customers: [],
  sales: []
};

let state;
try {
  state = JSON.parse(localStorage.getItem(KEY)) || structuredClone(seed);
} catch {
  state = structuredClone(seed);
}

state.products ||= [];
state.sales ||= [];
state.customers ||= [];
state.products.forEach(p => p.barcode ||= '');

let page = 'dashboard';
let cart = [];
let scannerStream = null;
let scannerTimer = null;
let scannerActive = false;
let scannerCallback = null;
let lastScanned = '';
let lastScanTime = 0;

const save = () => localStorage.setItem(KEY, JSON.stringify(state));
const today = () => new Date().toLocaleDateString('en-CA');
const total = s => s.items.reduce((a,x) => a + x.qty*x.price, 0);
const balance = s => Math.max(0, Number(s.total)-Number(s.paid));

function toast(msg) {
  const t = $('#toast');
  if (!t) return alert(msg);
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2800);
}

function heading(title, sub, action='') {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${sub}</p></div>${action}</div>`;
}

function shell() {
  $('#app').innerHTML = `
  <header class="topbar">
    <div class="brand"><div class="brand-mark">E</div>
      <div><b>EBENEZER SHOP</b><small>PRIVATE SHOP MANAGEMENT</small></div>
    </div>
    <div class="top-actions"><span class="admin-pill"><i></i> Admin workspace</span>
    <button class="avatar">A</button></div>
  </header>
  <div class="layout">
    <aside class="sidebar">
      <div class="side-label">WORKSPACE</div>
      <button data-page="dashboard" class="nav active">▦ Dashboard</button>
      <button data-page="sale" class="nav">＋ New sale</button>
      <button data-page="products" class="nav">▤ Products & prices</button>
      <button data-page="debtors" class="nav">◉ Credit customers <b id="debt-count" class="nav-count">0</b></button>
      <button data-page="receipts" class="nav">▧ Receipts</button>
      <div class="sidebar-bottom"><div class="secure-icon">♙</div>
        <b>Private admin system</b>
        <small>Only authorized staff should use this workspace.</small>
      </div>
    </aside>
    <main>
      <div class="preview-banner"><span>PREVIEW MODE</span>
      Demo data is saved on this device only.</div>
      <div id="content"></div>
    </main>
  </div>
  <div id="modal-root"></div>
  <div id="toast" class="toast"></div>`;

  document.querySelectorAll('[data-page]').forEach(b => {
    b.onclick = () => go(b.dataset.page);
  });
  render();
}

function go(p) {
  closeModal();
  page = p;
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('active', b.dataset.page === p)
  );
  render();
}

function render() {
  const debt = $('#debt-count');
  if (debt) debt.textContent = state.sales.filter(s => balance(s)>0).length;

  if (page === 'dashboard') dashboard();
  if (page === 'sale') salePage();
  if (page === 'products') productsPage();
  if (page === 'debtors') debtorsPage();
  if (page === 'receipts') receiptsPage();
}

function status(s) {
  return balance(s)<=0
    ? '<span class="status paid">Paid</span>'
    : s.paid>0
      ? '<span class="status partial">Part paid</span>'
      : '<span class="status due">Credit due</span>';
}

function dashboard() {
  const day = state.sales.filter(s => s.date === today());
  const salesToday = day.reduce((a,s) => a+s.total,0);
  const due = state.sales.reduce((a,s) => a+balance(s),0);
  const cash = day.filter(s=>s.method==='cash').reduce((a,s)=>a+s.paid,0);
  const mpesa = day.filter(s=>s.method==='mpesa').reduce((a,s)=>a+s.paid,0);

  $('#content').innerHTML =
    heading('Dashboard','Welcome to your shop control centre.',
      '<button class="btn primary" id="dash-sale">＋ Record a sale</button>') +
    `<div class="stat-grid">
      <div class="stat-card"><span>Today's sales</span><b>${money(salesToday)}</b></div>
      <div class="stat-card"><span>Cash received today</span><b>${money(cash)}</b></div>
      <div class="stat-card"><span>M-PESA received today</span><b>${money(mpesa)}</b></div>
      <div class="stat-card"><span>Outstanding credit</span><b>${money(due)}</b></div>
    </div>
    <div class="dashboard-grid">
      <section class="panel">
        <div class="panel-head"><div><h2>Recent transactions</h2>
        <p>Latest recorded purchases</p></div>
        <button class="text-btn" id="all-receipts">View receipts →</button></div>
        ${state.sales.length ? `<div class="table-scroll"><table>
        <thead><tr><th>Receipt</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead>
        <tbody>${state.sales.slice().reverse().slice(0,6).map(s=>`
        <tr><td>${esc(s.ref)}</td><td>${esc(s.customer)}</td>
        <td>${money(s.total)}</td><td>${status(s)}</td></tr>`).join('')}</tbody>
        </table></div>` : '<div class="empty">No sales recorded yet.</div>'}
      </section>
      <section class="panel quick-panel">
        <div class="panel-head"><h2>Quick actions</h2></div>
        <button class="quick-action" id="q-sale">＋ New customer sale</button>
        <button class="quick-action" id="q-product">▤ Add or update products</button>
        <button class="quick-action" id="q-debt">◉ Credit customers</button>
        <div class="stock-note"><b>${state.products.length} products</b></div>
      </section>
    </div>`;

  $('#dash-sale').onclick = () => go('sale');
  $('#q-sale').onclick = () => go('sale');
  $('#q-product').onclick = () => go('products');
  $('#q-debt').onclick = () => go('debtors');
  $('#all-receipts').onclick = () => go('receipts');
}

/* PRODUCT REGISTRATION */

function productsPage() {
  $('#content').innerHTML =
    heading('Products & prices','Register products and their original printed barcodes.',
      '<button class="btn primary" id="add-product">＋ Add product</button>') +
    `<section class="panel">
      <div class="panel-head"><div><h2>Your shop price list</h2>
      <p>Each product can have its own barcode.</p></div>
      <span class="count-pill">${state.products.length} products</span></div>
      <div class="table-scroll"><table>
      <thead><tr><th>PRODUCT</th><th>BARCODE</th><th>UNIT</th><th>PRICE</th><th>STOCK</th><th>ACTION</th></tr></thead>
      <tbody>${state.products.map(p=>`
      <tr><td><b>${esc(p.name)}</b></td>
      <td>${esc(p.barcode || 'Not registered')}</td>
      <td>${esc(p.unit)}</td><td>${money(p.price)}</td>
      <td>${p.stock}</td>
      <td><button class="small-btn" data-edit="${p.id}">Edit</button></td></tr>
      `).join('') || '<tr><td colspan="6">No products yet.</td></tr>'}</tbody>
      </table></div>
    </section>`;

  $('#add-product').onclick = () => productModal();
  document.querySelectorAll('[data-edit]').forEach(b => {
    b.onclick = () => productModal(state.products.find(p=>p.id===b.dataset.edit));
  });
}

function productModal(p) {
  const editing = !!p;

  modal(`
    <div class="modal-head"><div class="modal-icon green">▤</div>
      <div><h2>${editing?'Update product':'Add a product'}</h2>
      <p>Use the barcode already printed on the product.</p></div>
    </div>
    <form id="product-form">
      <label class="field-label">Product name
        <input name="name" required value="${esc(p?.name||'')}" placeholder="e.g. Sugar 1kg">
      </label>
      <div class="form-two">
        <label class="field-label">Selling price (KSh)
          <input name="price" type="number" min="0" step="0.01" required value="${p?.price??''}">
        </label>
        <label class="field-label">Stock quantity
          <input name="stock" type="number" min="0" step="1" required value="${p?.stock??0}">
        </label>
      </div>
      <label class="field-label">Unit
        <input name="unit" value="${esc(p?.unit||'item')}" placeholder="packet, kg, loaf">
      </label>
      <label class="field-label">Product barcode
        <input id="product-barcode" name="barcode" value="${esc(p?.barcode||'')}" placeholder="Scan or enter existing barcode">
      </label>
      <button type="button" class="btn secondary full" id="scan-product">▦ Scan barcode using camera</button>
      <div class="modal-actions">
        <button type="button" class="btn secondary" id="cancel-modal">Cancel</button>
        <button class="btn primary">Save product</button>
      </div>
    </form>
  `);

  $('#cancel-modal').onclick = closeModal;
  $('#scan-product').onclick = () => {
    openBarcodeScanner(code => {
      $('#product-barcode').value = code;
    }, false);
  };

  $('#product-form').onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const barcode = String(f.get('barcode')||'').trim();

    if (barcode) {
      const duplicate = state.products.find(x =>
        x.barcode === barcode && x.id !== p?.id
      );
      if (duplicate) {
        toast('This barcode already belongs to '+duplicate.name);
        return;
      }
    }

    const v = {
      name:String(f.get('name')).trim(),
      price:Number(f.get('price')),
      stock:Number(f.get('stock')),
      unit:String(f.get('unit')).trim() || 'item',
      barcode
    };

    if (editing) Object.assign(p,v);
    else state.products.push({id:crypto.randomUUID(),...v});

    save();
    closeModal();
    render();
    toast('Product saved successfully.');
  };
}

/* SALES */

function salePage() {
  cart = [];

  $('#content').innerHTML =
    heading('Record a sale','Scan products or select them manually.') +
    `<div class="sale-layout">
      <section class="panel sale-main">
        <div class="section-title"><span class="step">1</span>
          <div><h2>Items purchased</h2><p>Scan each product one after another.</p></div>
        </div>

        <button class="btn primary full" id="start-sale-scanner">▦ START BARCODE SCANNING</button>
        <p class="fine-print">Keep scanning different products. The system adds them automatically.</p>

        <label class="field-label">Or select a product manually
          <select id="product-picker">
            <option value="">Select product...</option>
            ${state.products.map(p=>`<option value="${p.id}">${esc(p.name)} · ${money(p.price)}</option>`).join('')}
          </select>
        </label>

        <div id="cart-area"><div class="cart-empty">Your sale is empty.</div></div>
        <div class="sale-total"><span>Sale total</span><b id="sale-total">${money(0)}</b></div>
      </section>

      <section class="panel sale-side">
        <div class="section-title"><span class="step">2</span>
          <div><h2>Customer details</h2><p>Enter customer information.</p></div>
        </div>
        <label class="field-label">Customer name
          <input id="sale-customer" placeholder="Customer name">
        </label>
        <label class="field-label">Phone number
          <input id="sale-phone" inputmode="tel" placeholder="07XX XXX XXX">
        </label>
        <div class="divider"></div>
        <div class="section-title"><span class="step">3</span>
          <div><h2>Payment method</h2><p>Choose how the customer pays.</p></div>
        </div>
        <div class="payment-options">
          <label class="pay-option selected"><input type="radio" name="method" value="cash" checked><span>KSh</span><b>Cash</b></label>
          <label class="pay-option"><input type="radio" name="method" value="mpesa"><span>M</span><b>M-PESA</b></label>
          <label class="pay-option"><input type="radio" name="method" value="credit"><span>◷</span><b>Credit</b></label>
        </div>
        <div id="payment-extra"></div>
        <button class="btn primary full" id="complete-sale" disabled>Complete sale & generate receipt →</button>
        <p class="fine-print">M-PESA is currently a preview only. It does not send a real payment request.</p>
      </section>
    </div>`;

  $('#start-sale-scanner').onclick = () => {
    openBarcodeScanner(addScannedProduct, true);
  };

  $('#product-picker').onchange = e => {
    const p = state.products.find(x=>x.id===e.target.value);
    if (p) addScannedProduct(p.barcode || p.id, true);
    e.target.value = '';
  };

  document.querySelectorAll('input[name="method"]').forEach(r => {
    r.onchange = () => {
      document.querySelectorAll('.pay-option').forEach(x =>
        x.classList.toggle('selected',x.querySelector('input').checked)
      );
      paymentExtra();
    };
  });

  $('#sale-customer').oninput = validateSale;
  $('#sale-phone').oninput = validateSale;
  paymentExtra();
  drawCart();
  $('#complete-sale').onclick = completeSale;
}

function addScannedProduct(code, byId=false) {
  const value = String(code||'').trim();
  if (!value) return;

  const p = state.products.find(x =>
    byId ? x.id === value : String(x.barcode||'').trim() === value
  );

  if (!p) {
    toast('Barcode not registered. Add this product in Products first.');
    return;
  }

  const found = cart.find(x=>x.id===p.id);
  const nextQty = (found?.qty || 0) + 1;

  if (Number(p.stock) < nextQty) {
    toast('Not enough stock for '+p.name);
    return;
  }

  if (found) found.qty++;
  else cart.push({
    id:p.id,
    name:p.name,
    unit:p.unit,
    price:Number(p.price),
    qty:1
  });

  drawCart();
  toast(p.name+' added to sale.');
}

function drawCart() {
  const a = $('#cart-area');
  if (!a) return;

  if (!cart.length) {
    a.innerHTML = '<div class="cart-empty">Your sale is empty. Scan the first product.</div>';
  } else {
    a.innerHTML = `<div class="cart-list">${cart.map((x,i)=>`
      <div class="cart-row">
        <div class="cart-product"><b>${esc(x.name)}</b><small>${money(x.price)} / ${esc(x.unit)}</small></div>
        <div class="qty-control">
          <button data-minus="${i}">−</button><b>${x.qty}</b>
          <button data-plus="${i}">+</button>
        </div>
        <b class="line-total">${money(x.qty*x.price)}</b>
        <button class="remove" data-remove="${i}">×</button>
      </div>`).join('')}</div>`;
  }

  a.querySelectorAll('[data-minus]').forEach(b => b.onclick = () => {
    const i = Number(b.dataset.minus);
    cart[i].qty--;
    if (cart[i].qty <= 0) cart.splice(i,1);
    drawCart();
  });

  a.querySelectorAll('[data-plus]').forEach(b => b.onclick = () => {
    const i = Number(b.dataset.plus);
    const p = state.products.find(x=>x.id===cart[i].id);
    if (p && cart[i].qty >= Number(p.stock)) {
      toast('Stock limit reached.');
      return;
    }
    cart[i].qty++;
    drawCart();
  });

  a.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
    cart.splice(Number(b.dataset.remove),1);
    drawCart();
  });

  $('#sale-total').textContent = money(cart.reduce((s,x)=>s+x.qty*x.price,0));
  validateSale();
}

function paymentExtra() {
  const method = $('input[name="method"]:checked')?.value;
  const el = $('#payment-extra');
  if (!el) return;

  el.innerHTML = method==='mpesa'
    ? `<div class="payment-hint mpesa-hint"><b>M-PESA payment</b>
       <label class="field-label">M-PESA phone number
       <input id="mpesa-phone" inputmode="tel" placeholder="07XX XXX XXX"></label>
       <small>Preview only. Real STK Push needs Daraja integration.</small></div>`
    : method==='credit'
      ? `<div class="payment-hint credit-hint"><b>Customer credit</b>
         <label class="field-label">Repayment due date
         <input id="due-date" type="date" min="${today()}"></label></div>`
      : '';

  $('#mpesa-phone')?.addEventListener('input',validateSale);
  validateSale();
}

function validateSale() {
  const b = $('#complete-sale');
  if (!b) return;
  const m = $('input[name="method"]:checked')?.value;
  const name = $('#sale-customer')?.value.trim();
  const phone = $('#mpesa-phone')?.value.trim();
  b.disabled = !cart.length || (m==='credit' && !name) || (m==='mpesa' && !phone);
}

function completeSale() {
  const method = $('input[name="method"]:checked').value;
  const customer = $('#sale-customer').value.trim();
  const phone = method==='mpesa'
    ? $('#mpesa-phone')?.value.trim()
    : $('#sale-phone').value.trim();

  if (method==='mpesa') {
    modal(`<div class="modal-head"><h2>M-PESA not connected</h2></div>
      <p>Real STK Push is not connected. No payment has been sent or confirmed.</p>
      <button class="btn secondary full" id="mpesa-close">Back to sale</button>`);
    $('#mpesa-close').onclick = closeModal;
    return;
  }

  if (method==='credit' && !customer) {
    toast('Enter the customer's name.');
    return;
  }

  const insufficient = cart.find(x => {
    const p = state.products.find(z=>z.id===x.id);
    return p && Number(p.stock)<x.qty;
  });

  if (insufficient) {
    toast('Insufficient stock: '+insufficient.name);
    return;
  }

  const t = cart.reduce((s,x)=>s+x.qty*x.price,0);
  let cust = null;

  if (customer) {
    cust = state.customers.find(c=>c.name.toLowerCase()===customer.toLowerCase());
    if (!cust) {
      cust = {id:crypto.randomUUID(),name:customer,phone};
      state.customers.push(cust);
    }
  }

  const sale = {
    id:crypto.randomUUID(),
    ref:'ES-'+Date.now().toString().slice(-8),
    date:today(),
    created:new Date().toISOString(),
    customer:customer || 'Walk-in customer',
    phone,
    customerId:cust?.id || null,
    method,
    total:t,
    paid:method==='cash'?t:0,
    dueDate:method==='credit'?($('#due-date')?.value||''):'',
    items:cart.map(x=>({...x}))
  };

  cart.forEach(x => {
    const p = state.products.find(z=>z.id===x.id);
    if (p) p.stock = Math.max(0,Number(p.stock)-x.qty);
  });

  state.sales.push(sale);
  cart = [];
  save();
  page = 'receipts';
  render();
  showReceipt(sale);
}

/* DEBTORS */

function debtorsPage() {
  const rows = state.sales.filter(s=>balance(s)>0);
  const sum = rows.reduce((a,s)=>a+balance(s),0);

  $('#content').innerHTML =
    heading('Credit customers','Customers with outstanding balances.') +
    `<div class="stat-grid">
      <div class="stat-card"><span>Outstanding balance</span><b>${money(sum)}</b></div>
      <div class="stat-card"><span>Customers owing</span><b>${new Set(rows.map(s=>s.customer)).size}</b></div>
      <div class="stat-card"><span>Credit transactions</span><b>${rows.length}</b></div>
    </div>
    <section class="panel"><div class="panel-head"><h2>People who have borrowed</h2></div>
    ${rows.length ? `<div class="table-scroll"><table>
    <thead><tr><th>CUSTOMER</th><th>PHONE</th><th>RECEIPT</th><th>OWING</th><th></th></tr></thead>
    <tbody>${rows.map(s=>`<tr><td>${esc(s.customer)}</td><td>${esc(s.phone||'—')}</td>
    <td>${esc(s.ref)}</td><td>${money(balance(s))}</td>
    <td><button class="small-btn" data-debt="${s.id}">View / repay</button></td></tr>`).join('')}</tbody>
    </table></div>` : '<div class="empty">No outstanding credit.</div>'}</section>`;

  document.querySelectorAll('[data-debt]').forEach(b => {
    b.onclick = () => debtModal(state.sales.find(s=>s.id===b.dataset.debt));
  });
}

function debtModal(s) {
  modal(`<div class="modal-head"><h2>${esc(s.customer)}</h2><p>${esc(s.ref)}</p></div>
    <div class="debt-summary">
      <div><span>Original purchase</span><b>${money(s.total)}</b></div>
      <div><span>Paid so far</span><b>${money(s.paid)}</b></div>
      <div><span>Outstanding</span><b>${money(balance(s))}</b></div>
    </div>
    <h3 class="modal-subhead">Items borrowed</h3>
    <div c
