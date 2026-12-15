'use strict';
// Telegram Bot API: plain HTTPS calls, long polling, mini-app initData check.
const crypto = require('node:crypto');
const config = require('./config');
const { t, pickLang } = require('./i18n');
const store = require('./store');
const amocrm = require('./amocrm');

async function api(method, params = {}) {
  const res = await fetch(`${config.telegramApiUrl}/bot${config.botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
  if (!data.ok) {
    const err = new Error(`Telegram ${method}: ${data.description}`);
    err.code = data.error_code;
    throw err;
  }
  return data.result;
}

/**
 * Checks the initData string the mini-app sends, as described in
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 * Returns the Telegram user or null.
 */
function verifyInitData(initData, maxAgeSeconds = 24 * 3600) {
  if (!initData || !config.botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const checkString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(config.botToken).digest();
  const expected = crypto.createHmac('sha256', secret).update(checkString).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const authDate = Number(params.get('auth_date'));
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSeconds) return null;
  try {
    return JSON.parse(params.get('user'));
  } catch {
    return null;
  }
}

function catalogKeyboard(lang) {
  return { inline_keyboard: [[{ text: t[lang].open, web_app: { url: config.webAppUrl } }]] };
}

// The phone is asked only when amoCRM leads are on, because Charos needs it to call.
const askPhoneEnabled = () => amocrm.enabled();
const hasPhone = (tgId) => Boolean(store.getClient(tgId).phone);

/** A message with Telegram's own "Share phone" button (works in private chats only). */
async function askPhone(chatId, lang) {
  await api('sendMessage', {
    chat_id: chatId,
    text: t[lang].askPhone,
    reply_markup: {
      keyboard: [[{ text: t[lang].sharePhone, request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });
}

let contactHandler = null;
/** server.js wires this up, so this file needs nothing from orders or leads. */
const onContact = (fn) => (contactHandler = fn);

async function onMessage(msg) {
  if (!msg.chat || msg.chat.type !== 'private') return;
  const lang = pickLang(msg.from?.language_code);

  if (msg.contact) {
    // Only the client's own number counts: a forwarded contact of someone else is ignored.
    if (msg.contact.user_id && msg.contact.user_id === msg.from?.id && contactHandler) {
      await contactHandler(msg, lang);
    } else if (askPhoneEnabled()) {
      await askPhone(msg.chat.id, lang);
    }
    return;
  }

  // Phone first: until the client shares it, any message (including /start) only asks for it.
  // The greeting and the catalog button come after the phone (see contacts.js).
  if (askPhoneEnabled() && msg.from && !hasPhone(msg.from.id)) {
    await askPhone(msg.chat.id, lang);
    return;
  }
  await sendWelcome(msg.chat.id, lang, msg.from?.first_name);
}

/** The greeting with the "Open catalog" button. */
async function sendWelcome(chatId, lang, firstName) {
  if (!config.webAppUrl) {
    await api('sendMessage', { chat_id: chatId, text: t[lang].noWebApp });
    return;
  }
  await api('sendMessage', {
    chat_id: chatId,
    text: t[lang].welcome(firstName || ''),
    reply_markup: catalogKeyboard(lang),
  });
}

async function setup() {
  await api('deleteWebhook', { drop_pending_updates: false });
  if (config.webAppUrl) {
    // Default menu button (Russian) + Uzbek-specific commands
    await api('setChatMenuButton', {
      menu_button: { type: 'web_app', text: t.ru.menuButton, web_app: { url: config.webAppUrl } },
    });
  }
  await api('setMyCommands', { commands: t.ru.commands });
  await api('setMyCommands', { commands: t.uz.commands, language_code: 'uz' });
  const me = await api('getMe');
  console.log(`[bot] running as @${me.username}`);
}

async function startPolling() {
  if (!config.botToken) {
    console.warn('[bot] BOT_TOKEN is empty: bot is off, only the mini-app web server runs');
    return;
  }
  for (;;) {
    try {
      await setup();
      break;
    } catch (err) {
      console.error('[bot] setup failed, retrying in 10 s:', err.message);
      await new Promise((r) => setTimeout(r, 10000));
    }
  }
  let offset = 0;
  for (;;) {
    try {
      const updates = await api('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] });
      for (const u of updates) {
        offset = u.update_id + 1;
        if (u.message) onMessage(u.message).catch((e) => console.error('[bot] reply failed:', e.message));
      }
    } catch (err) {
      console.error('[bot] polling error:', err.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

module.exports = { api, verifyInitData, startPolling, askPhone, askPhoneEnabled, hasPhone, onContact, sendWelcome };
