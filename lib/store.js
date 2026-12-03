'use strict';

/*
  Share storage adapter.
  - local / self-hosted Node: JSON files under data/shares
  - Vercel: private Blob store (BLOB_READ_WRITE_TOKEN)
*/

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

let put;
let get;
let del;
try {
  ({ put, get, del } = require('@vercel/blob'));
} catch (error) {
  // Local installs that don't need Blob can still run if the package is missing.
  put = null;
  get = null;
  del = null;
}

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.CHATFRAME_DATA_DIR || path.join(ROOT, 'data');
const SHARES_DIR = path.join(DATA_DIR, 'shares');
const BLOB_TOKEN = process.env.BLOB_READ_WRITE_TOKEN || '';
const ON_VERCEL = Boolean(process.env.VERCEL);
const USE_BLOB = Boolean(BLOB_TOKEN && put && get);

function sharesAvailable() {
  if (USE_BLOB) return true;
  return !ON_VERCEL;
}

function ensureLocal() {
  fs.mkdirSync(SHARES_DIR, { recursive: true });
}

function blobPath(id) {
  return 'shares/' + id + '.json';
}

function sharePath(id) {
  return path.join(SHARES_DIR, id + '.json');
}

async function writeShare(share) {
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(share.id)) throw new Error('Invalid share id.');

  if (USE_BLOB) {
    await put(blobPath(share.id), JSON.stringify(share), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: 'application/json'
    });
    return;
  }

  if (ON_VERCEL) {
    throw new Error('Persistent share storage is not configured.');
  }

  ensureLocal();
  const file = sharePath(share.id);
  const tmp = file + '.' + process.pid + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(share), { mode: 0o600 });
  await fsp.rename(tmp, file);
}

async function deleteShare(id) {
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(id)) return false;

  if (USE_BLOB) {
    try {
      await del(blobPath(id), { token: BLOB_TOKEN });
    } catch (error) {
      if (error && error.name === 'BlobNotFoundError') return false;
      throw error;
    }
    return true;
  }

  if (ON_VERCEL) return false;

  try {
    await fsp.unlink(sharePath(id));
    return true;
  } catch (error) {
    if (error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function readShare(id) {
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(id)) return null;

  if (USE_BLOB) {
    try {
      const result = await get(blobPath(id), { access: 'private' });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      const text = await new Response(result.stream).text();
      return JSON.parse(text);
    } catch (error) {
      return null;
    }
  }

  if (ON_VERCEL) return null;

  try {
    const text = await fsp.readFile(sharePath(id), 'utf8');
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

module.exports = {
  sharesAvailable,
  writeShare,
  readShare,
  deleteShare
};
