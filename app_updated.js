/*
 * EBENEZER SHOP - app.js
 * Existing shop workflows plus Milk Supplier Records.
 * Data is stored in this browser's localStorage under the existing key.
 */
const $ = (s, r = document) => r.querySelector(s);
const money = n => `KSh ${Number(n || 0).toLocaleString('en-KE', {minimumFractionDigits:2,maximumFractionDigits:2})}`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY = 'ebenezer-demo-data';
const uid = () => (crypto?.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`);

const seed = {
  products: [
    {id:'p1',name:'Unga 2kg',unit:'packet',price:180,stock:30,barcode:''},
    {id:'p2',name:'Sugar 1kg',unit:'packet',price:180,stock:25,barcode:''},
    {id:'p3',name:'Milk 500ml',unit:'packet',price:65,stock:40,barcode:''},
    {id:'p4',name:'Bread',unit:'loaf',price:70,stock:20,barcode:''},
    {id:'p5',name:'Cooking oil 1L',unit:'bottle',price:320,stock:12,barcode:''}
  ],
  customers: [], sales: [], milkSuppliers: [], milkWeeks: []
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
state.milkSuppliers ||= [];
state.milkWeeks ||= [];
state.products.forEach(p => p.barcode ||= '');
state.milkWeeks.forEach(w => { w.deliveries ||= []; w.deductions ||= []; w.payments ||= []; });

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
const total = s => (s.items || []).reduce((a,x) => a + Number(x.qty || 0)*Number(x.price || 0), 0);
const balance = s => Math.max(0, Number(s.total || 0)-Number(s.paid || 0));
const dateObj = d => { const [y,m,day] = String(d).split('-').map(Number); return new Date(y,(m||1)-1,day||1); };
const dateKey = d => { const x = new Date(d.getFullYear(),d.getMonth(),d.getDate()); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
const mondayOf = d => { const x = new Date(d.getFullYear(),d.getMonth(),d.getDate()); x.setDate(x.getDate() - ((x.getDay()+6)%7)); return x; };
const weekStartFor = d => dateKey(mondayOf(dateObj(d)));
const weekEndFor = start => { const x=dateObj(start); x.setDate(x.getDate()+6); return dateKey(x); };
const fmtDate = d => d ? dateObj(d).toLocaleDateString('en-KE',{day:'2-digit',month:'short',year:'numeric'}) : '—';
const currentWeekStart = () => weekStartFor(today());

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
  <header class="topbar"><div class="brand"><div class="brand-mark">E</div><div><b>EBENEZER SHOP</b><small>PRIVATE SHOP MANAGEMENT</small></div></div>
    <div class="top-actions"><span class="admin-pill"><i></i> Admin workspace</span><button class="avatar" type="button">A</button></div>
  </header>
  <div class="layout"><aside class="sidebar"><div class="side-label">WORKSPACE</div>
    <button data-page="dashboard" class="nav active">▦ Dashboard</button>
    <button data-page="sale" class="nav">＋ New sale</button>
    <button data-page="products" class="nav">▤ Products & prices</button>
    <button data-page="debtors" class="nav">◉ Credit customers <b id="debt-count" class="nav-count">0</b></button>
    <button data-page="milk" class="nav">🥛 Milk suppliers <b id="milk-count" class="nav-count">0</b></button>
    <button data-page="receipts" class="nav">▧ Receipts</button>
    <div class="sidebar-bottom"><div class="secure-icon">♙</div><b>Private admin system</b><small>Only authorized staff should use this workspace.</small></div>
  </aside><main><div class="preview-banner"><span>PREVIEW MODE</span> Demo data is saved on this device only.</div><div id="content"></div></main></div>
  <div id="modal-root"></div><div id="toast" class="toast"></div>`;
  document.querySelectorAll('[data-page]').forEach(b => b.onclick = () => go(b.dataset.page));
  render();
}
function go(p) {
  closeModal(); page=p;
  document.querySelectorAll('.nav').forEach(b => b.classList.toggle('active',b.dataset.page===p));
  render();
}
function render() {
  const debt=$('#debt-count'); if(debt) debt.textContent=state.sales.filter(s=>balance(s)>0).length;
  const milk=$('#milk-count'); if(milk) milk.textContent=state.milkWeeks.filter(w=>milkBalance(w)>0).length;
  if(page==='dashboard') dashboard();
  if(page==='sale') salePage();
  if(page==='products') productsPage();
  if(page==='debtors') debtorsPage();
  if(page==='milk') milkPage();
  if(page==='receipts') receiptsPage();
}
function status(s) { return balance(s)<=0 ? '<span class="status paid">Paid</span>' : Number(s.paid)>0 ? '<span class="status partial">Part paid</span>' : '<span class="status due">Credit due</span>'; }

/* DASHBOARD */
function dashboard() {
  const day=state.sales.filter(s=>s.date===today());
  const salesToday=day.reduce((a,s)=>a+Number(s.total||0),0);
  const due=state.sales.reduce((a,s)=>a+balance(s),0);
  const cash=day.filter(s=>s.method==='cash').reduce((a,s)=>a+Number(s.paid||0),0);
  const mpesa=day.filter(s=>s.method==='mpesa').reduce((a,s)=>a+Number(s.paid||0),0);
  const milkDue=state.milkWeeks.reduce((a,w)=>a+milkBalance(w),0);
  $('#content').innerHTML=heading('Dashboard','Welcome to your shop control centre.','<button class="btn primary" id="dash-sale">＋ Record a sale</button>')+
    `<div class="stat-grid"><div class="stat-card"><span>Today’s sales</span><b>${money(salesToday)}</b></div><div class="stat-card"><span>Cash received today</span><b>${money(cash)}</b></div><div class="stat-card"><span>M-PESA received today</span><b>${money(mpesa)}</b></div><div class="stat-card"><span>Outstanding shop credit</span><b>${money(due)}</b></div></div>
    <div class="stat-grid"><div class="stat-card"><span>Milk supplier balance</span><b>${money(milkDue)}</b></div><div class="stat-card"><span>Registered milk suppliers</span><b>${state.milkSuppliers.length}</b></div></div>
    <div class="dashboard-grid"><section class="panel"><div class="panel-head"><div><h2>Recent transactions</h2><p>Latest recorded purchases</p></div><button class="text-btn" id="all-receipts">View receipts →</button></div>
    ${state.sales.length?`<div class="table-scroll"><table><thead><tr><th>Receipt</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead><tbody>${state.sales.slice().reverse().slice(0,6).map(s=>`<tr><td>${esc(s.ref)}</td><td>${esc(s.customer)}</td><td>${money(s.total)}</td><td>${status(s)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No sales recorded yet.</div>'}</section>
    <section class="panel quick-panel"><div class="panel-head"><h2>Quick actions</h2></div><button class="quick-action" id="q-sale">＋ New customer sale</button><button class="quick-action" id="q-product">▤ Add or update products</button><button class="quick-action" id="q-debt">◉ Credit customers</button><button class="quick-action" id="q-milk">🥛 Milk supplier records</button><div class="stock-note"><b>${state.products.length} products</b></div></section></div>`;
  $('#dash-sale').onclick=()=>go('sale'); $('#q-sale').onclick=()=>go('sale'); $('#q-product').onclick=()=>go('products'); $('#q-debt').onclick=()=>go('debtors'); $('#q-milk').onclick=()=>go('milk'); $('#all-receipts').onclick=()=>go('receipts');
}

/* PRODUCTS */
function productsPage() {
  $('#content').innerHTML=heading('Products & prices','Register products and their original printed barcodes.','<button class="btn primary" id="add-product">＋ Add product</button>')+
    `<section class="panel"><div class="panel-head"><div><h2>Your shop price list</h2><p>Each product can have its own barcode.</p></div><span class="count-pill">${state.products.length} products</span></div><div class="table-scroll"><table><thead><tr><th>PRODUCT</th><th>BARCODE</th><th>UNIT</th><th>PRICE</th><th>STOCK</th><th>ACTION</th></tr></thead><tbody>${state.products.map(p=>`<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.barcode||'Not registered')}</td><td>${esc(p.unit)}</td><td>${money(p.price)}</td><td>${Number(p.stock||0)}</td><td><button class="small-btn" data-edit="${p.id}">Edit</button></td></tr>`).join('')||'<tr><td colspan="6">No products yet.</td></tr>'}</tbody></table></div></section>`;
  $('#add-product').onclick=()=>productModal(); document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>productModal(state.products.find(p=>p.id===b.dataset.edit)));
}
function productModal(p) {
  const editing=!!p;
  modal(`<div class="modal-head"><div class="modal-icon green">▤</div><div><h2>${editing?'Update product':'Add a product'}</h2><p>Use the barcode already printed on the product.</p></div></div><form id="product-form"><label class="field-label">Product name<input name="name" required value="${esc(p?.name||'')}" placeholder="e.g. Sugar 1kg"></label><div class="form-two"><label class="field-label">Selling price (KSh)<input name="price" type="number" min="0" step="0.01" required value="${p?.price??''}"></label><label class="field-label">Stock quantity<input name="stock" type="number" min="0" step="1" required value="${p?.stock??0}"></label></div><label class="field-label">Unit<input name="unit" value="${esc(p?.unit||'item')}" placeholder="packet, kg, loaf"></label><label class="field-label">Product barcode<input id="product-barcode" name="barcode" value="${esc(p?.barcode||'')}" placeholder="Scan or enter existing barcode"></label><button type="button" class="btn secondary full" id="scan-product">▦ Scan barcode using camera</button><div class="modal-actions"><button type="button" class="btn secondary" id="cancel-modal">Cancel</button><button class="btn primary">Save product</button></div></form>`);
  $('#cancel-modal').onclick=closeModal; $('#scan-product').onclick=()=>openBarcodeScanner(code=>$('#product-barcode').value=code,false);
  $('#product-form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),barcode=String(f.get('barcode')||'').trim();if(barcode){const dup=state.products.find(x=>x.barcode===barcode&&x.id!==p?.id);if(dup)return toast('This barcode already belongs to '+dup.name);}const v={name:String(f.get('name')).trim(),price:Number(f.get('price')),stock:Number(f.get('stock')),unit:String(f.get('unit')).trim()||'item',barcode};if(editing)Object.assign(p,v);else state.products.push({id:uid(),...v});save();closeModal();render();toast('Product saved successfully.');};
}

/* SALES */
function salePage() {
  cart=[];
  $('#content').innerHTML=heading('Record a sale','Scan products or select them manually.')+`<div class="sale-layout"><section class="panel sale-main"><div class="section-title"><span class="step">1</span><div><h2>Items purchased</h2><p>Scan each product one after another.</p></div></div><button class="btn primary full" id="start-sale-scanner">▦ START BARCODE SCANNING</button><p class="fine-print">Keep scanning different products. The system adds them automatically.</p><label class="field-label">Or select a product manually<select id="product-picker"><option value="">Select product...</option>${state.products.map(p=>`<option value="${p.id}">${esc(p.name)} · ${money(p.price)}</option>`).join('')}</select></label><div id="cart-area"><div class="cart-empty">Your sale is empty.</div></div><div class="sale-total"><span>Sale total</span><b id="sale-total">${money(0)}</b></div></section><section class="panel sale-side"><div class="section-title"><span class="step">2</span><div><h2>Customer details</h2><p>Enter customer information.</p></div></div><label class="field-label">Customer name<input id="sale-customer" placeholder="Customer name"></label><label class="field-label">Phone number<input id="sale-phone" inputmode="tel" placeholder="07XX XXX XXX"></label><div class="divider"></div><div class="section-title"><span class="step">3</span><div><h2>Payment method</h2><p>Choose how the customer pays.</p></div></div><div class="payment-options"><label class="pay-option selected"><input type="radio" name="method" value="cash" checked><span>KSh</span><b>Cash</b></label><label class="pay-option"><input type="radio" name="method" value="mpesa"><span>M</span><b>M-PESA</b></label><label class="pay-option"><input type="radio" name="method" value="credit"><span>◷</span><b>Credit</b></label></div><div id="payment-extra"></div><button class="btn primary full" id="complete-sale" disabled>Complete sale & generate receipt →</button><p class="fine-print">M-PESA is currently a preview only. It does not send a real payment request.</p></section></div>`;
  $('#start-sale-scanner').onclick=()=>openBarcodeScanner(addScannedProduct,true);
  $('#product-picker').onchange=e=>{const p=state.products.find(x=>x.id===e.target.value);if(p)addScannedProduct(p.id,true);e.target.value='';};
  document.querySelectorAll('input[name="method"]').forEach(r=>r.onchange=()=>{document.querySelectorAll('.pay-option').forEach(x=>x.classList.toggle('selected',x.querySelector('input').checked));paymentExtra();});
  $('#sale-customer').oninput=validateSale; $('#sale-phone').oninput=validateSale; paymentExtra(); drawCart(); $('#complete-sale').onclick=completeSale;
}
function addScannedProduct(code,byId=false) {
  const value=String(code||'').trim();if(!value)return;
  const p=state.products.find(x=>byId?x.id===value:String(x.barcode||'').trim()===value);
  if(!p)return toast('Barcode not registered. Add this product in Products first.');
  const found=cart.find(x=>x.id===p.id),next=(found?.qty||0)+1;
  if(Number(p.stock)<next)return toast('Not enough stock for '+p.name);
  if(found)found.qty++;else cart.push({id:p.id,name:p.name,unit:p.unit,price:Number(p.price),qty:1});drawCart();toast(p.name+' added to sale.');
}
function drawCart() {
  const a=$('#cart-area');if(!a)return;
  if(!cart.length)a.innerHTML='<div class="cart-empty">Your sale is empty. Scan the first product.</div>';
  else a.innerHTML=`<div class="cart-list">${cart.map((x,i)=>`<div class="cart-row"><div class="cart-product"><b>${esc(x.name)}</b><small>${money(x.price)} / ${esc(x.unit)}</small></div><div class="qty-control"><button data-minus="${i}">−</button><b>${x.qty}</b><button data-plus="${i}">+</button></div><b class="line-total">${money(x.qty*x.price)}</b><button class="remove" data-remove="${i}">×</button></div>`).join('')}</div>`;
  a.querySelectorAll('[data-minus]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.minus);cart[i].qty--;if(cart[i].qty<=0)cart.splice(i,1);drawCart();});
  a.querySelectorAll('[data-plus]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.plus),p=state.products.find(x=>x.id===cart[i].id);if(p&&cart[i].qty>=Number(p.stock))return toast('Stock limit reached.');cart[i].qty++;drawCart();});
  a.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{cart.splice(Number(b.dataset.remove),1);drawCart();});
  $('#sale-total').textContent=money(cart.reduce((s,x)=>s+x.qty*x.price,0));validateSale();
}
function paymentExtra() {
  const method=$('input[name="method"]:checked')?.value,el=$('#payment-extra');if(!el)return;
  el.innerHTML=method==='mpesa'?`<div class="payment-hint mpesa-hint"><b>M-PESA payment</b><label class="field-label">M-PESA phone number<input id="mpesa-phone" inputmode="tel" placeholder="07XX XXX XXX"></label><small>Preview only. Real STK Push needs Daraja integration.</small></div>`:method==='credit'?`<div class="payment-hint credit-hint"><b>Customer credit</b><label class="field-label">Repayment due date<input id="due-date" type="date" min="${today()}"></label></div>`:'';
  $('#mpesa-phone')?.addEventListener('input',validateSale);validateSale();
}
function validateSale(){const b=$('#complete-sale');if(!b)return;const m=$('input[name="method"]:checked')?.value,name=$('#sale-customer')?.value.trim(),phone=$('#mpesa-phone')?.value.trim();b.disabled=!cart.length||(m==='credit'&&!name)||(m==='mpesa'&&!phone);}
function completeSale(){
  const method=$('input[name="method"]:checked').value,customer=$('#sale-customer').value.trim(),phone=method==='mpesa'?$('#mpesa-phone')?.value.trim():$('#sale-phone').value.trim();
  if(method==='mpesa'){modal(`<div class="modal-head"><h2>M-PESA not connected</h2></div><p>Real STK Push is not connected. No payment has been sent or confirmed.</p><button class="btn secondary full" id="mpesa-close">Back to sale</button>`);$('#mpesa-close').onclick=closeModal;return;}
  if(method==='credit'&&!customer)return toast('Enter the customer’s name.');
  const insufficient=cart.find(x=>{const p=state.products.find(z=>z.id===x.id);return p&&Number(p.stock)<x.qty;});if(insufficient)return toast('Insufficient stock: '+insufficient.name);
  const t=cart.reduce((s,x)=>s+x.qty*x.price,0);let cust=null;
  if(customer){cust=state.customers.find(c=>c.name.toLowerCase()===customer.toLowerCase());if(!cust){cust={id:uid(),name:customer,phone};state.customers.push(cust);}else if(phone)cust.phone=phone;}
  const sale={id:uid(),ref:'ES-'+Date.now().toString().slice(-8),date:today(),created:new Date().toISOString(),customer:customer||'Walk-in customer',phone,customerId:cust?.id||null,method,total:t,paid:method==='cash'?t:0,dueDate:method==='credit'?($('#due-date')?.value||''):'',items:cart.map(x=>({...x})),payments:method==='cash'?[{date:today(),amount:t,method:'cash'}]:[]};
  cart.forEach(x=>{const p=state.products.find(z=>z.id===x.id);if(p)p.stock=Math.max(0,Number(p.stock)-x.qty);});state.sales.push(sale);cart=[];save();page='receipts';render();showReceipt(sale);
}

/* SHOP DEBTORS */
function debtorsPage(){const rows=state.sales.filter(s=>balance(s)>0),sum=rows.reduce((a,s)=>a+balance(s),0);$('#content').innerHTML=heading('Credit customers','Customers with outstanding balances.')+`<div class="stat-grid"><div class="stat-card"><span>Outstanding balance</span><b>${money(sum)}</b></div><div class="stat-card"><span>Customers owing</span><b>${new Set(rows.map(s=>s.customer)).size}</b></div><div class="stat-card"><span>Credit transactions</span><b>${rows.length}</b></div></div><section class="panel"><div class="panel-head"><h2>People who have borrowed</h2></div>${rows.length?`<div class="table-scroll"><table><thead><tr><th>CUSTOMER</th><th>PHONE</th><th>RECEIPT</th><th>OWING</th><th></th></tr></thead><tbody>${rows.map(s=>`<tr><td>${esc(s.customer)}</td><td>${esc(s.phone||'—')}</td><td>${esc(s.ref)}</td><td>${money(balance(s))}</td><td><button class="small-btn" data-debt="${s.id}">View / repay</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No outstanding credit.</div>'}</section>`;document.querySelectorAll('[data-debt]').forEach(b=>b.onclick=()=>debtModal(state.sales.find(s=>s.id===b.dataset.debt)));}
function debtModal(s){if(!s)return;modal(`<div class="modal-head"><h2>${esc(s.customer)}</h2><p>${esc(s.ref)}</p></div><div class="debt-summary"><div><span>Original purchase</span><b>${money(s.total)}</b></div><div><span>Paid so far</span><b>${money(s.paid)}</b></div><div><span>Outstanding</span><b>${money(balance(s))}</b></div></div><h3 class="modal-subhead">Items borrowed</h3><div class="table-scroll"><table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${(s.items||[]).map(x=>`<tr><td>${esc(x.name)}</td><td>${x.qty}</td><td>${money(x.price)}</td><td>${money(x.qty*x.price)}</td></tr>`).join('')}</tbody></table></div><h3 class="modal-subhead">Record repayment</h3><form id="repay-form"><label class="field-label">Amount received (KSh)<input name="amount" type="number" min="0.01" max="${balance(s)}" step="0.01" required></label><label class="field-label">Payment method<select name="method"><option value="cash">Cash</option><option value="mpesa">M-PESA (received)</option></select></label><div class="modal-actions"><button type="button" class="btn secondary" id="cancel-modal">Close</button><button class="btn primary">Save repayment</button></div></form>`);$('#cancel-modal').onclick=closeModal;$('#repay-form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),amount=Number(f.get('amount'));if(!(amount>0)||amount>balance(s))return toast('Enter a valid amount not above the balance.');s.paid=Number(s.paid||0)+amount;s.payments||=[];s.payments.push({date:today(),amount,method:String(f.get('method'))});save();closeModal();render();toast(balance(s)<=0?'Credit fully paid.':'Repayment recorded.');};}

/* MILK SUPPLIER RECORDS */
function supplierName(id){return state.milkSuppliers.find(s=>s.id===id)?.name||'Unknown supplier';}
function weekDeliveriesTotal(w){return (w.deliveries||[]).reduce((a,d)=>a+Number(d.cups||0)*Number(d.rate||0),0);}
function weekDeductionsTotal(w){return (w.deductions||[]).reduce((a,d)=>a+Number(d.qty||0)*Number(d.price||0),0);}
function weekPaymentsTotal(w){return (w.payments||[]).reduce((a,p)=>a+Number(p.amount||0),0);}
function milkGross(w){return weekDeliveriesTotal(w);}
function milkNet(w){return Math.max(0,milkGross(w)-weekDeductionsTotal(w));}
function milkBalance(w){return Math.max(0,milkNet(w)-weekPaymentsTotal(w));}
function getOrCreateWeek(supplierId,start=currentWeekStart()) {let w=state.milkWeeks.find(x=>x.supplierId===supplierId&&x.weekStart===start);if(!w){w={id:uid(),supplierId,weekStart:start,weekEnd:weekEndFor(start),deliveries:[],deductions:[],payments:[],created:new Date().toISOString()};state.milkWeeks.push(w);save();}return w;}
function milkPage(){
  const due=state.milkWeeks.reduce((a,w)=>a+milkBalance(w),0),thisStart=currentWeekStart();
  $('#content').innerHTML=heading('Milk supplier records','Record daily milk deliveries from Monday to Sunday, deductions for shop goods, and Sunday settlements.','<button class="btn primary" id="add-supplier">＋ Add supplier</button>')+
    `<div class="stat-grid"><div class="stat-card"><span>Registered suppliers</span><b>${state.milkSuppliers.length}</b></div><div class="stat-card"><span>Unsettled supplier balance</span><b>${money(due)}</b></div><div class="stat-card"><span>Current week</span><b>${fmtDate(thisStart)} – ${fmtDate(weekEndFor(thisStart))}</b></div></div>
    <section class="panel"><div class="panel-head"><div><h2>Milk suppliers</h2><p>Open a supplier to record daily cups and weekly settlement.</p></div></div>${state.milkSuppliers.length?`<div class="table-scroll"><table><thead><tr><th>SUPPLIER</th><th>PHONE</th><th>RATE / CUP</th><th>CURRENT WEEK PAYABLE</th><th>OUTSTANDING ALL WEEKS</th><th>ACTION</th></tr></thead><tbody>${state.milkSuppliers.map(s=>{const w=state.milkWeeks.find(x=>x.supplierId===s.id&&x.weekStart===thisStart);const all=state.milkWeeks.filter(x=>x.supplierId===s.id).reduce((a,x)=>a+milkBalance(x),0);return `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.phone||'—')}</td><td>${money(s.rate)}</td><td>${money(w?milkNet(w):0)}</td><td>${money(all)}</td><td><button class="small-btn" data-supplier="${s.id}">Open records</button> <button class="small-btn" data-supplier-edit="${s.id}">Edit</button></td></tr>`;}).join('')}</tbody></table></div>`:'<div class="empty">No milk suppliers registered yet. Add your first supplier to begin.</div>'}</section>
    <section class="panel"><div class="panel-head"><div><h2>Weekly history</h2><p>Each Monday–Sunday period is kept as a separate record.</p></div></div>${state.milkWeeks.length?`<div class="table-scroll"><table><thead><tr><th>SUPPLIER</th><th>WEEK</th><th>MILK EARNINGS</th><th>GOODS TAKEN</th><th>PAID</th><th>BALANCE</th><th></th></tr></thead><tbody>${state.milkWeeks.slice().sort((a,b)=>b.weekStart.localeCompare(a.weekStart)).map(w=>`<tr><td>${esc(supplierName(w.supplierId))}</td><td>${fmtDate(w.weekStart)} – ${fmtDate(w.weekEnd)}</td><td>${money(milkGross(w))}</td><td>${money(weekDeductionsTotal(w))}</td><td>${money(weekPaymentsTotal(w))}</td><td>${money(milkBalance(w))}</td><td><button class="small-btn" data-week="${w.id}">View week</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No weekly records yet.</div>'}</section>`;
  $('#add-supplier').onclick=()=>supplierModal();document.querySelectorAll('[data-supplier]').forEach(b=>b.onclick=()=>supplierDetail(b.dataset.supplier));document.querySelectorAll('[data-supplier-edit]').forEach(b=>b.onclick=()=>supplierModal(state.milkSuppliers.find(s=>s.id===b.dataset.supplierEdit)));document.querySelectorAll('[data-week]').forEach(b=>b.onclick=()=>weekDetail(b.dataset.week));
}
function supplierModal(s){const edit=!!s;modal(`<div class="modal-head"><div class="modal-icon green">🥛</div><div><h2>${edit?'Update milk supplier':'Register milk supplier'}</h2><p>Set the supplier’s usual rate paid per cup.</p></div></div><form id="supplier-form"><label class="field-label">Supplier full name<input name="name" required value="${esc(s?.name||'')}" placeholder="Supplier name"></label><label class="field-label">Phone number<input name="phone" inputmode="tel" value="${esc(s?.phone||'')}" placeholder="07XX XXX XXX"></label><label class="field-label">Rate per cup (KSh)<input name="rate" type="number" min="0" step="0.01" required value="${s?.rate??''}"></label><div class="modal-actions"><button type="button" class="btn secondary" id="cancel-modal">Cancel</button><button class="btn primary">Save supplier</button></div></form>`);$('#cancel-modal').onclick=closeModal;$('#supplier-form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),v={name:String(f.get('name')).trim(),phone:String(f.get('phone')).trim(),rate:Number(f.get('rate'))};if(edit)Object.assign(s,v);else state.milkSuppliers.push({id:uid(),...v,created:new Date().toISOString()});save();closeModal();render();toast('Supplier saved.');};}
function supplierDetail(id){const s=state.milkSuppliers.find(x=>x.id===id);if(!s)return;const start=currentWeekStart(),w=state.milkWeeks.find(x=>x.supplierId===id&&x.weekStart===start);$('#content').innerHTML=heading(esc(s.name),`Phone: ${esc(s.phone||'—')} · Current rate: ${money(s.rate)} per cup`,'<button class="btn secondary" id="back-milk">← Back to suppliers</button>')+
  `<div class="stat-grid"><div class="stat-card"><span>Current week milk earnings</span><b>${money(w?milkGross(w):0)}</b></div><div class="stat-card"><span>Shop goods taken</span><b>${money(w?weekDeductionsTotal(w):0)}</b></div><div class="stat-card"><span>Net payable this week</span><b>${money(w?milkNet(w):0)}</b></div><div class="stat-card"><span>Still owing this week</span><b>${money(w?milkBalance(w):0)}</b></div></div>
  <section class="panel"><div class="panel-head"><div><h2>Current week: ${fmtDate(start)} – ${fmtDate(weekEndFor(start))}</h2><p>Daily delivery entries, Monday through Sunday.</p></div><span class="count-pill">${w?'Record open':'No entries yet'}</span></div><div class="modal-actions"><button class="btn primary" id="add-delivery">＋ Record daily cups</button><button class="btn secondary" id="add-deduction">− Goods taken from shop</button><button class="btn secondary" id="settle-milk">Record payment</button></div>${w?weekTables(w):'<div class="empty">No deliveries recorded for this week yet.</div>'}</section>
  <section class="panel"><div class="panel-head"><h2>Past weeks</h2></div>${state.milkWeeks.filter(x=>x.supplierId===id&&x.weekStart!==start).sort((a,b)=>b.weekStart.localeCompare(a.weekStart)).map(x=>`<div class="history-row"><span><b>${fmtDate(x.weekStart)} – ${fmtDate(x.weekEnd)}</b><small>Net payable ${money(milkNet(x))} · Paid ${money(weekPaymentsTotal(x))}</small></span><button class="small-btn" data-past-week="${x.id}">View</button></div>`).join('')||'<div class="empty">No previous weeks recorded.</div>'}</section>`;
  $('#back-milk').onclick=()=>go('milk');$('#add-delivery').onclick=()=>deliveryModal(s);$('#add-deduction').onclick=()=>deductionModal(s);$('#settle-milk').onclick=()=>paymentModal(s);document.querySelectorAll('[data-past-week]').forEach(b=>b.onclick=()=>weekDetail(b.dataset.pastWeek));
}
function weekTables(w){return `<div class="table-scroll"><h3 class="modal-subhead">Daily milk deliveries</h3><table><thead><tr><th>DAY / DATE</th><th>CUPS</th><th>RATE / CUP</th><th>EARNED</th></tr></thead><tbody>${(w.deliveries||[]).slice().sort((a,b)=>a.date.localeCompare(b.date)).map(d=>`<tr><td>${fmtDate(d.date)}</td><td>${d.cups}</td><td>${money(d.rate)}</td><td>${money(d.cups*d.rate)}</td></tr>`).join('')||'<tr><td colspan="4">No deliveries yet.</td></tr>'}</tbody></table><h3 class="modal-subhead">Shop goods taken (deducted)</h3><table><thead><tr><th>ITEM</th><th>QTY</th><th>UNIT PRICE</th><th>DEDUCTION</th></tr></thead><tbody>${(w.deductions||[]).map(d=>`<tr><td>${esc(d.name)}</td><td>${d.qty}</td><td>${money(d.price)}</td><td>${money(d.qty*d.price)}</td></tr>`).join('')||'<tr><td colspan="4">No goods taken.</td></tr>'}</tbody></table><h3 class="modal-subhead">Payments / settlements</h3><table><thead><tr><th>DATE</th><th>METHOD</th><th>AMOUNT</th><th>NOTE</th></tr></thead><tbody>${(w.payments||[]).map(p=>`<tr><td>${fmtDate(p.date)}</td><td>${esc(p.method.toUpperCase())}</td><td>${money(p.amount)}</td><td>${esc(p.note||'—')}</td></tr>`).join('')||'<tr><td colspan="4">No payments recorded.</td></tr>'}</tbody></table></div><div class="milk-calculation"><div><span>Total milk earnings</span><b>${money(milkGross(w))}</b></div><div><span>Less: shop goods</span><b>− ${money(weekDeductionsTotal(w))}</b></div><div><span>Net amount payable</span><b>${money(milkNet(w))}</b></div><div><span>Payments made</span><b>− ${money(weekPaymentsTotal(w))}</b></div><div class="grand"><span>Remaining balance</span><b>${money(milkBalance(w))}</b></div></div>`;}
function deliveryModal(s){const w=getOrCreateWeek(s.id);modal(`<div class="modal-head"><h2>Record milk delivery</h2><p>${esc(s.name)} · Week ${fmtDate(w.weekStart)} to ${fmtDate(w.weekEnd)}</p></div><form id="delivery-form"><label class="field-label">Delivery date (Monday–Sunday)<input name="date" type="date" min="${w.weekStart}" max="${w.weekEnd}" value="${today()}" required></label><label class="field-label">Number of cups<input name="cups" type="number" min="1" step="1" required placeholder="e.g. 25"></label><label class="field-label">Rate per cup (KSh)<input name="rate" type="number" min="0" step="0.01" required value="${s.rate}"></label><p class="fine-print">The supplier’s saved rate is filled automatically. You can adjust it for this delivery only.</p><div class="modal-actions"><button type="button" class="btn secondary" id="cancel-modal">Cancel</button><button class="btn primary">Save delivery</button></div></form>`);$('#cancel-modal').onclick=closeModal;$('#delivery-form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),date=String(f.get('date')),cups=Number(f.get('cups')),rate=Number(f.get('rate'));if(date<w.weekStart||date>w.weekEnd)return toast('Choose a date within this Monday–Sunday week.');if(!(cups>0)||rate<0)return toast('Enter valid cups and rate.');w.deliveries.push({id:uid(),date,cups,rate,created:new Date().toISOString()});save();closeModal();supplierDetail(s.id);toast('Milk delivery recorded.');};}
function deductionModal(s){const w=getOrCreateWeek(s.id);modal(`<div class="modal-head"><h2>Record shop goods taken</h2><p>The value will be deducted from ${esc(s.name)}’s milk earnings and stock will reduce immediately.</p></div><form id="deduction-form"><label class="field-label">Choose existing product<select name="productId" id="milk-product"><option value="">Choose a product or enter a custom item below</option>${state.products.map(p=>`<option value="${p.id}">${esc(p.name)} · stock ${p.stock} · ${money(p.price)}</option>`).join('')}</select></label><label class="field-label">Item name (for custom item, or override)<input name="name" id="milk-item-name" placeholder="Custom item name"></label><div class="form-two"><label class="field-label">Quantity<input name="qty" type="number" min="0.01" step="0.01" required value="1"></label><label class="field-label">Unit price (KSh)<input name="price" id="milk-item-price" type="number" min="0" step="0.01" required></label></div><p class="fine-print">Selecting a saved product fills its name and current selling price. You may change the price for this supplier transaction.</p><div class="modal-actions"><button type="button" class="btn secondary" id="cancel-modal">Cancel</button><button class="btn primary">Save deduction</button></div></form>`);$('#cancel-modal').onclick=closeModal;$('#milk-product').onchange=e=>{const p=state.products.find(x=>x.id===e.target.value);if(p){$('#milk-item-name').value=p.name;$('#milk-item-price').value=p.price;}else{$('#milk-item-name').value='';$('#milk-item-price').value='';}};$('#deduction-form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),productId=String(f.get('productId')||''),p=state.products.find(x=>x.id===productId),name=String(f.get('name')||p?.name||'').trim(),qty=Number(f.get('qty')),price=Number(f.get('price'));if(!name||!(qty>0)||price<0)return toast('Enter a valid item, quantity and price.');if(p&&Number(p.stock)<qty)return toast(`Not enough stock. Available: ${p.stock}`);if(p)p.stock=Number(p.stock)-qty;w.deductions.push({id:uid(),productId:productId||null,name,qty,price,date:today(),created:new Date().toISOString()});save();closeModal();supplierDetail(s.id);toast('Goods recorded; shop stock deducted.');};}
function paymentModal(s){const w=getOrCreateWeek(s.id),remaining=milkBalance(w);if(remaining<=0)return toast('There is no outstanding balance for this week.');modal(`<div class="modal-head"><h2>Record supplier payment</h2><p>${esc(s.name)} · Current week balance: ${money(remaining)}</p></div><form id="milk-payment-form"><label class="field-label">Amount paid (KSh)<input name="amount" type="number" min="0.01" max="${remaining}" step="0.01" required value="${remaining}"></label><label class="field-label">Payment method<select name="method"><option value="cash">Cash</option><option value="mpesa">M-PESA</option></select></label><label class="field-label">Payment note / reference (optional)<input name="note" placeholder="e.g. M-PESA code"></label><div class="modal-actions"><button type="button" class="btn secondary" id="cancel-modal">Cancel</button><button class="btn primary">Save payment</button></div></form>`);$('#cancel-modal').onclick=closeModal;$('#milk-payment-form').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),amount=Number(f.get('amount'));if(!(amount>0)||amount>milkBalance(w))return toast('Payment cannot exceed the outstanding balance.');w.payments.push({id:uid(),date:today(),amount,method:String(f.get('method')),note:String(f.get('note')||'').trim()});save();closeModal();supplierDetail(s.id);toast(milkBalance(w)<=0?'This week is fully settled. A new week will be recorded separately.':'Part payment recorded.');};}
function weekDetail(id){const w=state.milkWeeks.find(x=>x.id===id);if(!w)return;const s=state.milkSuppliers.find(x=>x.id===w.supplierId);modal(`<div class="modal-head"><h2>${esc(s?.name||'Milk supplier')} — weekly statement</h2><p>${fmtDate(w.weekStart)} to ${fmtDate(w.weekEnd)}</p></div>${weekTables(w)}<div class="modal-actions"><button class="btn secondary" id="cancel-modal">Close</button><button class="btn primary" id="print-milk-week">Print statement</button></div>`);$('#cancel-modal').onclick=closeModal;$('#print-milk-week').onclick=()=>printMilkStatement(w,s);}
function printMilkStatement(w,s){const body=`<h1>EBENEZER SHOP</h1><h2>Milk supplier statement</h2><p>Supplier: ${esc(s?.name||'Unknown')} · Phone: ${esc(s?.phone||'—')}</p><p>Week: ${fmtDate(w.weekStart)} – ${fmtDate(w.weekEnd)}</p>${weekTables(w)}`;printWindow(body,`Milk statement - ${s?.name||''}`);}

/* RECEIPTS */
function receiptsPage(){const rows=state.sales.slice().reverse();$('#content').innerHTML=heading('Receipts','View and print recorded shop sales.','<button class="btn primary" id="receipt-sale">＋ New sale</button>')+`<section class="panel"><div class="panel-head"><h2>Sales history</h2><span class="count-pill">${rows.length} receipts</span></div>${rows.length?`<div class="table-scroll"><table><thead><tr><th>RECEIPT</th><th>DATE</th><th>CUSTOMER</th><th>PAYMENT</th><th>TOTAL</th><th>PAID</th><th>STATUS</th><th></th></tr></thead><tbody>${rows.map(s=>`<tr><td>${esc(s.ref)}</td><td>${fmtDate(s.date)}</td><td>${esc(s.customer)}</td><td>${esc(String(s.method||'').toUpperCase())}</td><td>${money(s.total)}</td><td>${money(s.paid)}</td><td>${status(s)}</td><td><button class="small-btn" data-receipt="${s.id}">View</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No receipts yet.</div>'}</section>`;$('#receipt-sale').onclick=()=>go('sale');document.querySelectorAll('[data-receipt]').forEach(b=>b.onclick=()=>showReceipt(state.sales.find(s=>s.id===b.dataset.receipt)));}
function receiptMarkup(s){return `<div class="receipt-paper"><div class="receipt-brand"><h2>EBENEZER SHOP</h2><p>SALES RECEIPT</p></div><div class="receipt-meta"><span>Receipt: <b>${esc(s.ref)}</b></span><span>Date: <b>${fmtDate(s.date)}</b></span><span>Customer: <b>${esc(s.customer)}</b></span><span>Phone: <b>${esc(s.phone||'—')}</b></span></div><table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${(s.items||[]).map(x=>`<tr><td>${esc(x.name)}</td><td>${x.qty}</td><td>${money(x.price)}</td><td>${money(x.qty*x.price)}</td></tr>`).join('')}</tbody></table><div class="receipt-totals"><p>Total: <b>${money(s.total)}</b></p><p>Paid: <b>${money(s.paid)}</b></p><p>Balance: <b>${money(balance(s))}</b></p><p>Payment: <b>${esc(String(s.method||'').toUpperCase())}</b></p></div><p class="receipt-thanks">Thank you for shopping with us.</p></div>`;}
function showReceipt(s){if(!s)return;modal(`<div class="modal-head"><h2>Receipt generated</h2><p>${esc(s.ref)}</p></div>${receiptMarkup(s)}<div class="modal-actions"><button class="btn secondary" id="receipt-close">Close</button><button class="btn primary" id="receipt-print">Print receipt</button></div>`);$('#receipt-close').onclick=closeModal;$('#receipt-print').onclick=()=>printWindow(receiptMarkup(s),`Receipt ${s.ref}`);}
function printWindow(content,title){const w=window.open('','_blank','width=800,height=700');if(!w)return toast('Allow pop-ups to print this document.');w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:Arial,sans-serif;padding:24px;color:#111}h1,h2{text-align:center}.receipt-paper{max-width:620px;margin:auto}.receipt-brand{text-align:center}.receipt-meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:20px 0}table{width:100%;border-collapse:collapse;margin:14px 0}th,td{border-bottom:1px solid #ccc;padding:8px;text-align:left}.receipt-totals{text-align:right}.receipt-thanks{text-align:center;margin-top:30px}.milk-calculation{margin-top:16px}.milk-calculation>div{display:flex;justify-content:space-between;padding:6px;border-bottom:1px solid #ddd}.grand{font-size:1.15em;font-weight:bold}@media print{button{display:none}}</style></head><body>${content}<script>window.onload=()=>window.print()<\/script></body></html>`);w.document.close();}

/* MODALS AND BARCODE SCANNER */
function modal(content){const root=$('#modal-root');if(!root)return;root.innerHTML=`<div class="modal-backdrop" id="modal-backdrop"><div class="modal-card">${content}</div></div>`;$('#modal-backdrop').addEventListener('click',e=>{if(e.target.id==='modal-backdrop')closeModal();});}
function closeModal(){stopBarcodeScanner();const root=$('#modal-root');if(root)root.innerHTML='';}
async function openBarcodeScanner(callback,continuous=true){stopBarcodeScanner();scannerCallback=callback;lastScanned='';modal(`<div class="modal-head"><h2>Scan product barcode</h2><p>Point the camera at the barcode printed on the product.</p></div><div id="scanner-status" class="empty">Starting camera…</div><video id="barcode-video" autoplay playsinline style="width:100%;max-height:320px;background:#111;border-radius:12px"></video><div class="modal-actions"><button type="button" class="btn secondary" id="scanner-close">Close scanner</button></div>`);$('#scanner-close').onclick=closeModal;
  if(!navigator.mediaDevices?.getUserMedia){$('#scanner-status').textContent='Camera scanning is not supported in this browser. Enter the barcode manually.';return;}
  if(!('BarcodeDetector' in window)){$('#scanner-status').textContent='This browser does not support built-in barcode scanning. You can enter the barcode manually in Products.';return;}
  try{const detector=new BarcodeDetector({formats:['ean_13','ean_8','upc_a','upc_e','code_128','code_39','qr_code']});scannerStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});const video=$('#barcode-video');if(!video)return;video.srcObject=scannerStream;await video.play();scannerActive=true;$('#scanner-status').textContent='Camera ready. Hold the barcode steady.';const scan=async()=>{if(!scannerActive||!video||video.readyState<2)return;try{const codes=await detector.detect(video);if(codes.length){const code=codes[0].rawValue,now=Date.now();if(code&&(code!==lastScanned||now-lastScanTime>1200)){lastScanned=code;lastScanTime=now;scannerCallback?.(code);if(!continuous){stopBarcodeScanner();closeModal();return;}}}}catch{}if(scannerActive)scannerTimer=setTimeout(scan,250);};scan();}catch(err){$('#scanner-status').textContent='Unable to open camera. Check browser camera permission and try again.';}}
function stopBarcodeScanner(){scannerActive=false;if(scannerTimer)clearTimeout(scannerTimer);scannerTimer=null;if(scannerStream){scannerStream.getTracks().forEach(t=>t.stop());scannerStream=null;}}

/* START */
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',shell);else shell();
