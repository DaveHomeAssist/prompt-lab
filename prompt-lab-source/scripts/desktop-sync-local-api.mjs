// Local desktop-sync ticket service for development tests.
//
// Serves the same handler as /api/sync/desktop-token on 127.0.0.1, so a debug
// "Prompt Lab Sync Test" build can finish sign-in without a Vercel preview and
// its login gate. Configuration comes from the environment of this process
// (PL_ACCOUNT_SYNC_DESKTOP=on, CLERK_SECRET_KEY, PL_DESKTOP_OAUTH_CLIENT_ID).
// Values are never printed.
//
//   node scripts/desktop-sync-local-api.mjs [port]
import http from 'node:http';
import handler from '../api/sync/desktop-token.js';

const port = Number(process.argv[2] || process.env.PL_DESKTOP_LOCAL_API_PORT || 45840);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('Port must be an integer from 1 to 65535.');
  process.exit(1);
}

const required = ['CLERK_SECRET_KEY', 'PL_DESKTOP_OAUTH_CLIENT_ID'];
const missing = required.filter((name) => !String(process.env[name] || '').trim());
if (process.env.PL_ACCOUNT_SYNC_DESKTOP !== 'on') missing.unshift('PL_ACCOUNT_SYNC_DESKTOP=on');

const server = http.createServer((req, res) => {
  const started = Date.now();
  res.on('finish', () => {
    const path = String(req.url || '').split('?')[0];
    console.log(`${new Date().toISOString()} ${req.method} ${path} -> ${res.statusCode} (${Date.now() - started} ms)`);
  });
  Promise.resolve(handler(req, res)).catch(() => {
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Desktop sync local API listening on http://127.0.0.1:${port}/api/sync/desktop-token`);
  if (missing.length) console.log(`Desktop sign-in answers 503 until these are set: ${missing.join(', ')}`);
});
