'use strict';
// One-time, read-only check: with AMO_LOOKUP_PHONES set (numbers separated by spaces or commas),
// the bot logs what amoCRM holds for each number a few seconds after it starts:
// contacts, their leads (pipeline, stage, responsible user, created time) and leads found by search.
// It changes nothing in amoCRM. Remove the setting once the log has been read.
const config = require('./config');
const amocrm = require('./amocrm');

const when = (t) => (t ? new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '?');
const leadLine = (l) => `lead ${l.id} "${l.name || ''}" pipeline ${l.pipeline_id} status ${l.status_id} resp ${l.responsible_user_id} created ${when(l.created_at)}`;

async function run(phones = config.amoLookupPhones) {
  for (const phone of phones) {
    try {
      const { contacts, leads } = await amocrm.lookupPhone(phone);
      if (!contacts.length && !leads.length) { console.log(`[lookup] ${phone}: nothing in amoCRM`); continue; }
      for (const c of contacts) {
        console.log(`[lookup] ${phone}: contact ${c.id} "${c.name || ''}" resp ${c.responsible_user_id} created ${when(c.created_at)}, ${c.leads.length} lead(s)`);
        for (const l of c.leads) console.log(`[lookup] ${phone}:   ${leadLine(l)}`);
      }
      for (const l of leads) console.log(`[lookup] ${phone}: search found ${leadLine(l)}`);
    } catch (err) {
      console.error(`[lookup] ${phone}: failed:`, err.message);
    }
  }
  console.log('[lookup] done');
}

function start() {
  if (!config.amoLookupPhones.length || !amocrm.enabled()) return;
  setTimeout(run, 3000).unref();
}

module.exports = { start, run };
