'use strict';
// Minimal MoySklad JSON API 1.2 client: reads product folders, products and images,
// and (when orders are switched on) creates counterparties and customer orders.
const config = require('./config');

const headers = () => ({
  Authorization: `Bearer ${config.moyskladToken}`,
  'Accept-Encoding': 'gzip', // required by MoySklad
  Accept: 'application/json;charset=utf-8',
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// MoySklad allows at most 5 parallel requests per account: stay at 4.
const MAX_PARALLEL = 4;
let active = 0;
const waiting = [];
async function limited(fn) {
  if (active >= MAX_PARALLEL) await new Promise((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    if (waiting.length) waiting.shift()();
  }
}

async function msRequest(method, url, body, attempt = 1) {
  const res = await limited(() =>
    fetch(url, {
      method,
      headers: body ? { ...headers(), 'Content-Type': 'application/json;charset=utf-8' } : headers(),
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  );
  if (res.status === 429 && attempt <= 5) {
    // rate limit: wait and retry
    const wait = Number(res.headers.get('x-lognex-retry-timeinterval')) || 1000 * attempt;
    await sleep(wait);
    return msRequest(method, url, body, attempt + 1);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`MoySklad ${res.status} for ${url}: ${body.slice(0, 300)}`);
  }
  return res.json();
}

const msGet = (url) => msRequest('GET', url);

/** Reads every row of a list endpoint: first page, then the rest in parallel. */
async function listAll(entityPath, params = {}, pageSize = 1000) {
  const page = (offset) =>
    msGet(`${config.moyskladApiUrl}${entityPath}?${new URLSearchParams({ ...params, limit: String(pageSize), offset: String(offset) })}`);
  const first = await page(0);
  const rows = [...(first.rows || [])];
  const total = Number(first.meta?.size);
  if (Number.isFinite(total) && total > rows.length) {
    const offsets = [];
    for (let o = pageSize; o < total; o += pageSize) offsets.push(o);
    const pages = await Promise.all(offsets.map(page)); // limited() keeps it to 4 at a time
    for (const p of pages) rows.push(...(p.rows || []));
  } else if (!Number.isFinite(total) && rows.length === pageSize) {
    // no total in the answer: fall back to page by page
    for (let o = pageSize; ; o += pageSize) {
      const p = await page(o);
      rows.push(...(p.rows || []));
      if (!p.rows || p.rows.length < pageSize) break;
    }
  }
  return rows;
}

const idFromHref = (href) => (href ? href.split('?')[0].split('/').pop() : null);

async function fetchFolders() {
  const rows = await listAll('/entity/productfolder', {}, 1000);
  return rows
    .filter((f) => !f.archived)
    .map((f) => ({
      id: f.id,
      name: f.name || '',
      parentId: idFromHref(f.productFolder?.meta?.href),
    }));
}

function attrValue(product, attrName) {
  if (!attrName) return undefined;
  const a = (product.attributes || []).find((x) => x.name === attrName);
  return a ? a.value : undefined;
}

function imageLinks(product) {
  const img = product.images?.rows?.[0];
  if (!img) return null;
  return {
    sm: img.miniature?.downloadHref || img.meta?.downloadHref || null,
    lg: img.meta?.downloadHref || img.miniature?.downloadHref || null,
  };
}

async function fetchProducts() {
  // Without expand=images: pages of 1000 instead of 100. Photo links are
  // fetched per product, only when someone opens it (see fetchImageLinks).
  const rows = await listAll('/entity/product', {}, 1000);
  if (config.showAttr) {
    const withField = rows.filter((p) => (p.attributes || []).some((a) => a.name === config.showAttr)).length;
    const ticked = rows.filter((p) => !p.archived && attrValue(p, config.showAttr) === true).length;
    if (!withField) console.warn(`[catalog] no product has a field named "${config.showAttr}": check the name in MoySklad`);
    console.log(`[catalog] "${config.showAttr}" ticked on ${ticked} of ${rows.length} products`);
  }
  return rows
    .filter((p) => !p.archived)
    .filter((p) => !config.showAttr || attrValue(p, config.showAttr) === true)
    .map((p) => ({
      id: p.id,
      name: p.name || '',
      nameUz: attrValue(p, config.uzNameAttr) || '',
      description: p.description || '',
      descriptionUz: attrValue(p, config.uzDescAttr) || '',
      article: p.article || p.code || '',
      folderId: idFromHref(p.productFolder?.meta?.href),
      images: imageLinks(p),
      // first sale price, in minor units (tiyin). Used only inside orders, never shown to clients.
      price: Number(p.salePrices?.[0]?.value) || 0,
      // false = images exist but were not included in the list, fetch them on demand
      imagesExpanded: Boolean(p.images?.rows) || p.images?.meta?.size === 0,
    }));
}

/** Fallback when images were not expanded in the list response. */
async function fetchImageLinks(productId) {
  const data = await msGet(`${config.moyskladApiUrl}/entity/product/${productId}/images?limit=1`);
  return imageLinks({ images: data });
}

/**
 * Downloads image bytes. MoySklad answers with a redirect to a signed storage
 * address. That address must be opened without our token: storage that is
 * already signed rejects a second Authorization (error 400). So the redirect
 * is followed by hand, with no MoySklad headers on the second request.
 * A small photo's link may point straight at storage: on its 400 we ask again without the token.
 */
async function downloadImage(href) {
  const res = await fetch(href, {
    headers: { Authorization: `Bearer ${config.moyskladToken}`, 'Accept-Encoding': 'gzip' },
    redirect: 'manual',
  });
  let img = res;
  const location = res.headers.get('location');
  if (res.status >= 300 && res.status < 400 && location) {
    img = await fetch(new URL(location, href), { redirect: 'follow' });
  } else if (res.status === 400) {
    // Small photos (miniature) link straight to storage, which rejects our token.
    await res.arrayBuffer().catch(() => {});
    img = await fetch(href, { redirect: 'follow' });
  }
  if (!img.ok) {
    const why = (await img.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    throw new Error(`MoySklad image ${img.status}${img === res ? '' : ' (storage)'}${why ? ': ' + why : ''}`);
  }
  return {
    contentType: img.headers.get('content-type') || 'image/jpeg',
    body: Buffer.from(await img.arrayBuffer()),
  };
}

// ── Writing: counterparties and customer orders ─────────────────────────────

const api = (entityPath) => `${config.moyskladApiUrl}${entityPath}`;
const ref = (type, id) => ({ meta: { href: api(`/entity/${type}/${id}`), type, mediaType: 'application/json' } });
const attrRef = (entity, id) => ({
  meta: { href: api(`/entity/${entity}/metadata/attributes/${id}`), type: 'attributemetadata', mediaType: 'application/json' },
});
const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

/** Finds a row by id or by name; `fallbackFirst` returns the first row when nothing matches. */
async function findByIdOrName(entityPath, want, fallbackFirst = false) {
  const rows = (await msGet(api(`${entityPath}?limit=1000`))).rows || [];
  const w = String(want || '').trim().toLowerCase();
  const hit = w ? rows.find((r) => r.id === w || String(r.name || '').trim().toLowerCase() === w) : null;
  return hit || (fallbackFirst && !w ? rows[0] : null) || null;
}

async function findOrganization(want) {
  return findByIdOrName('/entity/organization', want, true);
}

async function findSalesChannel(want) {
  return want ? findByIdOrName('/entity/saleschannel', want) : null;
}

/** Custom field on counterparties, by name or id. */
async function findCounterpartyAttribute(want) {
  return want ? findByIdOrName('/entity/counterparty/metadata/attributes', want) : null;
}

/** Counterparty whose custom field `attrId` equals `value`, or null. */
async function findCounterpartyByAttribute(attrId, value) {
  const filter = `${attrRef('counterparty', attrId).meta.href}=${value}`;
  const qs = new URLSearchParams({ filter, limit: '1' });
  return (await msGet(api(`/entity/counterparty?${qs}`))).rows?.[0] || null;
}

async function findCounterpartyByPhone(phone) {
  const qs = new URLSearchParams({ filter: `phone~${String(phone).replace(/\D/g, '').slice(-9)}`, limit: '1' });
  return (await msGet(api(`/entity/counterparty?${qs}`))).rows?.[0] || null;
}

async function updateCounterparty(id, fields) {
  return msRequest('PUT', api(`/entity/counterparty/${id}`), fields);
}

async function createCounterparty(fields) {
  return msRequest('POST', api('/entity/counterparty'), fields);
}

async function getCounterparty(id) {
  return msGet(api(`/entity/counterparty/${id}`));
}

async function createCustomerOrder(fields) {
  return msRequest('POST', api('/entity/customerorder'), fields);
}

module.exports = {
  fetchFolders, fetchProducts, fetchImageLinks, downloadImage,
  ref, attrRef, isUuid,
  findOrganization, findSalesChannel, findCounterpartyAttribute,
  findCounterpartyByAttribute, findCounterpartyByPhone, updateCounterparty, createCounterparty, getCounterparty, createCustomerOrder,
};
