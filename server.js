'use strict';
// EBENEZER SHOP — entry point. Reads .env if present (simple KEY=VALUE lines).
const fs = require('fs');
const path = require('path');

const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
if (process.env.DB_PATH && !path.isAbsolute(process.env.DB_PATH)) {
  process.env.DB_PATH = path.join(__dirname, process.env.DB_PATH);
}

const { createApp } = require('./src/app');
const port = parseInt(process.env.PORT || process.env.SERVER_PORT || '3000', 10);
const { app } = createApp();
app.listen(port, '0.0.0.0', () => {
  console.log('==================================================');
  console.log('  EBENEZER SHOP Management System');
  console.log(`  Running at http://localhost:${port}`);
  console.log('  Timezone: Africa/Nairobi | Currency: KSh');
  console.log('==================================================');
});
