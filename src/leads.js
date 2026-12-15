'use strict';
// The amoCRM lead for each list: in New leads when the client's phone is known
// (Charos calls it), otherwise in the No phone stage until they share it.
const config = require('./config');
const amocrm = require('./amocrm');
const store = require('./store');

const pending = store.queue('pending-leads.json');

const fullName = (u) => [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || `Telegram ${u.id}`;

function noteText({ items, comment }, user, number, msOrder) {
  const lines = [`${config.msOrderNote}, список №${number}`];
  lines.push(`Telegram: ${user.username ? '@' + user.username + ', ' : ''}ID ${user.id}`);
  lines.push('');
  items.forEach((it, i) => lines.push(`${i + 1}. ${it.name} — ${it.qty} шт.${it.article ? ` (арт. ${it.article})` : ''}`));
  if (comment) lines.push('', `Комментарий клиента: ${comment}`);
  if (msOrder?.link) lines.push('', `Заказ в МойСклад: ${msOrder.link}`);
  return lines.join('\n');
}

/** Builds the job from a sent list. items = [{ product, qty }] */
function jobFrom(order, user, number, msOrder) {
  return {
    user: { id: user.id, first_name: user.first_name, last_name: user.last_name, username: user.username },
    number: String(number),
    price: msOrder ? msOrder.sum / 100 : 0, // MoySklad sums are in tiyin
    note: noteText(
      { items: order.items.map(({ product, qty }) => ({ name: product.name.ru, article: product.article, qty })), comment: order.comment },
      user, number, msOrder
    ),
  };
}

async function createFromJob(job) {
  const client = store.getClient(job.user.id);
  const hasPhone = Boolean(client.phone);
  const statusId = hasPhone || !config.amoStatusNoPhone ? config.amoStatusNew : config.amoStatusNoPhone;
  const { leadId, contactId } = await amocrm.createLead({
    name: `${config.amoTag || 'Telegram'}, заказ №${job.number}`,
    price: job.price,
    statusId,
    contact: client.amoContactId
      ? { id: client.amoContactId }
      : { name: fullName(job.user), phone: client.phone, username: job.user.username },
  });
  const patch = { amoContactId: contactId || client.amoContactId };
  if (!hasPhone && config.amoStatusNoPhone) patch.noPhoneLeads = [...(client.noPhoneLeads || []), leadId];
  store.updateClient(job.user.id, patch);
  // the lead exists from here on: a failed note must not create a second lead on retry
  await amocrm.addNote(leadId, job.note).catch((e) => console.error(`[leads] note on lead ${leadId} failed:`, e.message));
  console.log(`[leads] amoCRM lead ${leadId} for Telegram ${job.user.id} in ${hasPhone ? 'New leads' : 'No phone'}`);
  return leadId;
}

/** Called after a list is sent. Never throws: a failed lead is retried later. */
async function onList(order, user, number, msOrder) {
  if (!amocrm.enabled()) return;
  const job = jobFrom(order, user, number, msOrder);
  try {
    await createFromJob(job);
  } catch (err) {
    console.error(`[leads] amoCRM lead for list №${number} failed, queued:`, err.message);
    pending.push(job);
  }
}

/** The client shared their phone: add it to their contact and move waiting leads to New leads. */
async function onPhone(tgId) {
  if (!amocrm.enabled()) return;
  const client = store.getClient(tgId);
  try {
    if (client.amoContactId) await amocrm.setContactPhone(client.amoContactId, client.phone);
    const moved = [];
    for (const leadId of client.noPhoneLeads || []) {
      await amocrm.moveLead(leadId, config.amoStatusNew);
      moved.push(leadId);
    }
    if (moved.length) {
      store.updateClient(tgId, { noPhoneLeads: [] });
      console.log(`[leads] moved ${moved.length} lead(s) of Telegram ${tgId} to New leads`);
    }
  } catch (err) {
    console.error(`[leads] could not update amoCRM after phone from Telegram ${tgId}:`, err.message);
  }
}

function startRetryLoop() {
  if (!amocrm.enabled()) return;
  setInterval(() => pending.run(createFromJob).catch((e) => console.error('[leads] retry failed:', e.message)), config.msRetrySeconds * 1000).unref();
}

module.exports = { onList, onPhone, startRetryLoop };
