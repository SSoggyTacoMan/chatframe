'use strict';

/*
  Share storage adapter.
  - local / self-hosted Node: JSON files under data/shares
  - Vercel: private Blob store (BLOB_READ_WRITE_TOKEN)

  Layout: shares/<id>.json, expiry/<ms>-<id> (sweep index), limits/<hash>.json.
*/

const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const ID_RE = /^[A-Za-z0-9_-]{8,32}$/;
const ON_VERCEL = Boolean(process.env.VERCEL);

let blob = null;
if (process.env.BLOB_READ_WRITE_TOKEN) {
  try {
    blob = require('@vercel/blob');
  } catch (error) {
    // Local installs that don't need Blob can still run if the package is missing.
  }
}

const dataDir = () => process.env.CHATFRAME_DATA_DIR || path.join(__dirname, '..', 'data');
const sharePath = (id) => path.join(dataDir(), 'shares', id + '.json');
const markerName = (share) => String(Date.parse(share.expiresAt)).padStart(13, '0') + '-' + share.id;
const localCounters = new Map();

function sharesAvailable() {
  return Boolean(blob) || !ON_VERCEL;
}

function isExpired(share) {
  return Boolean(share.expiresAt) && Date.parse(share.expiresAt) <= Date.now();
}

async function writeFile(file, text) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  await fsp.writeFile(tmp, text, { mode: 0o600 });
  await fsp.rename(tmp, file);
}

function putBlob(name, body, extra) {
  return blob.put(name, body, {
    access: 'private',
    addRandomSuffix: false,
    contentType: 'application/json',
    // A long CDN lifetime would keep a deleted share readable.
    cacheControlMaxAge: 60,
    ...extra
  });
}

/* Returns null when the object does not exist and throws when storage fails. */
async function getBlob(name) {
  try {
    const result = await blob.get(name, { access: 'private', useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return { text: await new Response(result.stream).text(), etag: result.blob.etag };
  } catch (error) {
    if (error && error.name === 'BlobNotFoundError') return null;
    throw error;
  }
}

async function writeShare(share) {
  if (!ID_RE.test(share.id)) throw new Error('Invalid share id.');
  if (!sharesAvailable()) throw new Error('Persistent share storage is not configured.');
  if (blob) {
    if (share.expiresAt) await putBlob('expiry/' + markerName(share), '{}', { allowOverwrite: false });
    await putBlob('shares/' + share.id + '.json', JSON.stringify(share), { allowOverwrite: false });
    return;
  }
  if (share.expiresAt) await writeFile(path.join(dataDir(), 'expiry', markerName(share)), '{}');
  await writeFile(sharePath(share.id), JSON.stringify(share));
}

async function readShare(id) {
  if (!ID_RE.test(id) || !sharesAvailable()) return null;
  if (blob) {
    const found = await getBlob('shares/' + id + '.json');
    return found ? JSON.parse(found.text) : null;
  }
  try {
    return JSON.parse(await fsp.readFile(sharePath(id), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function deleteShare(id, share) {
  if (!ID_RE.test(id) || !sharesAvailable()) return;
  const marker = share && share.expiresAt ? markerName(share) : '';
  if (blob) {
    await blob.del(['shares/' + id + '.json', ...(marker ? ['expiry/' + marker] : [])]);
    return;
  }
  await fsp.rm(sharePath(id), { force: true });
  if (marker) await fsp.rm(path.join(dataDir(), 'expiry', marker), { force: true });
}

/*
  Remove shares whose time has passed. Marker names start with the expiry time,
  so the oldest sort first and one small page is enough.
*/
async function sweepExpired(limit = 20) {
  if (!sharesAvailable()) return 0;
  let names;
  if (blob) {
    names = (await blob.list({ prefix: 'expiry/', limit })).blobs.map((item) => item.pathname.slice('expiry/'.length));
  } else {
    names = (await fsp.readdir(path.join(dataDir(), 'expiry')).catch(() => [])).sort().slice(0, limit);
  }
  const due = names.filter((name) => Number(name.slice(0, 13)) <= Date.now());
  if (!due.length) return 0;
  if (blob) {
    await blob.del(due.flatMap((name) => ['shares/' + name.slice(14) + '.json', 'expiry/' + name]));
  } else {
    for (const name of due) {
      await fsp.rm(sharePath(name.slice(14)), { force: true });
      await fsp.rm(path.join(dataDir(), 'expiry', name), { force: true });
    }
  }
  return due.length;
}

/*
  A counter shared by every function instance. Adds `delta` inside the current
  window and returns the new count. A writer that keeps losing the race is
  reported as over any limit, so parallel guessing fails closed.
*/
async function bumpCounter(key, windowMs, delta = 1) {
  const now = Date.now();
  const next = (entry) => (entry && now - entry.start < windowMs
    ? { start: entry.start, count: Math.max(0, entry.count + delta) }
    : { start: now, count: Math.max(0, delta) });

  if (!blob) {
    const entry = next(localCounters.get(key));
    localCounters.set(key, entry);
    return entry.count;
  }

  const name = 'limits/' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 32) + '.json';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const found = await getBlob(name);
    const entry = next(found && JSON.parse(found.text));
    try {
      await putBlob(name, JSON.stringify(entry), found
        ? { allowOverwrite: true, ifMatch: found.etag }
        : { allowOverwrite: false });
      return entry.count;
    } catch (error) {
      if (attempt === 3) console.error('[chatframe] limit counter contended:', error && error.name);
    }
  }
  return Infinity;
}

module.exports = {
  sharesAvailable,
  isExpired,
  writeShare,
  readShare,
  deleteShare,
  sweepExpired,
  bumpCounter
};
