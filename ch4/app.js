'use strict';

const path = require('node:path');
const express = require('express');

const app = express();
const PORT = Number(process.env.PORT) || 8000;
const KC_URL = (process.env.KC_URL || 'http://localhost:8080').replace(/\/+$/, '');
const PUBLIC_DIR = path.join(__dirname, 'public');

app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.get('/api/config', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ kcUrl: KC_URL });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use(express.static(PUBLIC_DIR));

app.get('/', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

const server = app.listen(PORT, () => {
  console.log(`OIDC Playground listening on http://localhost:${PORT} (KC_URL=${KC_URL})`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down...`);
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
