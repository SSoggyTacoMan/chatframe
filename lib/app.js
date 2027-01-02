'use strict';

/*
  Chatframe server.
  Runs locally as a plain Node server, and on Vercel as serverless functions.

  Share records go to data/shares locally, or to a private Vercel Blob store
  when BLOB_READ_WRITE_TOKEN is available.
*/

const http = require('node:http');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, process.env.SERVE_DIST === '1' ? 'dist' : 'public');

loadEnvFile();

const store = require('./store');
const web = require('./http');
const shares = require('./shares');
const ai = require('./ai');
const { version } = require('../package.json');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

const STATIC_FILES = new Set([
  'index.html', 'app.css', 'app.js', 'parser.js', 'renderer.js', 'theme-boot.js', 'sentry-init.js',
  'vendor/sentry.bundle.tracing.min.js',
  'fonts/figtree-latin.woff2', 'fonts/figtree-latin-ext.woff2', 'fonts/OFL.txt',
  'icon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'favicon.ico', 'og-image.png',
  'site.webmanifest', 'robots.txt', 'sitemap.xml', 'llms.txt', 'privacy.html', '404.html'
]);

async function handleRequest(req, res) {
  try {
    await handle(req, res);
  } catch (error) {
    if (!error.status) console.error('[chatframe]', error && error.stack ? error.stack : error);
    if (res.headersSent) res.end();
    else web.sendJson(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong on the server.' });
  }
}

async function handle(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  for (const [name, value] of Object.entries(web.BASE_HEADERS)) res.setHeader(name, value);

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (error) {
    return web.sendJson(res, 400, { error: 'The requested URL is malformed.' });
  }

  // Vercel rewrites /s/:id to /api/share?id=:id; local requests use /s/:id.
  const shareMatch = /^\/s\/([A-Za-z0-9_-]{8,32})\/?$/.exec(pathname);
  const shareId = shareMatch ? shareMatch[1] : pathname === '/api/share' ? url.searchParams.get('id') || '' : '';
  if (shareId && (req.method === 'GET' || req.method === 'POST')) {
    // The password form posts from a no-referrer page, so browsers send
    // `Origin: null`. It changes nothing on the server, so only block requests
    // the browser itself labels cross-site.
    if (req.method === 'POST' && req.headers['sec-fetch-site'] === 'cross-site') {
      return web.sendJson(res, 403, { error: 'Cross-origin requests are not allowed.' });
    }
    return shares.viewShare(req, res, shareId);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD' && !web.isSameOrigin(req)) {
    return web.sendJson(res, 403, { error: 'Cross-origin requests are not allowed.' });
  }

  const route = req.method + ' ' + pathname;
  if (route === 'GET /api/health') {
    return web.sendJson(res, 200, {
      ok: true,
      backend: true,
      ai: ai.enabled,
      model: ai.model,
      shares: store.sharesAvailable(),
      version
    });
  }
  if (route === 'POST /api/ai/parse') return ai.parseChat(req, res);
  if (route === 'POST /api/ai/summary') return ai.summarize(req, res);
  if (route === 'POST /api/shares') return shares.createShare(req, res);
  if (route === 'DELETE /api/shares') return shares.revokeShare(req, res, url);

  const file = pathname === '/' ? 'index.html' : pathname === '/privacy' ? 'privacy.html' : pathname.slice(1);
  if (req.method === 'GET' && STATIC_FILES.has(file)) {
    const content = await fsp.readFile(path.join(PUBLIC_DIR, file));
    // Sandboxed share pages have an opaque origin, so their assets must allow it.
    const shared = file === 'icon.svg' || file === 'og-image.png' || file.startsWith('fonts/');
    return web.send(res, 200, TYPES[path.extname(file)], content, {
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': web.APP_CSP,
      ...(shared ? { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' } : {})
    });
  }

  if (pathname.startsWith('/api/')) return web.sendJson(res, 404, { error: 'Unknown API route.' });

  const page = await fsp.readFile(path.join(PUBLIC_DIR, '404.html'));
  return web.sendPage(res, 404, page, web.APP_CSP);
}

function loadEnvFile() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match || process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}

function handleClientError(error, socket) {
  /* Browsers open spare connections. Answering one that sent nothing would fail the next page load on it. */
  if (!socket.writable || !socket.bytesRead) return socket.destroy();
  const status = error.code === 'ERR_HTTP_REQUEST_TIMEOUT' ? '408 Request Timeout' : '400 Bad Request';
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
}

function startLocalServer() {
  const port = Number(process.env.PORT) || 3000;
  const server = http.createServer(handleRequest);
  server.requestTimeout = 90000;
  server.headersTimeout = 15000;
  server.keepAliveTimeout = 5000;
  server.maxHeadersCount = 100;
  server.on('clientError', handleClientError);
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT in .env.` : error);
    process.exitCode = 1;
  });
  server.listen(port, () => {
    console.log(`Chatframe is running at http://localhost:${port}`);
    console.log(`  AI: ${ai.enabled ? 'on (' + ai.model + ')' : 'off (add OPENAI_API_KEY to .env)'}`);
    console.log(`  Share storage: ${store.sharesAvailable() ? 'ready' : 'not configured'}`);
  });
  process.on('SIGINT', () => server.close(() => process.exit(0)));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}

module.exports = { handleClientError, handleRequest, startLocalServer };
