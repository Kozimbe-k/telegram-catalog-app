'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const config = require('./config');
const catalog = require('./catalog');
const moysklad = require('./moysklad');
const telegram = require('./telegram');
const { handleOrder } = require('./order');
const orders = require('./orders');
const leads = require('./leads');
const contacts = require('./contacts');
const sheetLeads = require('./sheet-leads');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const IMG_DIR = config.imageCacheDir;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': isBuf || typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    ...headers,
  });
  res.end(data);
}

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('body too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('bad json'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

const acceptsGzip = (req) => /\bgzip\b/.test(req.headers['accept-encoding'] || '');

/** Sends text/JSON bytes, gzip-compressed when the client accepts it. */
function sendBody(req, res, status, body, headers) {
  if (acceptsGzip(req) && body.length > 1024) {
    res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
    return res.end(zlib.gzipSync(body));
  }
  res.writeHead(status, { ...headers, Vary: 'Accept-Encoding' });
  res.end(body);
}

// The catalog JSON is built and compressed once per catalog version.
const catalogCache = new WeakMap();
function catalogPayload(cat) {
  let c = catalogCache.get(cat);
  if (!c) {
    const json = Buffer.from(JSON.stringify(catalog.publicJson(cat)));
    c = { json, gz: zlib.gzipSync(json), etag: `"${Buffer.from(cat.updatedAt).toString('base64url')}"` };
    catalogCache.set(cat, c);
  }
  return c;
}

function serveCatalog(req, res, cat) {
  const c = catalogPayload(cat);
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ETag: c.etag, Vary: 'Accept-Encoding, X-Telegram-Init-Data' };
  if (req.headers['if-none-match'] === c.etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  if (acceptsGzip(req)) {
    res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' });
    return res.end(c.gz);
  }
  res.writeHead(200, headers);
  res.end(c.json);
}

function serveStatic(req, res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'forbidden');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'not found');
    const ext = path.extname(file);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // HTML always fresh so updates reach clients; assets are versioned via ?v=
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    };
    if (['.html', '.js', '.css', '.svg'].includes(ext)) return sendBody(req, res, 200, data, headers);
    res.writeHead(200, headers);
    res.end(data);
  });
}

const imgInFlight = new Map();

async function serveImage(res, productId, size) {
  if (!/^[\w-]{1,64}$/.test(productId)) return send(res, 400, 'bad id');
  size = size === 'lg' ? 'lg' : 'sm';
  const cat = await catalog.get();
  const product = cat.productById.get(productId);
  if (!product || !config.moyskladToken) return send(res, 404, 'no image');

  const stamp = cat.updatedAt.slice(0, 10); // re-download at most once a day
  const file = path.join(IMG_DIR, `${productId}-${size}`);
  const cacheHeaders = { 'Cache-Control': 'public, max-age=86400' };

  try {
    const meta = JSON.parse(await fs.promises.readFile(file + '.json', 'utf8'));
    if (meta.stamp === stamp) {
      const body = await fs.promises.readFile(file);
      res.writeHead(200, { 'Content-Type': meta.contentType, ...cacheHeaders });
      return res.end(body);
    }
  } catch {
    /* not cached yet */
  }

  const key = `${productId}-${size}`;
  if (!imgInFlight.has(key)) {
    imgInFlight.set(
      key,
      (async () => {
        let links = product.images;
        if (!links && product.imagesExpanded === false) {
          links = product.images = await moysklad.fetchImageLinks(productId);
        }
        const href = links?.[size];
        if (!href) return null;
        // If the small picture fails, the full one still gives the client a photo.
        const other = links[size === 'sm' ? 'lg' : 'sm'];
        const img = await moysklad.downloadImage(href).catch((err) => {
          if (!other || other === href) throw err;
          console.warn(`[img] ${productId} ${size} failed (${err.message}), trying the other size`);
          return moysklad.downloadImage(other);
        });
        try {
          await fs.promises.mkdir(IMG_DIR, { recursive: true });
          await fs.promises.writeFile(file, img.body);
          await fs.promises.writeFile(file + '.json', JSON.stringify({ stamp, contentType: img.contentType }));
        } catch (err) {
          // cache is optional: a full or read-only disk must not break the photo
          console.warn('[img] could not cache', productId, err.message);
        }
        return img;
      })().finally(() => imgInFlight.delete(key))
    );
  }
  const img = await imgInFlight.get(key);
  if (!img) return send(res, 404, 'no image');
  res.writeHead(200, { 'Content-Type': img.contentType, ...cacheHeaders });
  res.end(img.body);
}

/**
 * The catalog opens only for Telegram users who shared their phone (when the
 * phone ask is on). The mini-app sends its initData in a header.
 * Returns null when the request may see the catalog.
 */
function phoneGate(req) {
  if (!telegram.askPhoneEnabled()) return null;
  const user = telegram.verifyInitData(req.headers['x-telegram-init-data']);
  if (!user) return { status: 401, body: { ok: false, error: 'open in telegram', needTelegram: true } };
  if (!telegram.hasPhone(user.id)) return { status: 403, body: { ok: false, error: 'phone needed', needPhone: true } };
  return null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });

    if (req.method === 'GET' && url.pathname === '/api/catalog') {
      const gate = phoneGate(req);
      if (gate) return send(res, gate.status, gate.body, { 'Cache-Control': 'no-store' });
      return serveCatalog(req, res, await catalog.get());
    }

    const prod = url.pathname.match(/^\/api\/product\/([\w-]{1,64})$/);
    if (req.method === 'GET' && prod) {
      const gate = phoneGate(req);
      if (gate) return send(res, gate.status, gate.body, { 'Cache-Control': 'no-store' });
      const p = (await catalog.get()).productById.get(prod[1]);
      if (!p) return send(res, 404, { ok: false, error: 'not found' });
      const body = Buffer.from(JSON.stringify({ id: p.id, desc: p.desc }));
      return sendBody(req, res, 200, body, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
    }

    const img = url.pathname.match(/^\/api\/img\/([^/]+)$/);
    if (req.method === 'GET' && img) return await serveImage(res, img[1], url.searchParams.get('s'));

    if (req.method === 'POST' && url.pathname === '/api/order') {
      const body = await readJson(req);
      return send(res, 200, await handleOrder(body));
    }

    if (req.method === 'GET') return serveStatic(req, res, url.pathname);
    return send(res, 405, 'method not allowed');
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error(`[http] ${req.method} ${url.pathname}:`, err);
    if (!res.headersSent) send(res, status, { ok: false, error: status >= 500 ? 'server error' : err.message });
  }
});

server.listen(config.port, () => {
  console.log(`[http] listening on :${config.port}`);
  if (!config.moyskladToken) console.warn('[catalog] MOYSKLAD_TOKEN is empty: using demo products');
  catalog.get().catch(() => {});
  catalog.startAutoRefresh();
  orders.startRetryLoop();
  leads.startRetryLoop();
  sheetLeads.start();
  sheetLeads.startImport();
  require('./amo-lookup').start();
  telegram.onContact(contacts.handle);
  telegram.startPolling();
});
