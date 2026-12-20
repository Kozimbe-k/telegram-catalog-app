'use strict';
// Ad form sheet → amoCRM, against a mock sheet and a mock amoCRM.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const HEAD = 'id,created_time,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,form_name,is_organic,platform,full_name,phone_number,lead_status';
const row = (id, time, name, phone, platform = 'ig') =>
  `l:${id},${time},ag:1,V1,as:1,M1 - AA,c:1,CBO - Leads - 14.12,f:1,Sportleader - sms- 1,false,${platform},${name},p:${phone},CREATED`;

const sheet = { rows: [], html: false };
// a second form with its own questions, like the SMS 2 sheet
const HEAD2 = 'id,created_time,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,form_name,is_organic,platform,klub_ochmoqchimisiz?,qanday_kattalikda?,ismingiz?,telefon_raqamingiz?,phone_number,lead_status';
const row2 = (id, time, name, phone) =>
  `l:${id},${time},ag:2,V4,as:2,M1 - AA,c:2,CBO - Leads - 15-12 sms,f:2,Sportleader - sms,false,fb,fitness_klub_ochmoqchiman,500,${name},${phone.slice(-9)},p:${phone},CREATED`;
const sheet2 = { rows: [] };
const amo = { calls: [], nextLead: 500, down: false };
// existing amoCRM data: contact 10 has an open lead, contact 20 only a closed one
const contacts = [
  { id: 10, custom_fields_values: [{ field_code: 'PHONE', values: [{ value: '+998 90 111-22-33' }] }], leads: [{ id: 71, status_id: 1, pipeline_id: 7 }] },
  { id: 20, custom_fields_values: [{ field_code: 'PHONE', values: [{ value: '998902223344' }] }], leads: [{ id: 72, status_id: 143, pipeline_id: 7 }] },
];

const json = (res, o, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };

function mock(req, res) {
  const u = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (u.pathname === '/sheet.csv') {
      if (sheet.html) { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html>sign in</html>'); }
      res.writeHead(200, { 'Content-Type': 'text/csv' });
      return res.end([HEAD, ...sheet.rows].join('\r\n'));
    }
    if (u.pathname === '/sheet2.csv') {
      res.writeHead(200, { 'Content-Type': 'text/csv' });
      return res.end([HEAD2, ...sheet2.rows].join('\r\n'));
    }
    if (u.pathname.startsWith('/amo/api/v4/')) {
      assert.strictEqual(req.headers.authorization, 'Bearer AMO');
      const p = u.pathname.slice('/amo/api/v4'.length);
      const call = { method: req.method, path: p, query: u.search, body: body ? JSON.parse(body) : null };
      amo.calls.push(call);
      if (amo.down && req.method === 'POST') { res.writeHead(502); return res.end('down'); }
      if (p === '/contacts' && req.method === 'GET') {
        const q = u.searchParams.get('query');
        const found = contacts.filter((c) => c.custom_fields_values[0].values[0].value.replace(/\D/g, '').includes(q));
        if (!found.length) { res.writeHead(204); return res.end(); }
        return json(res, { _embedded: { contacts: found.map(({ leads, ...c }) => c) } });
      }
      const one = p.match(/^\/contacts\/(\d+)$/);
      if (one) {
        const c = contacts.find((x) => x.id === Number(one[1]));
        return json(res, { id: c.id, _embedded: { leads: c.leads.map((l) => ({ id: l.id })) } });
      }
      if (p === '/leads' && req.method === 'GET') {
        const ids = u.searchParams.getAll('filter[id][]').map(Number);
        return json(res, { _embedded: { leads: contacts.flatMap((c) => c.leads).filter((l) => ids.includes(l.id)) } });
      }
      if (p === '/leads/complex') {
        const id = amo.nextLead++;
        const c = call.body[0]._embedded.contacts[0];
        return json(res, [{ id, contact_id: c.id || 900 + id }]);
      }
      return json(res, { ok: true });
    }
    res.writeHead(404); res.end();
  });
}

test('sheet watcher', async (t) => {
  const server = http.createServer(mock).listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-'));
  Object.assign(process.env, {
    DATA_DIR: dataDir, AMO_DOMAIN: `${base}/amo`, AMO_TOKEN: 'AMO', AMO_PIPELINE_ID: '7', AMO_STATUS_NEW: '1',
    AMO_SOURCE_FIELD_ID: '55', SHEET_LEADS: 'on', SHEET_LEADS_URL: `${base}/sheet.csv`, SHEET_LEADS_SINCE: '2026-12-16T14:23+05:00',
  });
  const sl = require('../src/sheet-leads');
  const state = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'sheet-leads.json'), 'utf8'));
  const posts = () => amo.calls.filter((c) => c.method === 'POST');
  const notes2 = () => posts().filter((c) => /\/notes$/.test(c.path)).pop().body[0].params.text;

  sheet.rows = [
    row(1, '2026-12-16T04:00:00-05:00', 'Old Lead', '+998901234567'), // 14:00 Tashkent: before the start time
    row(2, '2026-12-16T04:30:00-05:00', 'Ali Valiyev', '+998935556677'), // new contact
    row(3, '2026-12-16T04:31:00-05:00', 'Amgad', '+201114874185', 'fb'), // not an Uzbek number
    row(4, '2026-12-16T04:32:00-05:00', '"Bobur, ""Pro"" zal"', '+998901112233'), // open lead → note
    row(5, '2026-12-16T04:33:00-05:00', 'Dilnoza', '902223344'), // only a closed lead → new lead on that contact
  ];
  await sl.runOnce();

  const created = posts().filter((c) => c.path === '/leads/complex').map((c) => c.body[0]);
  assert.strictEqual(created.length, 2);
  assert.strictEqual(created[0].name, 'Ad form, Ali Valiyev');
  assert.strictEqual(created[0].status_id, 1);
  assert.strictEqual(created[0].pipeline_id, 7);
  assert.deepStrictEqual(created[0]._embedded.tags, [{ name: 'Ad form' }]);
  assert.deepStrictEqual(created[0].custom_fields_values, [{ field_id: 55, values: [{ value: 'Ad form' }] }]);
  assert.strictEqual(created[0]._embedded.contacts[0].first_name, 'Ali Valiyev');
  assert.strictEqual(created[0]._embedded.contacts[0].custom_fields_values[0].values[0].value, '+998935556677');
  assert.deepStrictEqual(created[1]._embedded.contacts, [{ id: 20 }]);

  const notes = posts().filter((c) => /\/notes$/.test(c.path));
  const noteOn = (id) => notes.find((n) => n.path === `/leads/${id}/notes`)?.body[0].params.text;
  assert.match(noteOn(500), /^Заявка из рекламной формы\nИмя: Ali Valiyev\nТелефон: \+998935556677\nВремя заявки: 16\.12\.2026, 14:30 \(Ташкент\)\nПлатформа: Instagram\nРеклама: кампания CBO - Leads - 14\.12, объявление V1, форма Sportleader - sms- 1$/);
  assert.match(noteOn(71), /^Повторная заявка из рекламной формы\nИмя: Bobur, "Pro" zal/);
  assert.match(noteOn(501), /Телефон: \+998902223344/);

  const done = state().done;
  assert.strictEqual(done['l:1'], undefined, 'rows before the start time are never touched');
  assert.strictEqual(done['l:2'].leadId, 500);
  assert.strictEqual(done['l:3'].skipped, 'phone not +998');
  assert.deepStrictEqual([done['l:4'].leadId, done['l:4'].note], [71, true]);

  // second look: nothing is sent twice; a new row is
  const before = posts().length;
  await sl.runOnce();
  assert.strictEqual(posts().length, before);
  sheet.rows.push(row(6, '2026-12-16T05:00:00-05:00', 'Sardor', '+998977654321'));
  amo.down = true;
  await sl.runOnce();
  assert.strictEqual(state().tries['l:6'], 1, 'amoCRM down: kept for the next look');
  amo.down = false;
  await sl.runOnce();
  assert.strictEqual(state().done['l:6'].leadId, 502);
  assert.strictEqual(state().tries['l:6'], undefined);

  // a second sheet added later: its rows from the start time are sent, older ones are not
  const config = require('../src/config');
  config.sheetLeadsUrl = `${base}/sheet.csv, ${base}/sheet2.csv`;
  sheet2.rows = [
    row2(21, '2026-12-16T03:37:23-05:00', 'Iskandar', '+998936912222'), // 13:37 Tashkent: before the start time
    row2(22, '2026-12-16T10:43:52-05:00', 'SHERZOD', '+998933210343'),
  ];
  await sl.runOnce();
  assert.strictEqual(state().done['l:21'], undefined);
  assert.strictEqual(state().done['l:22'].leadId, 503);
  const last = posts().filter((c) => c.path === '/leads/complex').pop().body[0];
  assert.strictEqual(last.name, 'Ad form, SHERZOD');
  assert.match(notes2(), /Реклама: кампания CBO - Leads - 15-12 sms, объявление V4, форма Sportleader - sms\nklub ochmoqchimisiz\?: fitness klub ochmoqchiman\nqanday kattalikda\?: 500$/);

  // one sheet closed to link viewers: nothing breaks, nothing is marked, the other sheet still works
  sheet.html = true;
  sheet.rows.push(row(7, '2026-12-16T05:10:00-05:00', 'Kamola', '+998911234567'));
  sheet2.rows.push(row2(23, '2026-12-16T16:39:03-05:00', 'Asadbek', '+998947581117'));
  await sl.runOnce();
  assert.strictEqual(state().done['l:7'], undefined);
  assert.strictEqual(state().done['l:23'].leadId, 504);

  // one-time import of chosen rows from a sheet the watcher doesn't read
  config.sheetLeadsUrl = `${base}/sheet.csv`;
  sheet2.rows.push(row2(24, '2026-12-19T10:35:25-05:00', 'Ilhom', '+998919493250'), row2(25, '2026-12-19T12:07:00-05:00', 'Sharif', '+998909795055'));
  const before2 = posts().filter((c) => c.path === '/leads/complex').length;
  await sl.importOnce(`${base}/sheet2.csv`, ['l:24', 'l:23', 'l:99']);
  const made = posts().filter((c) => c.path === '/leads/complex').slice(before2).map((c) => c.body[0].name);
  assert.deepStrictEqual(made, ['Ad form, Ilhom'], 'only l:24: l:23 was handled, l:25 not chosen, l:99 not in the sheet');
  assert.strictEqual(state().done['l:24'].imported, true);
  await sl.importOnce(`${base}/sheet2.csv`, ['l:24']);
  assert.strictEqual(posts().filter((c) => c.path === '/leads/complex').length, before2 + 1, 'never twice');
});

test('helpers', () => {
  process.env.DATA_DIR ||= os.tmpdir();
  const sl = require('../src/sheet-leads');
  assert.strictEqual(sl.csvUrl('https://docs.google.com/spreadsheets/d/1cCJgszlqFAlWx6eoTWQFdjREZxXrhJIwwiatt4GtWMY/edit?gid=0#gid=0'),
    'https://docs.google.com/spreadsheets/d/1cCJgszlqFAlWx6eoTWQFdjREZxXrhJIwwiatt4GtWMY/export?format=csv&gid=0');
  assert.strictEqual(sl.csvUrl('1cCJgszlqFAlWx6eoTWQFdjREZxXrhJIwwiatt4GtWMY', '42'),
    'https://docs.google.com/spreadsheets/d/1cCJgszlqFAlWx6eoTWQFdjREZxXrhJIwwiatt4GtWMY/export?format=csv&gid=42');
  assert.deepStrictEqual(sl.parseCsv('a,b\n"x, y","line1\nline2"\n\n'), [['a', 'b'], ['x, y', 'line1\nline2']]);
  assert.strictEqual(sl.normalizePhone('p:+998 90 123-45-67'), '+998901234567');
  assert.strictEqual(sl.normalizePhone('975481811'), '+998975481811');
  assert.strictEqual(sl.normalizePhone('p:'), '');
  assert.deepStrictEqual(sl.sheetUrls('https://docs.google.com/spreadsheets/d/AAAAAAAAAAAAAAAAAAAAAA/edit?gid=0#gid=0,\n BBBBBBBBBBBBBBBBBBBBBB  AAAAAAAAAAAAAAAAAAAAAA', ''),
    ['https://docs.google.com/spreadsheets/d/AAAAAAAAAAAAAAAAAAAAAA/export?format=csv&gid=0',
      'https://docs.google.com/spreadsheets/d/BBBBBBBBBBBBBBBBBBBBBB/export?format=csv&gid=0']);
  // a form with its own questions (like the LOGIC form): answers go into the note, the phone question does not
  const [lead] = sl.toLeads([
    ['id', 'created_time', 'platform', 'qanday_klub?', 'ismingiz?', 'telefon_raqamingiz?', 'phone_number'],
    ['l:9', '2026-12-10T10:15:03-05:00', 'ig', 'fitness_klub_ochmoqchiman', 'Baxtiyor', '975481811', 'p:975481811'],
  ]);
  assert.strictEqual(lead.name, 'Baxtiyor');
  assert.strictEqual(lead.phone, '+998975481811');
  assert.deepStrictEqual(lead.answers, [['qanday_klub?', 'fitness_klub_ochmoqchiman']]);
  assert.match(sl.noteText(lead), /qanday klub\?: fitness klub ochmoqchiman/);
});
