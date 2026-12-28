# EBENEZER SHOP — Management System

A complete, internal shop management system for **EBENEZER SHOP**: point of sale with
existing product barcodes, stock control, customers, debtors/credit accounts, milk
suppliers with weekly (Monday–Sunday) records, milk goods deductions, milk settlements,
receipts, reports, multiple administrators with permissions, and an audit log.

This is **not** a public shopping website. Only administrators you create can log in.
All money is in **Kenya Shillings (KSh)** and all times are **Africa/Nairobi**.
There are **no demo/fake records** — the system starts empty and every figure on the
dashboard comes from records you save.

---

## 1. What you need

- **Node.js 18 or newer** (free from https://nodejs.org). That is all.
- No separate database server to install: the database is one file
  (`data/ebenezer-shop.db`, SQLite) created automatically on first start.

## 2. Install and run (on your computer)

1. Extract the ZIP into a new folder, e.g. `EBENEZER-SHOP`.
2. Open a terminal/command prompt inside that folder.
3. Run: `npm install`  (downloads the few libraries the system uses; needs internet once)
4. Copy `.env.example` to a new file named `.env` and edit it:
   - `SESSION_SECRET` — change to a long random text.
   - `ADMIN_USERNAME` / `ADMIN_PASSWORD` — your first owner login (see below).
   - `PORT` — leave as `3000` unless your host gives you a different port.
5. Run: `npm start`
6. Open your browser at **http://localhost:3000**

## 3. First login — IMPORTANT

- Default owner login (if you did not change `.env`): username **`admin`**,
  password **`ChangeMe123!`**
- The system will show a warning banner until you change this password.
  Click **Change password** (top right) immediately and set a strong password.
- Then go to **Settings** and fill in shop phone, location and receipt message.
- Go to **User Management** to add your other administrators (Shop Admin / Cashier)
  and tick exactly what each person is allowed to do.

## 4. Daily use (quick guide)

1. **Products & Prices** — add each product once. Scan or type the **existing barcode
   already printed on the product** (the system never generates new barcodes), set
   buying/selling prices, opening quantity and minimum stock.
2. **New Sale / POS** — scan barcodes (USB/Bluetooth scanner, phone camera where the
   browser supports it, or type the barcode), or search by name. Scanning the same
   product again increases quantity. Enter cash and/or M-PESA paid; whatever remains
   becomes **credit** for that customer automatically. Complete the sale to print the
   receipt (or save PDF / share on WhatsApp). Stock is deducted automatically.
3. **Debtors & Credit** — open an account to see items borrowed and repayments, and
   record cash/M-PESA repayments (partial or full). When an account is fully **PAID**
   it stays in history forever; the customer's next credit sale opens a **brand-new
   account with a new number**. By default a customer has only one open account at a
   time (changeable in Settings).
4. **Milk Suppliers** — register each supplier with their own price per cup.
5. **Milk Daily Records** — enter cups delivered each day, Monday to Sunday.
   Weekly earnings = total cups × that supplier's rate for that week. If you change a
   rate later, old weeks keep their original rate.
6. **Milk Goods Deductions** — when a supplier takes shop goods, record it here.
   **Stock is deducted immediately** and the amount is deducted from their milk
   earnings. It is **not** deducted again at settlement.
7. **Milk Settlements** — pay suppliers: balance = earnings − goods taken − payments
   already made. Partial payments are fine; at zero the week is marked **PAID**.
   Print the weekly statement for the supplier.
8. **Reports** — sales, payments (with M-PESA codes), credit, stock and milk reports
   with date filters; export CSV (opens in Excel) or print/save PDF.
9. **M-PESA Prompt** — send a payment prompt to a customer's phone and wait for the
   callback confirmation on screen (see section 5 for one-time key setup).
10. **Settings → Backup** — download a database backup regularly and keep it safe.

## 5. M-PESA Prompt page (STK Push via pay.payhost.eu.cc)

The **M-PESA Prompt** page sends a real M-PESA prompt (STK Push) to a customer's
phone through the Courtney Tech gateway at **pay.payhost.eu.cc**, then shows a
waiting screen until the callback confirmation arrives. Success is only shown with
the M-PESA receipt code — a sent prompt is never treated as paid.

One-time setup (owner only): in your pay.payhost.eu.cc account open **API Keys**,
create/copy the API key and API secret, then in EBENEZER SHOP go to
**Settings → M-PESA Prompt gateway**, paste both, and save. Keys are stored on the
server only and are never displayed back in full. (Alternatively set
`PAYHOST_API_KEY` / `PAYHOST_API_SECRET` in `.env`.) The optional **Payment
Account ID** can stay blank — payments then collect into your gateway B2C
balance — or use **Test connection / List accounts** in Settings to pick one of
your paybill/till accounts for direct collection. Your API key needs the
`payments:create` and `transactions:read` scopes.

Daily use: open **M-PESA Prompt**, enter the customer's phone number and amount,
tap **Send M-PESA prompt**, and ask the customer to enter their PIN. The page
waits (up to 2 minutes) for the callback confirmation and then shows the green
confirmation with the receipt code, or a failure/timeout message. If it times out,
check with the customer before retrying so you do not double-charge. Every prompt
is kept in the Recent prompts history with its status and receipt code.

Note: M-PESA amounts inside a normal POS sale can still be recorded manually
(amount, transaction code, phone) from the confirmation SMS.

## 6. Where your data lives & backups

- Everything is in **`data/ebenezer-shop.db`**. Back up that file, or use
  **Settings → Download database backup**.
- To restore: stop the system, replace `data/ebenezer-shop.db` with your backup file
  (keep the same name), start again.
- **Never** delete the `data` folder when updating the program files — that is your
  shop's records. Replacing program files does not touch your data.

## 7. Deploying on a server / Node panel

See **docs/DEPLOYMENT.md** for step-by-step instructions (Node panel/Pterodactyl-style
hosts and plain VPS). In short: upload the extracted folder, run `npm install`, set the
environment variables from `.env.example` (especially `PORT` given by the host and a
strong `SESSION_SECRET`), and start with `npm start` / `node server.js`.

## 8. Testing

Run `npm test`. This starts the real server against a temporary database and checks
70 things end-to-end: login, barcodes, cash/M-PESA/credit/split sales, stock deduction,
credit repayment and a new account after full payment, milk rates/deliveries/goods/
settlement (including the 2,880 − 800 − 500 = 1,580 example), receipts, reports,
permissions, and that data survives a restart. Your real database is not touched.

## 9. Project structure

```
EBENEZER-SHOP/
  server.js            Starts the system (reads .env, listens on PORT)
  package.json         Libraries + start/test commands
  .env.example         Settings template (copy to .env — never share the real one)
  src/
    app.js             Backend API: auth, POS, credit, milk, reports, users…
    db.js              Database tables (created automatically)
  public/
    index.html         Page shell
    css/styles.css     Green / white / charcoal design (phone, tablet, computer)
    js/app.js          All 15 pages of the interface
  sql/schema.sql       The database schema, for reference/manual setup
  docs/DEPLOYMENT.md   Hosting instructions
  tests/run-tests.js   Automated end-to-end tests (npm test)
  data/                Your database file lives here (created on first start)
```

## 10. Safety rules built in

- Passwords are stored hashed (bcrypt), never as plain text; login uses a signed,
  httpOnly cookie. Role-based permissions are checked on the server for every action.
- Sales, repayments, milk goods and settlements run as single database transactions —
  they either fully succeed or fully fail. Duplicate sale submissions are blocked with
  an idempotency key, so stock can never be deducted twice for one sale.
- Stock can never go below zero. Financial records are never silently deleted:
  sale corrections are reversals with a reason, kept in history.
- Interest is never added silently — an admin must click **Apply interest**, and
  principal, interest and repayments are always shown separately.
- Important actions (logins, price changes, stock changes, sales, repayments, milk
  records/payments, user changes) are written to the audit log with who and when.
