'use strict';
// Turns each list a client sends into one customer order in MoySklad,
// marked as coming from the Telegram catalog. Off unless MOYSKLAD_ORDERS=on.
const config = require('./config');
const catalog = require('./catalog');
const ms = require('./moysklad');
const store = require('./store');

const pending = store.queue('pending-orders.json');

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

/** The client's counterparty: remembered one, then by Telegram ID field, then by phone, otherwise a new one. */
async function counterpartyFor(user, r) {
  const client = store.getClient(user.id);
  if (client.counterpartyId) return client.counterpartyId;

  let cp = r.attrId ? await ms.findCounterpartyByAttribute(r.attrId, String(user.id)) : null;
  if (!cp && client.phone) cp = await ms.findCounterpartyByPhone(client.phone);
  if (!cp) {
    cp = await ms.createCounterparty({
      name: who(user),
      companyType: 'individual',
      ...(client.phone ? { phone: client.phone } : {}),
      tags: [config.msCounterpartyTag].filter(Boolean),
      description: `${config.msOrderNote}. Telegram ID ${user.id}${user.username ? `, @${user.username}` : ''}`,
      ...(r.attrId ? { attributes: [{ ...ms.attrRef('counterparty', r.attrId), value: String(user.id) }] } : {}),
    });
    console.log(`[orders] new counterparty ${cp.id} for Telegram ${user.id}`);
  }
  store.updateClient(user.id, { counterpartyId: cp.id });
  return cp.id;
}

function describe(order, user, tempNumber) {
  const lines = [`${config.msOrderNote}${tempNumber ? `, список №${tempNumber}` : ''}, ${who(user)}, Telegram ID ${user.id}`];
  if (order.comment) lines.push(`Комментарий клиента: ${order.comment}`);
  return lines.join('\n');
}

/**
 * Creates the MoySklad order. `order` = { items: [{ product, qty }], comment }.
 * Returns { id, name, sum, link }. `name` is MoySklad's order number, `sum` is in tiyin.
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

/** The client shared a phone: write it on their counterparty, if they have one. */
async function savePhone(tgId, phone) {
  const { counterpartyId } = store.getClient(tgId);
  if (!config.ordersEnabled || !counterpartyId) return;
  try {
    const cp = await ms.getCounterparty(counterpartyId);
    if (!cp.phone) await ms.updateCounterparty(counterpartyId, { phone });
  } catch (err) {
    console.error(`[orders] could not add phone to counterparty ${counterpartyId}:`, err.message);
  }
}

// ── retry: when MoySklad is down, the client still gets the list ────────────
function queue(order, user, tempNumber) {
  pending.push({
    tempNumber,
    user: { id: user.id, first_name: user.first_name, last_name: user.last_name, username: user.username },
    items: order.items.map(({ product, qty }) => ({ id: product.id, qty })),
    comment: order.comment,
    queuedAt: new Date().toISOString(),
  });
}

async function retryPending() {
  if (!pending.size()) return;
  const cat = await catalog.get().catch(() => null);
  if (!cat) return;
  await pending.run(async (p) => {
    const items = p.items.map(({ id, qty }) => ({ product: cat.productById.get(id), qty })).filter((it) => it.product);
    if (!items.length) return console.error(`[orders] list №${p.tempNumber}: no products left in the catalog, dropped`);
    await create({ items, comment: p.comment }, p.user, p.tempNumber);
  });
}

function startRetryLoop() {
  if (!config.ordersEnabled) return;
  setInterval(() => retryPending().catch((e) => console.error('[orders] retry failed:', e.message)), config.msRetrySeconds * 1000).unref();
}

module.exports = { create, queue, savePhone, retryPending, startRetryLoop };
