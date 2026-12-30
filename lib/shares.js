'use strict';

/* Share links: create, revoke, view and the password gate. */

const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const store = require('./store');
const web = require('./http');

require('../public/parser.js');
require('../public/renderer.js');

const ChatParser = globalThis.ChatParser;
const ChatRenderer = globalThis.ChatRenderer;
const scryptAsync = promisify(crypto.scrypt);
const { escapeHtml, sendJson, sendPage } = web;

const MAX_HTML_BYTES = 900 * 1024;
const MAX_JSON_BYTES = 512 * 1024;
const MINUTE = 60 * 1000;
const WINDOW_MS = 10 * MINUTE;
const DAY = 24 * 60 * MINUTE;
const LIFETIMES = { '1d': DAY, '7d': 7 * DAY, '30d': 30 * DAY, never: 0 };

/* ------------------------------------------------------------------ */
/* Creation and revocation                                            */
/* ------------------------------------------------------------------ */

async function createShare(req, res) {
  const tooMany = { error: 'Too many share links. Try again in a few minutes.' };
  if (web.isRateLimited('create:' + web.clientIp(req), 10, WINDOW_MS)) return sendJson(res, 429, tooMany);
  if (!store.sharesAvailable()) {
    return sendJson(res, 503, { error: 'Share links are not set up on this server. The downloaded file still works.' });
  }

  const body = await web.readJsonBody(req, MAX_JSON_BYTES);
  const title = cleanText(body.title, 200).replace(/\s+/g, ' ');
  const hint = cleanText(body.hint, 120).replace(/\s+/g, ' ');
  const password = typeof body.password === 'string' ? body.password : '';
  const lifetime = body.expiresIn === undefined ? '30d' : String(body.expiresIn);
  const data = sanitizeShareData(body.data);

  if (!title) return sendJson(res, 400, { error: 'A title is required.' });
  if (!data) return sendJson(res, 400, { error: 'The conversation data is missing or unreadable.' });
  if (!Object.hasOwn(LIFETIMES, lifetime)) return sendJson(res, 400, { error: 'Choose how long the link should last.' });
  if (password.length > 200) return sendJson(res, 400, { error: 'Passwords can be at most 200 characters.' });
  if (hint && password.length > 3 && hint.toLowerCase().includes(password.toLowerCase())) {
    return sendJson(res, 400, { error: 'The hint must not contain the password.' });
  }
  if (await store.bumpCounter('create', WINDOW_MS) > 200) return sendJson(res, 429, tooMany);

  const id = crypto.randomBytes(12).toString('base64url');
  const createdAt = new Date();
  const expiresAt = LIFETIMES[lifetime] ? new Date(createdAt.getTime() + LIFETIMES[lifetime]).toISOString() : '';
  const theme = body.theme === 'dark' ? 'dark' : 'light';
  const url = requestBaseUrl(req) + '/s/' + id;

  const meName = cleanText(body.meName, 32) || 'You';
  const sheet = ChatRenderer.renderSheet(ChatParser.rebuild(data, { meName }), {
    title,
    summary: cleanText(body.summary, 2000),
    meName,
    meKey: cleanText(body.meKey, 120),
    style: body.style === 'feed' ? 'feed' : 'bubbles',
    avatars: body.avatars !== false,
    interactive: false,
    links: true,
    expiresAt
  });
  const html = await renderDocument({ title: title + ' — Chatframe', theme, body: sheet, url, baseUrl: requestBaseUrl(req) });
  if (Buffer.byteLength(html, 'utf8') > MAX_HTML_BYTES) {
    return sendJson(res, 413, { error: 'This conversation is too large for a link. Download the file instead.' });
  }

  const manageToken = crypto.randomBytes(18).toString('base64url');
  const share = {
    id,
    version: 3,
    theme,
    hint,
    createdAt: createdAt.toISOString(),
    expiresAt,
    manageHash: sha256(manageToken).toString('base64'),
    password: null
  };
  if (password) Object.assign(share, await protectShareHtml(password, html));
  else share.html = html;

  try {
    await store.writeShare(share);
  } catch (error) {
    console.error('[chatframe] share storage failed:', error && error.message);
    return sendJson(res, 502, { error: 'The link could not be saved. Try again, or download the file.' });
  }
  await store.sweepExpired().catch((error) => console.error('[chatframe] expiry sweep failed:', error && error.message));

  return sendJson(res, 201, {
    id,
    url,
    protected: Boolean(share.password),
    createdAt: share.createdAt,
    expiresAt,
    manageToken
  });
}

async function revokeShare(req, res, url) {
  if (web.isRateLimited('delete:' + web.clientIp(req), 20, WINDOW_MS)) {
    return sendJson(res, 429, { error: 'Too many delete requests. Try again in a few minutes.' });
  }
  const id = url.searchParams.get('id') || '';
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(id)) return sendJson(res, 400, { error: 'A valid share id is required.' });
  const badToken = { error: 'The delete token is missing or invalid.' };
  const token = String(req.headers['x-share-token'] || '').trim();
  if (token.length < 16 || token.length > 200) return sendJson(res, 403, badToken);

  const share = await store.readShare(id);
  if (!share || share.id !== id) return sendJson(res, 404, { error: 'That share link no longer exists.' });
  if (!share.manageHash) return sendJson(res, 403, badToken);
  const expected = Buffer.from(share.manageHash, 'base64');
  const actual = sha256(token);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return sendJson(res, 403, badToken);
  }
  await store.deleteShare(id, share);
  return sendJson(res, 200, { ok: true, id });
}

/* ------------------------------------------------------------------ */
/* Input cleaning                                                     */
/* ------------------------------------------------------------------ */

function cleanText(value, max) {
  return String(typeof value === 'string' || typeof value === 'number' ? value : '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, max);
}

/* Rebuild the conversation from known fields only; nothing else survives. */
function sanitizeShareData(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.messages)) return null;
  const sources = ['snapchat', 'whatsapp', 'discord', 'slack', 'imessage', 'telegram', 'instagram', 'other', 'generic'];
  const source = sources.includes(input.source) ? input.source : 'other';
  const messages = [];

  for (const item of input.messages.slice(0, 4000)) {
    if (!item || typeof item !== 'object') continue;

    if (item.type === 'system') {
      const actionText = cleanText(item.actionText, 4000);
      if (!actionText) continue;
      messages.push({
        type: 'system',
        actorRaw: cleanText(item.actorRaw, 120),
        actionType: cleanText(item.actionType, 32) || 'info',
        actionText
      });
      continue;
    }

    if (item.type === 'context') {
      const text = cleanText(item.text, 20000);
      if (text) messages.push({ type: 'context', text });
      continue;
    }

    const senderRaw = cleanText(item.senderRaw, 120);
    const text = cleanText(item.text, 20000);
    const quotes = [];
    for (const quote of Array.isArray(item.quotes) ? item.quotes.slice(0, 5) : []) {
      const quoteText = quote && cleanText(quote.text, 4000);
      if (!quoteText) continue;
      const sender = cleanText(quote.sender, 120) || 'Unknown';
      quotes.push({ sender, senderKey: ChatParser.nameKey(sender), text: quoteText });
    }
    const preview = item.preview && typeof item.preview === 'object'
      ? { title: cleanText(item.preview.title, 200), domain: cleanText(item.preview.domain, 120) }
      : null;
    const attachment = item.attachment === true;
    if (!senderRaw || (!text && !quotes.length && !preview && !attachment)) continue;

    messages.push({
      type: 'message',
      senderRaw,
      senderKey: ChatParser.nameKey(senderRaw),
      time: cleanText(item.time, 40),
      timeShort: cleanText(item.timeShort, 20),
      minutes: Number.isFinite(item.minutes) ? Math.max(0, Math.min(1439, item.minutes)) : null,
      hasMeridiem: item.hasMeridiem === true,
      date: cleanText(item.date, 40),
      dayLabel: cleanText(item.dayLabel, 60),
      text,
      quotes,
      preview: preview && (preview.title || preview.domain) ? preview : null,
      attachment
    });
  }

  if (!messages.length) return null;
  return {
    source,
    messages,
    warnings: [],
    detected: { format: source, label: source, score: messages.length }
  };
}

function requestBaseUrl(req) {
  const configured = (process.env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  if (configured) return configured;
  const host = String(req.headers.host || '').replace(/[^A-Za-z0-9.:[\]-]/g, '');
  return web.protocolFor(req) + '://' + (host || 'localhost');
}

/* ------------------------------------------------------------------ */
/* Server-rendered documents                                          */
/* ------------------------------------------------------------------ */

let cssCache = null;
async function appCss() {
  if (!cssCache) cssCache = await fsp.readFile(path.join(__dirname, '..', 'public', 'app.css'), 'utf8');
  return cssCache;
}

/*
  Link previewers read these tags, so they never quote the conversation: the
  description and social title are the same for every share.
*/
async function renderDocument({ title, theme, body, url, baseUrl }) {
  const meta = (name, content, attr = 'name') => `<meta ${attr}="${name}" content="${escapeHtml(content)}">\n`;
  const description = 'A conversation shared with Chatframe.';
  return '<!doctype html>\n' +
    `<html lang="en" data-theme="${theme === 'dark' ? 'dark' : 'light'}">\n<head>\n` +
    '<meta charset="utf-8">\n' +
    meta('viewport', 'width=device-width, initial-scale=1') +
    `<title>${escapeHtml(title)}</title>\n` +
    meta('description', description) +
    meta('robots', 'noindex,nofollow,noarchive') +
    meta('referrer', 'no-referrer') +
    (url ? `<link rel="canonical" href="${escapeHtml(url)}">\n` +
      meta('og:url', url, 'property') +
      meta('og:type', 'website', 'property') +
      meta('og:title', 'Shared conversation — Chatframe', 'property') +
      meta('og:description', description, 'property') +
      meta('og:image', baseUrl + '/og-image.png', 'property') +
      meta('twitter:card', 'summary_large_image') : '') +
    '<link rel="icon" href="/icon.svg" type="image/svg+xml">\n' +
    `<style>\n${await appCss()}\n</style>\n` +
    `</head>\n<body class="export-body">\n${body}\n</body>\n</html>`;
}

async function sendNotice(res, status, { heading, text, extra = '', theme = 'light' }, csp = web.GATE_CSP) {
  const body = '<main class="gate"><div class="gate-card">' +
    `<a class="gate-brand" href="/">${ChatRenderer.brandMark}<span class="brand-word">Chatframe</span></a>` +
    `<h1>${escapeHtml(heading)}</h1><p class="gate-lede">${escapeHtml(text)}</p>${extra}</div></main>`;
  sendPage(res, status, await renderDocument({ title: heading + ' — Chatframe', theme, body }), csp);
}

function sendPasswordGate(res, share, status, error) {
  const extra = `<form method="POST" action="/s/${share.id}">` +
    '<label for="gate-password">Password</label>' +
    '<input class="input" id="gate-password" name="password" type="password" maxlength="200" autocomplete="current-password" required autofocus' +
    (error ? ' aria-invalid="true" aria-describedby="gate-error"' : '') + '>' +
    '<button class="btn btn-primary" type="submit">Open conversation</button></form>' +
    `<p class="gate-error" id="gate-error" role="alert">${escapeHtml(error || '')}</p>` +
    (share.hint ? `<p class="gate-hint"><strong>Hint:</strong> ${escapeHtml(share.hint)}</p>` : '') +
    '<p class="gate-hint">The server decrypts the page for this one view and keeps no readable copy.</p>';
  // The title stays hidden until the password is right.
  return sendNotice(res, status, {
    heading: 'This conversation is locked',
    text: 'Ask whoever sent the link for the password.',
    theme: share.theme,
    extra
  });
}

function sendGone(res) {
  return sendNotice(res, 410, {
    heading: 'This link has expired',
    text: 'The conversation was removed when its time ran out. Ask the sender for a new link.'
  });
}

/* ------------------------------------------------------------------ */
/* Viewing                                                            */
/* ------------------------------------------------------------------ */

async function viewShare(req, res, id) {
  let share;
  try {
    share = await store.readShare(id);
  } catch (error) {
    console.error('[chatframe] share read failed:', error && error.message);
    return sendNotice(res, 503, {
      heading: 'Storage is not responding',
      text: 'The link is probably fine. Reload in a minute.'
    });
  }
  if (!share || share.id !== id) {
    return sendNotice(res, 404, {
      heading: 'Nothing at this link',
      text: 'It may have been deleted or expired, or the address is incomplete.'
    });
  }
  if (store.isExpired(share)) {
    await store.deleteShare(id, share).catch((error) => console.error('[chatframe] expired delete failed:', error && error.message));
    return sendGone(res);
  }

  if (!share.password) return sendPage(res, 200, share.html, web.SHARE_CSP);
  if (req.method === 'GET') return sendPasswordGate(res, share, 200, '');

  const tooMany = () => sendPasswordGate(res, share, 429, 'Too many attempts. Wait ten minutes and try again.');
  const ip = web.clientIp(req);
  if (web.isRateLimited('unlock:' + ip + ':' + id, 8, WINDOW_MS) || web.isRateLimited('unlock:' + ip, 40, WINDOW_MS)) {
    return tooMany();
  }

  const password = String((await web.readFormBody(req, 16 * 1024)).get('password') || '');
  if (!password) return sendPasswordGate(res, share, 401, 'Enter the password.');

  // Counted before checking so parallel guesses cannot slip past the limit.
  const counter = 'unlock:' + id;
  if (await store.bumpCounter(counter, WINDOW_MS) > 30) return tooMany();
  const html = await unlockShare(password, share);
  if (!html) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return sendPasswordGate(res, share, 401, 'That password is not right. Try again.');
  }
  await store.bumpCounter(counter, WINDOW_MS, -1);
  // Served directly: the plaintext is never written back or cached.
  return sendPage(res, 200, html, web.SHARE_CSP);
}

/* ------------------------------------------------------------------ */
/* Password encryption                                                */
/* ------------------------------------------------------------------ */

const SCRYPT = { N: 32768, r: 8, p: 1 };
const SCRYPT_CONCURRENCY = 4;
let scryptActive = 0;
const scryptWaiters = [];

async function deriveKey(password, salt, N) {
  if (scryptActive >= SCRYPT_CONCURRENCY) await new Promise((resolve) => scryptWaiters.push(resolve));
  else scryptActive += 1;
  try {
    return await scryptAsync(password, salt, 64, { ...SCRYPT, N, maxmem: Math.max(96 * 1024 * 1024, 256 * N * SCRYPT.r) });
  } finally {
    const next = scryptWaiters.shift();
    if (next) next();
    else scryptActive -= 1;
  }
}

async function protectShareHtml(password, html) {
  const salt = crypto.randomBytes(16);
  const material = await deriveKey(password, salt, SCRYPT.N);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', material.subarray(32), iv);
  const encrypted = Buffer.concat([cipher.update(html, 'utf8'), cipher.final()]);
  return {
    password: {
      salt: salt.toString('base64'),
      hash: material.subarray(0, 32).toString('base64'),
      n: SCRYPT.N
    },
    cipher: {
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: encrypted.toString('base64')
    }
  };
}

async function unlockShare(password, share) {
  try {
    const n = Number(share.password.n) || 16384;
    if (!Number.isInteger(n) || n < 4096 || n > 131072 || (n & (n - 1)) !== 0) return null;
    const material = await deriveKey(password, Buffer.from(share.password.salt, 'base64'), n);
    const expected = Buffer.from(share.password.hash, 'base64');
    if (expected.length !== 32 || !crypto.timingSafeEqual(expected, material.subarray(0, 32))) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', material.subarray(32), Buffer.from(share.cipher.iv, 'base64'), { authTagLength: 16 });
    decipher.setAuthTag(Buffer.from(share.cipher.tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(share.cipher.data, 'base64')), decipher.final()]).toString('utf8');
  } catch (error) {
    console.error('[chatframe] unlock failed:', error && error.message);
    return null;
  }
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest();
}

module.exports = { createShare, revokeShare, viewShare, sanitizeShareData };
