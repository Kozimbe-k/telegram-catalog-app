'use strict';
// Turns each list a client sends into one customer order in MoySklad,
// marked as coming from the Telegram catalog. Off unless MOYSKLAD_ORDERS=on.
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const catalog = require('./catalog');
const ms = require('./moysklad');

const CLIENTS_FILE = () => path.join(config.dataDir, 'clients.json');
const PENDING_FILE = () => path.join(config.dataDir, 'pending-orders.json');
const MAX_ATTEMPTS = 30; // about an hour at the default one try every 2 minutes

// ── small JSON files in DATA_DIR ────────────────────────────────────────────
function readJson(file, def) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return def;
  }
}
function writeJson(file, data) {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn(`[orders] could not save ${path.basename(file)}:`, err.message);
  }
}

// ── lookups, read once and kept ─────────────────────────────────────────────
let refs = null;
async function getRefs() {
  if (refs) return refs;
  const [org, channel, attr] = await Promise.all([
    ms.findOrganization(config.msOrganization),
    ms.findSalesChannel(config.msSalesChannel),
    ms.findCounterpartyAttribute(config.msTelegramIdAttr),
  ]);
  if (!org) throw new Error(`MoySklad organization "${config.msOrganization}" not found`);
  if (config.msSalesChannel && !channel) console.warn(`[orders] sales channel "${config.msSalesChannel}" not found, orders go without it`);
  if (config.msTelegramIdAttr && !attr) console.warn(`[orders] counterparty field "${config.msTelegramIdAttr}" not found`);
  refs = { orgId: org.id, channelId: channel?.id || null, attrId: attr?.id || null };
  return refs;
}

const fullName = (u) => [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || `Telegram ${u.id}`;
const who = (u) => fullName(u) + (u.username ? ` (@${u.username})` : '');

/** The client's counterparty: remembered one, then by the Telegram ID field, otherwise a new one. */
async function counterpartyFor(user, r) {
  const clients = readJson(CLIENTS_FILE(), {});
  const known = clients[user.id]?.counterpartyId;
  if (known) return known;

  let cp = r.attrId ? await ms.findCounterpartyByAttribute(r.attrId, String(user.id)) : null;
  if (!cp) {
    cp = await ms.createCounterparty({
      name: who(user),
      companyType: 'individual',
      tags: [config.msCounterpartyTag].filter(Boolean),
      description: `${config.msOrderNote}. Telegram ID ${user.id}${user.username ? `, @${user.username}` : ''}`,
      ...(r.attrId ? { attributes: [{ ...ms.attrRef('counterparty', r.attrId), value: String(user.id) }] } : {}),
    });
    console.log(`[orders] new counterparty ${cp.id} for Telegram ${user.id}`);
  }
  clients[user.id] = { ...clients[user.id], counterpartyId: cp.id };
  writeJson(CLIENTS_FILE(), clients);
  return cp.id;
}

function describe(order, user, tempNumber) {
  const lines = [`${config.msOrderNote}${tempNumber ? `, список №${tempNumber}` : ''}, ${who(user)}, Telegram ID ${user.id}`];
  if (order.comment) lines.push(`Комментарий клиента: ${order.comment}`);
  return lines.join('\n');
}

/**
 * Creates the MoySklad order. `order` = { items: [{ product, qty }], comment }.
 * Returns { id, name, sum, link }. `name` is MoySklad's order number.
 */
async function create(order, user, tempNumber = null) {
  const r = await getRefs();
  const agentId = await counterpartyFor(user, r);
  const doc = await ms.createCustomerOrder({
    organization: ms.ref('organization', r.orgId),
    agent: ms.ref('counterparty', agentId),
    ...(r.channelId ? { salesChannel: ms.ref('saleschannel', r.channelId) } : {}),
    description: describe(order, user, tempNumber),
    positions: order.items.map(({ product, qty }) => ({
      quantity: qty,
      price: product.price || 0,
      reserve: 0,
      assortment: ms.ref('product', product.id),
    })),
  });
  console.log(`[orders] MoySklad order ${doc.name} for Telegram ${user.id} (${order.items.length} lines)`);
  return { id: doc.id, name: doc.name, sum: doc.sum || 0, link: doc.meta?.uuidHref || null };
}

// ── retry: when MoySklad is down, the client still gets the list ────────────
function queue(order, user, tempNumber) {
  const pending = readJson(PENDING_FILE(), []);
  pending.push({
    key: `${Date.now()}-${user.id}-${tempNumber}`,
    tempNumber,
    user: { id: user.id, first_name: user.first_name, last_name: user.last_name, username: user.username },
    items: order.items.map(({ product, qty }) => ({ id: product.id, qty })),
    comment: order.comment,
    attempts: 0,
    queuedAt: new Date().toISOString(),
  });
  writeJson(PENDING_FILE(), pending);
}

let retrying = false;
async function retryPending() {
  if (retrying) return;
  retrying = true;
  try {
    const pending = readJson(PENDING_FILE(), []);
    if (!pending.length) return;
    const cat = await catalog.get();
    const left = new Map(); // key → updated entry, for lists that still failed
    for (const p of pending) {
      const items = p.items
        .map(({ id, qty }) => ({ product: cat.productById.get(id), qty }))
        .filter((it) => it.product);
      if (!items.length) {
        console.error(`[orders] list №${p.tempNumber}: no products left in the catalog, dropped`);
        continue;
      }
      try {
        await create({ items, comment: p.comment }, p.user, p.tempNumber);
      } catch (err) {
        p.attempts += 1;
        if (p.attempts >= MAX_ATTEMPTS) {
          console.error(`[orders] list №${p.tempNumber} for Telegram ${p.user.id}: gave up after ${p.attempts} tries:`, err.message);
        } else {
          left.set(p.key, p);
        }
      }
    }
    // Re-read: a list may have been queued while we were retrying.
    const tried = new Set(pending.map((p) => p.key));
    const now = readJson(PENDING_FILE(), []);
    writeJson(PENDING_FILE(), now.filter((p) => !tried.has(p.key) || left.has(p.key)).map((p) => left.get(p.key) || p));
  } catch (err) {
    console.error('[orders] retry failed:', err.message);
  } finally {
    retrying = false;
  }
}

function startRetryLoop() {
  if (!config.ordersEnabled) return;
  setInterval(retryPending, config.msRetrySeconds * 1000).unref();
}

module.exports = { create, queue, retryPending, startRetryLoop };
