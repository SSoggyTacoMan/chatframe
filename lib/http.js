'use strict';

const ON_VERCEL = Boolean(process.env.VERCEL);

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains'
};

const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self' https://o4512544192856064.ingest.de.sentry.io",
  "object-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'"
];
const SHARE_CSP = PAGE_CSP.concat("form-action 'none'", 'sandbox').join('; ');
const GATE_CSP = PAGE_CSP.concat("form-action 'self'").join('; ');

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function send(res, status, type, body, headers) {
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(body);
}

function sendJson(res, status, payload) {
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(payload));
}

function sendPage(res, status, html, csp) {
  send(res, status, 'text/html; charset=utf-8', html, {
    'Content-Security-Policy': csp,
    'X-Robots-Tag': 'noindex, nofollow, noarchive'
  });
}

/* Vercel may hand over a parsed body; a plain Node server hands over a stream. */
async function readBody(req, limit) {
  const tooLarge = () => httpError(413, 'The request body is too large.');
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    throw tooLarge();
  }
  let prepared;
  try {
    prepared = req.body;
  } catch (error) {
    throw httpError(400, 'The request body is not valid JSON.');
  }
  if (prepared !== undefined && prepared !== null) {
    const size = Buffer.byteLength(typeof prepared === 'string' || Buffer.isBuffer(prepared) ? prepared : JSON.stringify(prepared));
    if (size > limit) throw tooLarge();
    return Buffer.isBuffer(prepared) ? prepared.toString('utf8') : prepared;
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        reject(tooLarge());
      } else {
        chunks.push(chunk);
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJsonBody(req, limit) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
    req.resume();
    throw httpError(415, 'Send JSON with Content-Type: application/json.');
  }
  const body = await readBody(req, limit);
  if (typeof body !== 'string') return body || {};
  try {
    return (body ? JSON.parse(body) : {}) || {};
  } catch (error) {
    throw httpError(400, 'The request body is not valid JSON.');
  }
}

async function readFormBody(req, limit) {
  return new URLSearchParams(await readBody(req, limit));
}

function forwardedProto(req) {
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
}

function protocolFor(req) {
  const forwarded = forwardedProto(req);
  if (forwarded === 'http' || forwarded === 'https') return forwarded;
  return ON_VERCEL || (req.socket && req.socket.encrypted) ? 'https' : 'http';
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host === req.headers.host && parsed.protocol === protocolFor(req) + ':';
  } catch (error) {
    return false;
  }
}

/* Forwarding headers are only believed behind a proxy that sets them. */
function clientIp(req) {
  if (ON_VERCEL || process.env.TRUST_PROXY === '1') {
    const forwarded = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (forwarded) return forwarded;
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

const buckets = new Map();

/* Per-instance first line of defence; see store.bumpCounter for shared limits. */
function isRateLimited(key, max, windowMs) {
  const now = Date.now();
  if (buckets.size > 5000) {
    for (const [entryKey, entry] of buckets) {
      if (now > entry.until) buckets.delete(entryKey);
    }
    // Evict the oldest entries only, so a flood cannot reset everyone's count.
    for (const entryKey of buckets.keys()) {
      if (buckets.size <= 4000) break;
      buckets.delete(entryKey);
    }
  }
  let entry = buckets.get(key);
  if (!entry || now > entry.until) {
    entry = { until: now + windowMs, count: 0 };
    buckets.set(key, entry);
  }
  entry.count += 1;
  return entry.count > max;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = {
  ON_VERCEL,
  BASE_HEADERS,
  APP_CSP,
  SHARE_CSP,
  GATE_CSP,
  send,
  sendJson,
  sendPage,
  readJsonBody,
  readFormBody,
  isSameOrigin,
  protocolFor,
  clientIp,
  isRateLimited,
  escapeHtml
};
