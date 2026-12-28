# EBENEZER SHOP — Deployment instructions

You need a host that runs **Node.js 18+** and keeps one folder of files persistent
(the `data/` folder with your database). Any Node panel (e.g. a Pterodactyl-style
panel), a small VPS, or your own computer on the shop network works.

## Option A — Node panel (upload ZIP)

1. Create a new Node.js server/app on your panel. Note the **port** the panel assigns.
2. Upload `EBENEZER-SHOP-COMPLETE.zip` and extract it in the server's file manager,
   so `package.json` and `server.js` are in the main folder.
   - If you are **replacing an old project**: first download a backup of anything you
     need. Delete the old program files, then extract the new ZIP. Do **not** mix old
     and new files — that is what causes conflicts. (This system starts with its own
     empty database; it does not import the old project's data.)
3. Set environment variables in the panel (or create a `.env` file from `.env.example`):
   - `PORT` = the port your panel assigned
   - `SESSION_SECRET` = a long random text (keep it secret)
   - `ADMIN_USERNAME` / `ADMIN_PASSWORD` = your first owner login
4. Set the startup command to `npm start` (which runs `node server.js`).
   If the panel has an "install" step, run `npm install` once.
5. Start the server and open your panel URL/domain in a browser.
6. Log in, **change the owner password immediately**, then fill in Settings.

## Option B — VPS (Ubuntu/Debian)

```bash
# Install Node.js 20 (once)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs unzip

unzip EBENEZER-SHOP-COMPLETE.zip
cd EBENEZER-SHOP
cp .env.example .env
nano .env        # set PORT, SESSION_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD
npm install
npm start        # test it, then Ctrl+C
```

Keep it running after logout with a process manager, e.g. PM2:

```bash
sudo npm install -g pm2
pm2 start server.js --name ebenezer-shop
pm2 save
```

Put it behind HTTPS with your usual reverse proxy (Nginx/Caddy) and your domain.
HTTPS matters because administrators log in — never expose the login over plain HTTP
on the public internet.

## Option C — Shop computer / local network

Follow the README "Install and run" steps. Other devices on the same Wi-Fi can open
`http://<computer-ip>:3000`. Keep that computer on while the shop is open, and back up
`data/ebenezer-shop.db` regularly.

## Database setup

Nothing to set up by hand: on first start the system creates
`data/ebenezer-shop.db` with all tables (see `sql/schema.sql` for the exact schema)
and creates the owner account from `ADMIN_USERNAME` / `ADMIN_PASSWORD`.
The database is SQLite — one file, no database server, no passwords to configure.
Keep the `data/` folder on persistent storage; on hosts that wipe files on redeploy,
mount a persistent volume for `data/` or your records will be lost.

## Updating later

1. Download a backup (Settings → Download database backup) and keep it safe.
2. Replace the program files with the new version's files.
3. **Keep your `.env` and your `data/` folder** — do not overwrite them.
4. Run `npm install` if `package.json` changed, then restart.

## Troubleshooting

- **"Port already in use"** — another program uses that port; change `PORT` in `.env`.
- **Login page loads but login fails** — check `ADMIN_USERNAME`/`ADMIN_PASSWORD` were
  set *before the very first start* (the owner is only created when no users exist).
  If you locked yourself out, stop the system, move `data/ebenezer-shop.db` aside
  (this resets ALL data — only do this on a fresh install), and start again.
- **Camera barcode scanning does nothing** — browsers only allow camera scanning on
  HTTPS (or localhost) and some browsers lack the BarcodeDetector feature. A USB or
  Bluetooth barcode scanner works everywhere (it types the barcode + Enter), and you
  can always type the barcode or search by name.
- **Receipt print looks wide** — in the print dialog choose "Save as PDF" or your
  printer; receipts are designed for phone screens and standard printers.
