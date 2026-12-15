'use strict';
// Turns the client's selection into the list message and sends it to their chat.
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const catalog = require('./catalog');
const telegram = require('./telegram');
const orders = require('./orders');
const leads = require('./leads');
const { t } = require('./i18n');

const MAX_LINES = 300;
const MAX_QTY = 999;
const MAX_COMMENT = 1000;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function nextNumber() {
  const file = path.join(config.dataDir, 'state.json');
  let state = { lastNumber: 0 };
  try {
    state = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* first run */
  }
  state.lastNumber = (state.lastNumber || 0) + 1;
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state));
  } catch (err) {
    // the list is still sent; only the numbering may repeat after a restart
    console.warn('[order] could not save list counter:', err.message);
  }
  return state.lastNumber;
}

/** Checks the request body against the catalog. Throws a 400-style error. */
function validate(body, cat) {
  const bad = (m) => Object.assign(new Error(m), { status: 400 });
  if (!body || !Array.isArray(body.items) || body.items.length === 0) throw bad('empty list');
  if (body.items.length > MAX_LINES) throw bad('too many lines');
  const items = [];
  const seen = new Set();
  for (const it of body.items) {
    const product = cat.productById.get(String(it?.id));
    const qty = Number(it?.qty);
    if (!product) continue; // product removed from the catalog meanwhile
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw bad('bad quantity');
    if (seen.has(product.id)) continue;
    seen.add(product.id);
    items.push({ product, qty });
  }
  if (!items.length) throw bad('no known products');
  return {
    items,
    lang: body.lang === 'uz' ? 'uz' : 'ru',
    comment: String(body.comment || '').trim().slice(0, MAX_COMMENT),
  };
}

function formatMessage({ items, lang, comment }, cat, number, user) {
  const L = t[lang];
  const date = new Date().toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' });
  const who = user ? [user.first_name, user.last_name].filter(Boolean).join(' ') + (user.username ? ` (@${user.username})` : '') : '';

  const lines = [];
  lines.push(`🏋️ <b>${esc(L.listTitle)}${number ? ` №${number}` : ''}</b>`);
  lines.push(esc([config.companyName, date, who].filter(Boolean).join(' · ')));

  // group by category, in catalog order
  const folderOrder = new Map(cat.folders.map((f, i) => [f.id, i]));
  const groups = new Map();
  for (const it of items) {
    const key = it.product.folderId;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  const sorted = [...groups.entries()].sort((a, b) => (folderOrder.get(a[0]) ?? 1e9) - (folderOrder.get(b[0]) ?? 1e9));

  let i = 0;
  let units = 0;
  for (const [folderId, group] of sorted) {
    lines.push('');
    lines.push(`<b>${esc(catalog.folderPath(cat, folderId, lang))}</b>`);
    for (const { product, qty } of group) {
      i += 1;
      units += qty;
      const name = product.name[lang] || product.name.ru;
      const art = product.article ? ` · ${L.article} <code>${esc(product.article)}</code>` : '';
      lines.push(`${i}. ${esc(name)} — <b>${qty} ${L.pcs}</b>${art}`);
    }
  }
  lines.push('');
  lines.push(esc(L.total(i, units)));
  if (comment) {
    lines.push('');
    lines.push(`💬 <b>${esc(L.comment)}:</b> ${esc(comment)}`);
  }
  // With MoySklad orders on, the team already has the list: no need to forward it.
  if (!config.ordersEnabled) {
    lines.push('');
    lines.push(esc(L.forward));
  }
  return lines;
}

/** Splits lines into Telegram-sized messages (limit 4096 chars). */
function chunk(lines, limit = 3900) {
  const out = [];
  let cur = '';
  for (const line of lines) {
    if (cur && cur.length + line.length + 1 > limit) {
      out.push(cur);
      cur = '';
    }
    cur += (cur ? '\n' : '') + line;
  }
  if (cur) out.push(cur);
  return out;
}

async function handleOrder(body) {
  const cat = await catalog.get();
  const order = validate(body, cat);

  // Without a bot token (local preview in a browser) just return the text.
  if (!config.botToken) {
    const lines = formatMessage(order, cat, 0, null);
    return { ok: true, preview: lines.join('\n') };
  }

  const user = telegram.verifyInitData(body.initData);
  if (!user) throw Object.assign(new Error('unauthorized'), { status: 401 });

  let number;
  let auto = false;
  let msOrder = null;
  if (config.ordersEnabled) {
    try {
      msOrder = await orders.create(order, user);
      number = msOrder.name;
      auto = true;
    } catch (err) {
      // MoySklad down or misconfigured: the client still gets the list, the order is retried later
      number = nextNumber();
      console.error(`[order] MoySklad order failed, list №${number} queued for retry:`, err.message);
      orders.queue(order, user, number);
      auto = true;
    }
  } else {
    number = nextNumber();
  }
  const parts = chunk(formatMessage(order, cat, number, user));
  const L = t[order.lang];
  for (let k = 0; k < parts.length; k++) {
    const last = k === parts.length - 1;
    await telegram.api('sendMessage', {
      chat_id: user.id,
      text: parts[k],
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(last && config.managerUsername && !config.ordersEnabled
        ? { reply_markup: { inline_keyboard: [[{ text: L.writeManager, url: `https://t.me/${config.managerUsername}` }]] } }
        : {}),
    });
  }
  console.log(`[order] list №${number} sent to ${user.id} (${order.items.length} lines)`);

  // amoCRM lead for Charos, and one more chance to share the phone
  await leads.onList(order, user, number, msOrder);
  const hasPhone = telegram.hasPhone(user.id);
  if (telegram.askPhoneEnabled() && !hasPhone) {
    await telegram.askPhone(user.id, order.lang).catch((e) => console.error('[order] phone ask failed:', e.message));
  }
  return { ok: true, number, ...(auto ? { auto: true } : {}), ...(telegram.askPhoneEnabled() ? { hasPhone } : {}) };
}

module.exports = { handleOrder, formatMessage, validate, chunk };
