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
async function createLead({ name, price, statusId, contact }) {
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
      ...(config.amoSourceFieldId ? { custom_fields_values: [textField(config.amoSourceFieldId, config.amoTag)] } : {}),
      _embedded: {
        tags: config.amoTag ? [{ name: config.amoTag }] : [],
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

module.exports = { enabled, createLead, addNote, moveLead, setContactPhone };
