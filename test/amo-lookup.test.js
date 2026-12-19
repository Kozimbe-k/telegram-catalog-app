'use strict';
// Read-only phone lookup against a mock amoCRM: only GET requests, nothing written.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');

test('amoCRM phone lookup only reads', async (t) => {
  const calls = [];
  const server = http.createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`);
    const u = new URL(req.url, 'http://x');
    const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/api/v4/contacts' && u.searchParams.get('query') === '941071008') {
      return json({ _embedded: { contacts: [
        { id: 5, name: 'Abdulbori', responsible_user_id: 9, created_at: 1766000000, custom_fields_values: [{ field_code: 'PHONE', values: [{ value: '+998 94 107 10 08' }] }] },
        { id: 6, name: 'Other', custom_fields_values: [{ field_code: 'PHONE', values: [{ value: '+998 90 000 00 00' }] }] },
      ] } });
    }
    if (u.pathname === '/api/v4/contacts/5') return json({ id: 5, _embedded: { leads: [{ id: 77 }] } });
    if (u.pathname === '/api/v4/leads' && u.searchParams.get('filter[id][]') === '77') {
      return json({ _embedded: { leads: [{ id: 77, name: 'Facebook', pipeline_id: 1, status_id: 2, responsible_user_id: 9, created_at: 1766000000 }] } });
    }
    res.writeHead(204); res.end();
  }).listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  Object.assign(process.env, { DATA_DIR: os.tmpdir(), AMO_DOMAIN: `http://127.0.0.1:${server.address().port}`, AMO_TOKEN: 'T', AMO_STATUS_NEW: '1' });
  const amocrm = require('../src/amocrm');
  const hit = await amocrm.lookupPhone('94 107 10 08');
  assert.deepStrictEqual(hit.contacts.map((c) => [c.id, c.leads.map((l) => l.id)]), [[5, [77]]]);
  assert.deepStrictEqual(hit.leads, []);
  const miss = await amocrm.lookupPhone('+998979967887');
  assert.deepStrictEqual(miss, { contacts: [], leads: [] });
  const lines = [];
  const log = console.log;
  console.log = (...a) => lines.push(a.join(' '));
  try { await require('../src/amo-lookup').run(['941071008', '979967887']); } finally { console.log = log; }
  assert.match(lines.join('\n'), /941071008: contact 5 "Abdulbori".*1 lead\(s\)\n.*lead 77 "Facebook" pipeline 1 status 2/);
  assert.match(lines.join('\n'), /979967887: nothing in amoCRM/);
  assert.ok(calls.every((c) => c.startsWith('GET ')), 'only GET requests');
});
