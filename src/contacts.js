'use strict';
// The client tapped "Share phone": remember the number, thank them, show the catalog, update MoySklad and amoCRM.
const store = require('./store');
const telegram = require('./telegram');
const orders = require('./orders');
const leads = require('./leads');
const { t } = require('./i18n');

const normalize = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits ? `+${digits}` : '';
};

async function handle(msg, lang) {
  const tgId = msg.from.id;
  const phone = normalize(msg.contact.phone_number);
  if (!phone) return;
  const had = store.getClient(tgId).phone;
  store.updateClient(tgId, { phone });
  await telegram.api('sendMessage', {
    chat_id: msg.chat.id,
    text: t[lang].thanksPhone,
    reply_markup: { remove_keyboard: true },
  });
  // Phone first, then the greeting and the catalog button.
  await telegram.sendWelcome(msg.chat.id, lang, msg.from.first_name);
  if (had === phone) return;
  console.log(`[contacts] Telegram ${tgId} shared a phone`);
  await orders.savePhone(tgId, phone);
  await leads.onPhone(tgId);
}

module.exports = { handle, normalize };
