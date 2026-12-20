'use strict';
// Ad form leads from a Google Sheet (Meta lead ads export) into amoCRM.
// Off unless SHEET_LEADS=on. Every few minutes the bot reads the sheet through its
// "anyone with the link" CSV export, takes rows it has not handled yet and, for each,
// finds the amoCRM contact by phone (or creates it) and adds a lead in AMO_STATUS_NEW,
// the stage Charos calls. A phone with an open lead gets a note on that lead instead.
const config = require('./config');
const amocrm = require('./amocrm');
const store = require('./store');

const STATE = 'sheet-leads.json';
const CLOSED = new Set([142, 143]); // amoCRM: won, lost
const MAX_ATTEMPTS = 30;
const MAX_PER_RUN = 50;

const enabled = () => config.sheetLeadsEnabled && Boolean(config.sheetLeadsUrl) && amocrm.enabled();

/** The sheet's link or ID → its CSV export address. Any other http(s) address is used as is. */
function csvUrl(link, gid) {
  const s = String(link || '').trim();
  const id = s.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1] || (/^[\w-]{20,}$/.test(s) ? s : null);
  if (!id) return s;
  const g = gid || s.match(/[#&?]gid=(\d+)/)?.[1] || '0';
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${g}`;
}

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}

/** "p:+998 90 123-45-67" → "+998901234567"; 9 digits are taken as an Uzbek number. */
function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length === 9 ? `+998${digits}` : `+${digits}`;
}

// Columns Meta always adds; any other column is a form question and goes into the note.
const META_COLS = new Set(['id', 'created_time', 'ad_id', 'ad_name', 'adset_id', 'adset_name', 'campaign_id', 'campaign_name',
  'form_id', 'form_name', 'is_organic', 'platform', 'full_name', 'phone_number', 'lead_status']);
const PLATFORMS = { ig: 'Instagram', fb: 'Facebook' };

/** Rows → leads: { key, time, name, phone, platform, campaign, ad, form, answers } */
function toLeads(rows) {
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  const col = (name) => head.indexOf(name);
  return rows.slice(1).map((r) => {
    const get = (name) => (col(name) >= 0 ? String(r[col(name)] ?? '').trim() : '');
    const answers = head
      .map((h, i) => [h, String(r[i] ?? '').trim()])
      .filter(([h, v]) => h && v && !META_COLS.has(h) && normalizePhone(v) !== normalizePhone(get('phone_number')));
    const phone = normalizePhone(get('phone_number'));
    const created = get('created_time');
    return {
      key: get('id') || `${phone}|${created}`,
      time: created ? new Date(created) : null,
      name: (get('full_name') || answers.find(([h]) => /ism|name|имя/i.test(h))?.[1] || '').slice(0, 100),
      phone,
      platform: PLATFORMS[get('platform')] || get('platform'),
      campaign: get('campaign_name'),
      ad: get('ad_name'),
      form: get('form_name'),
      answers: answers.filter(([h]) => !/ism|name|имя/i.test(h)),
    };
  });
}

const tashkentTime = (d) => d.toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function noteText(lead, again) {
  const lines = [again ? 'Повторная заявка из рекламной формы' : 'Заявка из рекламной формы'];
  lines.push(`Имя: ${lead.name || '—'}`, `Телефон: ${lead.phone}`);
  if (lead.time && !isNaN(lead.time)) lines.push(`Время заявки: ${tashkentTime(lead.time)} (Ташкент)`);
  if (lead.platform) lines.push(`Платформа: ${lead.platform}`);
  const ad = [lead.campaign && `кампания ${lead.campaign}`, lead.ad && `объявление ${lead.ad}`, lead.form && `форма ${lead.form}`].filter(Boolean);
  if (ad.length) lines.push(`Реклама: ${ad.join(', ')}`);
  for (const [q, a] of lead.answers) lines.push(`${q.replace(/_/g, ' ').trim()}: ${a.replace(/_/g, ' ').trim()}`);
  return lines.join('\n');
}

/** Which rows to send now: not handled yet, not older than SHEET_LEADS_SINCE, with an allowed phone. */
function pick(leads, state, since, prefix) {
  return leads.filter((l) => {
    if (state.done[l.key]) return false;
    if (since && (!l.time || isNaN(l.time) || l.time < since)) return false;
    return true;
  }).map((l) => ({ ...l, skip: !l.phone ? 'no phone' : prefix && !l.phone.startsWith(prefix) ? `phone not ${prefix}` : null }));
}

async function sendLead(lead) {
  const contact = await amocrm.findContactByPhone(lead.phone);
  if (contact) {
    const open = (await amocrm.contactLeads(contact.id)).filter((l) => !CLOSED.has(l.status_id)
      && (!config.amoPipelineId || String(l.pipeline_id) === String(config.amoPipelineId)));
    if (open.length) {
      await amocrm.addNote(open[0].id, noteText(lead, true));
      console.log(`[sheet] ${lead.key}: phone already has open lead ${open[0].id}, added a note`);
      return { leadId: open[0].id, note: true };
    }
  }
  const tag = config.sheetLeadsTag;
  const { leadId } = await amocrm.createLead({
    name: `${tag}, ${lead.name || lead.phone}`,
    price: 0,
    statusId: config.amoStatusNew,
    tag,
    contact: contact ? { id: contact.id } : { name: lead.name || lead.phone, phone: lead.phone },
  });
  // the lead exists from here on: a failed note must not create a second lead
  await amocrm.addNote(leadId, noteText(lead, false)).catch((e) => console.error(`[sheet] note on lead ${leadId} failed:`, e.message));
  console.log(`[sheet] ${lead.key}: amoCRM lead ${leadId}${contact ? ` (existing contact ${contact.id})` : ''}`);
  return { leadId };
}

/** SHEET_LEADS_URL may hold several sheet links, separated by spaces, commas or new lines. */
function sheetUrls(value = config.sheetLeadsUrl, gid = config.sheetLeadsGid) {
  return [...new Set(String(value || '').split(/[\s,]+/).filter(Boolean).map((s) => csvUrl(s, gid)))];
}

async function fetchSheet(url) {
  const res = await fetch(url, { redirect: 'follow' });
  const type = res.headers.get('content-type') || '';
  const text = await res.text();
  if (!res.ok || /text\/html/i.test(type)) {
    throw new Error(`sheet answered ${res.status} ${type.split(';')[0]}: is it open to anyone with the link?`);
  }
  return parseCsv(text);
}

let running = false;
async function runOnce() {
  if (running) return;
  running = true;
  try {
    const state = store.read(STATE, { done: {}, tries: {} });
    state.done ||= {};
    state.tries ||= {};
    const urls = sheetUrls();
    // older state had one sheet and a single "started" time: it belongs to the first sheet
    if (!state.sheets) state.sheets = state.started && urls[0] ? { [urls[0]]: state.started } : {};
    const rows = [];
    for (const [i, url] of urls.entries()) {
      let sheetRows;
      try {
        sheetRows = toLeads(await fetchSheet(url));
      } catch (err) {
        console.error(`[sheet] could not read sheet ${i + 1}:`, err.message);
        continue;
      }
      if (!config.sheetLeadsSince && !state.sheets[url]) {
        // no start time given: only rows that arrive after the first look at this sheet are sent
        for (const l of sheetRows) state.done[l.key] ||= { skipped: 'before start', at: new Date().toISOString() };
        state.sheets[url] = new Date().toISOString();
        store.write(STATE, state);
        console.log(`[sheet] first look at sheet ${i + 1}: ${sheetRows.length} existing row(s) left as they are`);
        continue;
      }
      state.sheets[url] ||= new Date().toISOString();
      rows.push(...sheetRows);
    }
    const todo = pick(rows, state, config.sheetLeadsSince, config.sheetLeadsPhonePrefix).slice(0, MAX_PER_RUN);
    for (const lead of todo) {
      if (lead.skip) {
        console.log(`[sheet] ${lead.key}: skipped (${lead.skip})`);
        state.done[lead.key] = { skipped: lead.skip, at: new Date().toISOString() };
        continue;
      }
      try {
        const out = await sendLead(lead);
        state.done[lead.key] = { ...out, at: new Date().toISOString() };
        delete state.tries[lead.key];
      } catch (err) {
        state.tries[lead.key] = (state.tries[lead.key] || 0) + 1;
        console.error(`[sheet] ${lead.key}: amoCRM failed (try ${state.tries[lead.key]}):`, err.message);
        if (state.tries[lead.key] >= MAX_ATTEMPTS) {
          state.done[lead.key] = { failed: err.message.slice(0, 200), at: new Date().toISOString() };
          delete state.tries[lead.key];
        }
      } finally {
        store.write(STATE, state);
      }
    }
    store.write(STATE, state);
  } catch (err) {
    console.error('[sheet] could not read the sheet:', err.message);
  } finally {
    running = false;
  }
}

/**
 * One-time import: the rows of SHEET_IMPORT_URL whose id is in SHEET_IMPORT_IDS go to amoCRM
 * the same way as watched rows (open lead on that phone: a note; otherwise a new lead).
 * Rows already handled are never sent twice. Remove both settings once the log shows "[import] done".
 */
async function importOnce(url = config.sheetImportUrl, ids = config.sheetImportIds) {
  if (!url || !ids.length || !amocrm.enabled()) return;
  if (running) { setTimeout(() => importOnce(url, ids), 10000).unref(); return; }
  running = true;
  try {
    const state = store.read(STATE, { done: {}, tries: {} });
    state.done ||= {};
    state.tries ||= {};
    const rows = toLeads(await fetchSheet(csvUrl(url, '')));
    const wanted = new Set(ids);
    for (const id of ids) if (!rows.some((l) => l.key === id)) console.log(`[import] ${id}: not in the sheet`);
    for (const lead of rows.filter((l) => wanted.has(l.key))) {
      if (state.done[lead.key]) { console.log(`[import] ${lead.key}: already handled`); continue; }
      const prefix = config.sheetLeadsPhonePrefix;
      const skip = !lead.phone ? 'no phone' : prefix && !lead.phone.startsWith(prefix) ? `phone not ${prefix}` : null;
      if (skip) { console.log(`[import] ${lead.key}: skipped (${skip})`); continue; }
      try {
        const out = await sendLead(lead);
        state.done[lead.key] = { ...out, imported: true, at: new Date().toISOString() };
        console.log(`[import] ${lead.key}: ${out.note ? `note on open lead ${out.leadId}` : `new lead ${out.leadId}`}`);
      } catch (err) {
        console.error(`[import] ${lead.key}: amoCRM failed:`, err.message);
      } finally {
        store.write(STATE, state);
      }
    }
  } catch (err) {
    console.error('[import] could not read the sheet:', err.message);
  } finally {
    running = false;
    console.log('[import] done');
  }
}

function startImport() {
  if (config.sheetImportUrl && config.sheetImportIds.length) setTimeout(() => importOnce(), 8000).unref();
}

function start() {
  if (!config.sheetLeadsEnabled) return;
  if (!enabled()) {
    console.warn('[sheet] SHEET_LEADS is on but SHEET_LEADS_URL or the amoCRM settings are missing: off');
    return;
  }
  console.log(`[sheet] watching ${sheetUrls().length} lead sheet(s) every ${config.sheetLeadsMinutes} min${config.sheetLeadsSince ? `, rows from ${config.sheetLeadsSince.toISOString()}` : ''}`);
  setTimeout(runOnce, 5000).unref();
  setInterval(runOnce, config.sheetLeadsMinutes * 60 * 1000).unref();
}

module.exports = { start, startImport, importOnce, runOnce, csvUrl, sheetUrls, parseCsv, normalizePhone, toLeads, pick, noteText };
