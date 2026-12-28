'use strict';
// Vercel serverless entry. NOTE: SQLite on Vercel uses /tmp (ephemeral) unless
// a persistent database is connected — see docs/VERCEL.md.
if (process.env.VERCEL && !process.env.DB_PATH) process.env.DB_PATH = '/tmp/ebenezer-shop.db';
const { createApp } = require('../src/app');
const { app } = createApp();
module.exports = app;
