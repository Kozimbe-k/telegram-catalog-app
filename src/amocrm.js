'use strict';
// Minimal amoCRM API v4 client: creates the lead for Charos, moves it, updates the contact.
const config = require('./config');

const enabled = () => Boolean(config.amoDomain && config.amoToken && config.amoStatusNew);

async function amo(method, apiPath, body) {
  const base = /^https?:\/\//.test(config.amoDomain) ? config.amoDomain : `https://${config.amoDomain}`;
  const res = await fetch(`${base}/api/v4${apiPath}`, {
    method,
    headers: { Authorization: `Bearer ${config.amoToken}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`amoCRM ${res.status} for ${method} ${apiPath}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const phoneField = (phone) => ({ field_code: 'PHONE', values: [{ value: phone, enum_code: 'WORK' }] });
const textField = (id, value) => ({ field_id: Number(id), values: [{ value: String(value) }] });

/**
 * Creates one lead with its contact in one request (POST /leads/complex).
 * contact = { id } for a known contact, or { name, phone, username } for a new one.
 * Returns { leadId, contactId }.
 */
async function createLead({ name, price, statusId, contact, tag = config.amoTag }) {
  const contactJson = contact.id
    ? { id: Number(contact.id) }
    : {
        first_name: contact.name,
        custom_fields_values: [
          ...(contact.phone ? [phoneField(contact.phone)] : []),
          ...(config.amoTgUsernameFieldId && contact.username ? [textField(config.amoTgUsernameFieldId, `@${contact.username}`)] : []),
        ],
      };
  const [out] = await amo('POST', '/leads/complex', [
    {
      name,
      price: Math.round(price || 0),
      ...(config.amoPipelineId ? { pipeline_id: Number(config.amoPipelineId) } : {}),
      status_id: Number(statusId),
      ...(config.amoSourceFieldId && tag ? { custom_fields_values: [textField(config.amoSourceFieldId, tag)] } : {}),
      _embedded: {
        tags: tag ? [{ name: tag }] : [],
        contacts: [contactJson],
      },
    },
  ]);
  return { leadId: out.id, contactId: out.contact_id || contact.id || null };
}

async function addNote(leadId, text) {
  return amo('POST', `/leads/${leadId}/notes`, [{ note_type: 'common', params: { text } }]);
}

async function moveLead(leadId, statusId) {
  return amo('PATCH', '/leads', [{ id: Number(leadId), status_id: Number(statusId), ...(config.amoPipelineId ? { pipeline_id: Number(config.amoPipelineId) } : {}) }]);
}

async function setContactPhone(contactId, phone) {
  return amo('PATCH', '/contacts', [{ id: Number(contactId), custom_fields_values: [phoneField(phone)] }]);
}

const digitsOf = (v) => String(v || '').replace(/\D/g, '');

/** The first contact whose phone ends with the same 9 digits (the number without the country code). */
async function findContactByPhone(phone) {
  const tail = digitsOf(phone).slice(-9);
  if (tail.length < 9) return null;
  const out = await amo('GET', `/contacts?query=${tail}&limit=50`);
  const list = out?._embedded?.contacts || [];
  return list.find((c) => (c.custom_fields_values || []).some((f) => f.field_code === 'PHONE'
    && (f.values || []).some((v) => digitsOf(v.value).endsWith(tail)))) || null;
}

/** The contact's leads with their stage: [{ id, status_id, pipeline_id }] */
async function contactLeads(contactId) {
  const c = await amo('GET', `/contacts/${Number(contactId)}?with=leads`);
  const ids = (c?._embedded?.leads || []).map((l) => l.id).slice(-50);
  if (!ids.length) return [];
  const out = await amo('GET', `/leads?${ids.map((id) => `filter[id][]=${Number(id)}`).join('&')}&limit=50`);
  return out?._embedded?.leads || [];
}

/**
 * Read-only: everything amoCRM holds for a phone, as the bot's key sees it.
 * Returns { contacts: [{ id, name, responsible_user_id, created_at, leads: [...] }], leads: [...] }
 */
async function lookupPhone(phone) {
  const tail = digitsOf(phone).slice(-9);
  if (tail.length < 9) return { contacts: [], leads: [] };
  const found = (await amo('GET', `/contacts?query=${tail}&limit=50`))?._embedded?.contacts || [];
  const contacts = [];
  for (const c of found) {
    const hasPhone = (c.custom_fields_values || []).some((f) => f.field_code === 'PHONE'
      && (f.values || []).some((v) => digitsOf(v.value).endsWith(tail)));
    if (!hasPhone) continue;
    contacts.push({ id: c.id, name: c.name, responsible_user_id: c.responsible_user_id, created_at: c.created_at,
      leads: await contactLeads(c.id) });
  }
  const leads = (await amo('GET', `/leads?query=${tail}&limit=50`))?._embedded?.leads || [];
  return { contacts, leads };
}

module.exports = { enabled, createLead, addNote, moveLead, setContactPhone, findContactByPhone, contactLeads, lookupPhone };
