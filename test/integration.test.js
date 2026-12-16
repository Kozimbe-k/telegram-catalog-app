'use strict';
// Starts mock MoySklad + Telegram servers, runs the real app against them.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');

const TOKEN = '123:TEST';
const sent = [];
const msCalls = { images: 0 };
let msDown = false;
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

const folder = (id, name, parent) => ({
  id, name, archived: false,
  ...(parent ? { productFolder: { meta: { href: `https://x/entity/productfolder/${parent}` } } } : {}),
});
let mockUrl;
const product = (id, name, folderId, extra = {}) => ({
  id, name, article: `A-${id}`, archived: false, description: 'Описание',
  productFolder: { meta: { href: `https://x/entity/productfolder/${folderId}` } },
  images: { meta: { size: extra.img ? 1 : 0 } }, // like MoySklad without expand
  attributes: extra.attrs || [],
  salePrices: [{ value: extra.price ?? 150000000, priceType: { name: 'Цена продажи' } }],
});

function mock(req, res) {
  const u = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (u.pathname.startsWith('/ms/')) {
      assert.strictEqual(req.headers.authorization, 'Bearer MS');
      if (u.pathname === '/ms/entity/productfolder') {
        return json(res, { rows: [
          folder('root', 'Каталог'), folder('svc', 'Запчасти'),
          folder('c', '01. Кардио | Kardio', 'root'), folder('t', 'Беговые дорожки | Yugurish yo\'lakchalari', 'c'),
          folder('f', '02. Свободные веса | Erkin og\'irliklar', 'root'), folder('e', 'Пустая', 'root'),
        ] });
      }
      const imgs = u.pathname.match(/^\/ms\/entity\/product\/(\w+)\/images$/);
      if (imgs) {
        msCalls.images++;
        return json(res, { meta: { size: 1 }, rows: [{ meta: { downloadHref: `${mockUrl}/ms/download/${imgs[1]}` }, miniature: { downloadHref: `${mockUrl}/signed/img.png?miniature=true` } }] });
      }
      if (u.pathname === '/ms/entity/product') {
        assert.strictEqual(u.searchParams.get('expand'), null);
        if (msDown) { res.writeHead(503); return res.end('down'); }
        const all = [
          product('p1', 'Дорожка <T-1>', 't', { img: true, attrs: [{ name: 'Название UZ', value: 'Yo\'lakcha T-1' }, { name: 'В боте', value: true }] }),
          product('p2', 'Гантели', 'f', { attrs: [{ name: 'В боте', value: true }] }),
          product('p3', 'Скрытый', 'f', { attrs: [{ name: 'В боте', value: false }] }),
          product('p4', 'Ремень', 'svc', { attrs: [{ name: 'В боте', value: true }] }),
        ];
        const off = Number(u.searchParams.get('offset'));
        return json(res, { meta: { size: all.length }, rows: all.slice(off, off + Number(u.searchParams.get('limit'))) });
      }
      if (u.pathname === '/ms/entity/organization') return json(res, { rows: [{ id: 'org1', name: 'Matrix' }] });
      if (u.pathname === '/ms/entity/saleschannel') return json(res, { rows: [{ id: 'ch1', name: 'Telegram catalog' }] });
      if (u.pathname === '/ms/entity/counterparty/metadata/attributes') return json(res, { rows: [{ id: 'att1', name: 'Telegram ID' }] });
      if (u.pathname === '/ms/entity/counterparty' && req.method === 'GET') {
        ms.lookups.push(u.searchParams.get('filter'));
        return json(res, { rows: [] });
      }
      if (u.pathname === '/ms/entity/counterparty' && req.method === 'POST') {
        const cp = { id: `cp${ms.counterparties.length + 1}`, ...JSON.parse(body) };
        ms.counterparties.push(cp);
        return json(res, cp);
      }
      if (u.pathname === '/ms/entity/customerorder' && req.method === 'POST') {
        if (ms.down) { res.writeHead(503); return res.end('down'); }
        const doc = JSON.parse(body);
        const name = String(ms.orders.length + 41).padStart(5, '0');
        const sum = doc.positions.reduce((a, p) => a + p.price * p.quantity, 0);
        ms.orders.push({ ...doc, name });
        return json(res, { id: `o${ms.orders.length}`, name, sum, meta: { uuidHref: `https://online.moysklad.ru/app/#customerorder/edit?id=o${ms.orders.length}` } });
      }
      const cpPut = u.pathname.match(/^\/ms\/entity\/counterparty\/([\w-]+)$/);
      if (cpPut && req.method === 'GET') return json(res, ms.counterparties.find((c) => c.id === cpPut[1]) || {});
      if (cpPut && req.method === 'PUT') {
        ms.updates.push({ id: cpPut[1], ...JSON.parse(body) });
        return json(res, { id: cpPut[1] });
      }
      if (u.pathname.startsWith('/ms/download/')) {
        res.writeHead(302, { Location: `${mockUrl}/signed/img.png` });
        return res.end();
      }
    }
    if (u.pathname === '/signed/img.png') {
      // like signed storage: a second Authorization header is an error 400
      if (req.headers.authorization) { res.writeHead(400); return res.end('Only one auth mechanism allowed'); }
      if (u.searchParams.get('miniature')) msCalls.miniature = (msCalls.miniature || 0) + 1;
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(PNG);
    }
    if (u.pathname.startsWith('/amo/api/v4/')) {
      assert.strictEqual(req.headers.authorization, 'Bearer AMO');
      const call = { method: req.method, path: u.pathname.slice('/amo/api/v4'.length), body: body ? JSON.parse(body) : null };
      if (amo.down && call.path === '/leads/complex') { res.writeHead(502); return res.end('down'); }
      amo.calls.push(call);
      if (call.path === '/leads/complex') {
        const id = amo.nextLead++;
        const c = call.body[0]._embedded.contacts[0];
        return json(res, [{ id, contact_id: c.id || 900 + id }]);
      }
      return json(res, { ok: true });
    }
    const m = u.pathname.match(/^\/bot([^/]+)\/(\w+)$/);
    if (m) {
      assert.strictEqual(m[1], TOKEN);
      const params = body ? JSON.parse(body) : {};
      if (m[2] === 'getUpdates') {
        if (updates.length) return json(res, { ok: true, result: updates.splice(0) });
        return setTimeout(() => json(res, { ok: true, result: [] }), 200);
      }
      if (m[2] === 'getMe') return json(res, { ok: true, result: { username: 'test_bot' } });
      if (m[2] === 'sendMessage') sent.push(params);
      return json(res, { ok: true, result: true });
    }
    res.writeHead(404); res.end();
  });
}
const ms = { orders: [], counterparties: [], lookups: [], updates: [], down: false };
const amo = { calls: [], down: false, nextLead: 100 };
const updates = [];
const json = (res, o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };

function sign(fields) {
  const p = new URLSearchParams(fields);
  const dcs = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  p.set('hash', crypto.createHmac('sha256', secret).update(dcs).digest('hex'));
  return p.toString();
}

test('full flow against mocks', async (t) => {
  const mockServer = http.createServer(mock).listen(0);
  await new Promise((r) => mockServer.once('listening', r));
  mockUrl = `http://127.0.0.1:${mockServer.address().port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-'));
  const port = 3900 + Math.floor(Math.random() * 90);
  const app = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      PATH: process.env.PATH, PORT: String(port), DATA_DIR: dataDir,
      BOT_TOKEN: TOKEN, WEBAPP_URL: 'https://example.test', MANAGER_USERNAME: 'sales_mgr',
      TELEGRAM_API_URL: mockUrl, MOYSKLAD_TOKEN: 'MS', MOYSKLAD_API_URL: `${mockUrl}/ms`,
      CATALOG_ROOT_FOLDER: 'Каталог', MOYSKLAD_SHOW_ATTR: 'В боте',
      IMAGE_CACHE_DIR: path.join(dataDir, 'img'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  app.stdout.on('data', (d) => (log += d));
  app.stderr.on('data', (d) => (log += d));
  t.after(() => { app.kill(); mockServer.close(); mockServer.closeAllConnections(); });

  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }

  // catalog: root folder hidden, empty folder pruned, hidden + out-of-root products excluded
  const cat = await (await fetch(`${base}/api/catalog`)).json();
  assert.deepStrictEqual(cat.folders.map((f) => f.name.ru), ['Кардио', 'Беговые дорожки', 'Свободные веса']);
  assert.deepStrictEqual(cat.folders.map((f) => f.parentId), [null, 'c', null]);
  assert.deepStrictEqual(cat.products.map((p) => p.id).sort(), ['p1', 'p2']);
  const p1 = cat.products.find((p) => p.id === 'p1');
  assert.strictEqual(p1.name.uz, 'Yo\'lakcha T-1');
  assert.strictEqual(p1.img, true);
  assert.strictEqual(cat.folders[0].cover, 'p1');

  // image proxy (+ disk cache on second call)
  for (let i = 0; i < 2; i++) {
    const r = await fetch(`${base}/api/img/p1?s=sm`);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(Buffer.from(await r.arrayBuffer()), PNG);
  }
  assert.strictEqual((await fetch(`${base}/api/img/p2`)).status, 404);
  assert.strictEqual(msCalls.images, 1, 'photo links are looked up once, then cached');
  assert.ok(msCalls.miniature >= 1, 'the small photo itself is served, not the full one');

  // catalog download: no descriptions, gzip, ETag → 304
  assert.strictEqual(p1.desc, undefined);
  assert.strictEqual(p1.d, 1);
  const raw = await fetch(`${base}/api/catalog`, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.strictEqual(raw.headers.get('content-encoding'), 'gzip');
  const etag = raw.headers.get('etag');
  assert.ok(etag);
  assert.strictEqual((await fetch(`${base}/api/catalog`, { headers: { 'If-None-Match': etag } })).status, 304);
  const d = await (await fetch(`${base}/api/product/p1`)).json();
  assert.deepStrictEqual(d.desc, { ru: 'Описание', uz: 'Описание' });
  assert.strictEqual((await fetch(`${base}/api/product/nope`)).status, 404);

  // order: forged initData rejected
  const items = [{ id: 'p1', qty: 2 }, { id: 'p2', qty: 3 }, { id: 'unknown', qty: 1 }];
  let r = await fetch(`${base}/api/order`, { method: 'POST', body: JSON.stringify({ initData: 'user=x&hash=00', items }) });
  assert.strictEqual(r.status, 401);
  r = await fetch(`${base}/api/order`, { method: 'POST', body: JSON.stringify({ initData: 'x', items: [{ id: 'p1', qty: 0 }] }) });
  assert.strictEqual(r.status, 400);

  // order: valid
  const initData = sign({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 777, first_name: 'Ali', username: 'ali' }) });
  for (const [n, lang] of [[1, 'ru'], [2, 'uz']]) {
    r = await fetch(`${base}/api/order`, { method: 'POST', body: JSON.stringify({ initData, items, lang, comment: 'Зал 300 м²' }) });
    const out = await r.json();
    assert.deepStrictEqual(out, { ok: true, number: n }, log);
  }
  const msgs = sent.filter((m) => m.parse_mode === 'HTML');
  assert.strictEqual(msgs.length, 2);
  const ru = msgs[0];
  assert.strictEqual(ru.chat_id, 777);
  assert.match(ru.text, /Список оборудования №1/);
  assert.match(ru.text, /Кардио → Беговые дорожки/);
  assert.match(ru.text, /Дорожка &lt;T-1&gt; — <b>2 шт\.<\/b> · арт\. <code>A-p1<\/code>/);
  assert.match(ru.text, /Гантели — <b>3 шт\.<\/b>/);
  assert.ok(ru.text.indexOf('Кардио') < ru.text.indexOf('Свободные'));
  assert.match(ru.text, /Позиций: 2, всего единиц: 5/);
  assert.match(ru.text, /Зал 300 м²/);
  assert.match(ru.text, /@sales_mgr/);
  assert.strictEqual(ru.reply_markup.inline_keyboard[0][0].url, 'https://t.me/sales_mgr');
  assert.match(msgs[1].text, /Uskunalar ro'yxati №2/);
  assert.match(msgs[1].text, /Yo'lakcha T-1 — <b>2 dona<\/b>/);
  console.log('\n----- RU message -----\n' + ru.text + '\n----- UZ message -----\n' + msgs[1].text);
});

test('full or read-only disk: photos and lists still work', async (t) => {
  const mockServer = http.createServer(mock).listen(0);
  await new Promise((r) => mockServer.once('listening', r));
  mockUrl = `http://127.0.0.1:${mockServer.address().port}`;
  // a regular file where folders are expected: every mkdir/write fails
  const blocker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cat-')), 'not-a-dir');
  fs.writeFileSync(blocker, 'x');
  const port = 3990 + Math.floor(Math.random() * 9);
  const app = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      PATH: process.env.PATH, PORT: String(port), DATA_DIR: blocker, IMAGE_CACHE_DIR: path.join(blocker, 'img'),
      BOT_TOKEN: TOKEN, WEBAPP_URL: 'https://example.test', TELEGRAM_API_URL: mockUrl,
      MOYSKLAD_TOKEN: 'MS', MOYSKLAD_API_URL: `${mockUrl}/ms`,
    },
    stdio: 'ignore',
  });
  t.after(() => { app.kill(); mockServer.close(); mockServer.closeAllConnections(); });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  const img = await fetch(`${base}/api/img/p1?s=lg`);
  assert.strictEqual(img.status, 200);
  const initData = sign({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 9, first_name: 'X' }) });
  const r = await fetch(`${base}/api/order`, { method: 'POST', body: JSON.stringify({ initData, items: [{ id: 'p2', qty: 1 }] }) });
  const out = await r.json();
  assert.strictEqual(out.ok, true);
});

test('MoySklad orders: one order per list, marked as Telegram catalog, retried when MoySklad is down', async (t) => {
  sent.length = 0;
  const mockServer = http.createServer(mock).listen(0);
  await new Promise((r) => mockServer.once('listening', r));
  mockUrl = `http://127.0.0.1:${mockServer.address().port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-'));
  const port = 4000 + Math.floor(Math.random() * 90);
  const app = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      PATH: process.env.PATH, PORT: String(port), DATA_DIR: dataDir, IMAGE_CACHE_DIR: path.join(dataDir, 'img'),
      BOT_TOKEN: TOKEN, WEBAPP_URL: 'https://example.test', MANAGER_USERNAME: 'sales_mgr',
      TELEGRAM_API_URL: mockUrl, MOYSKLAD_TOKEN: 'MS', MOYSKLAD_API_URL: `${mockUrl}/ms`,
      CATALOG_ROOT_FOLDER: 'Каталог', MOYSKLAD_SHOW_ATTR: 'В боте',
      MOYSKLAD_ORDERS: 'on', MOYSKLAD_TELEGRAM_ID_ATTR: 'Telegram ID', MOYSKLAD_RETRY_SECONDS: '5',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  app.stdout.on('data', (d) => (log += d));
  app.stderr.on('data', (d) => (log += d));
  t.after(() => { app.kill(); mockServer.close(); mockServer.closeAllConnections(); });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }

  // prices are never sent to the mini-app
  const cat = await (await fetch(`${base}/api/catalog`)).json();
  assert.ok(!JSON.stringify(cat).includes('150000000'));

  const initData = sign({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 777, first_name: 'Ali', last_name: 'V', username: 'ali' }) });
  const post = (items, comment) => fetch(`${base}/api/order`, { method: 'POST', body: JSON.stringify({ initData, items, lang: 'ru', comment }) }).then((r) => r.json());

  // 1. first list: new counterparty + order; the order number is the list number
  let out = await post([{ id: 'p1', qty: 2 }, { id: 'p2', qty: 3 }], 'Зал 300 м²');
  assert.deepStrictEqual(out, { ok: true, number: '00041', auto: true }, log);
  assert.strictEqual(ms.counterparties.length, 1);
  const cp = ms.counterparties[0];
  assert.strictEqual(cp.name, 'Ali V (@ali)');
  assert.deepStrictEqual(cp.tags, ['telegram-catalog']);
  assert.strictEqual(cp.attributes[0].value, '777');
  assert.match(cp.attributes[0].meta.href, /counterparty\/metadata\/attributes\/att1$/);
  assert.match(ms.lookups[0], /attributes\/att1=777$/);
  const o = ms.orders[0];
  assert.match(o.organization.meta.href, /organization\/org1$/);
  assert.match(o.agent.meta.href, /counterparty\/cp1$/);
  assert.match(o.salesChannel.meta.href, /saleschannel\/ch1$/);
  assert.match(o.description, /^Из Telegram-каталога, Ali V \(@ali\), Telegram ID 777\nКомментарий клиента: Зал 300 м²$/);
  assert.deepStrictEqual(o.positions.map((p) => [p.assortment.meta.href.split('/').pop(), p.quantity, p.price, p.reserve]),
    [['p1', 2, 150000000, 0], ['p2', 3, 150000000, 0]]);
  const msg = sent.find((m) => m.parse_mode === 'HTML');
  assert.match(msg.text, /Список оборудования №00041/);
  assert.doesNotMatch(msg.text, /Перешлите/);
  assert.strictEqual(msg.reply_markup, undefined);

  // 2. same client again: counterparty reused, no new one
  out = await post([{ id: 'p2', qty: 1 }]);
  assert.strictEqual(out.number, '00042');
  assert.strictEqual(ms.counterparties.length, 1);
  assert.match(ms.orders[1].agent.meta.href, /cp1$/);

  // 3. MoySklad down: client still gets the list with a temporary number, the order is created later
  ms.down = true;
  out = await post([{ id: 'p1', qty: 1 }]);
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.auto, true);
  assert.strictEqual(typeof out.number, 'number');
  assert.strictEqual(ms.orders.length, 2);
  ms.down = false;
  const pendingFile = path.join(dataDir, 'pending-orders.json');
  const pendingNow = () => JSON.parse(fs.readFileSync(pendingFile, 'utf8'));
  assert.strictEqual(pendingNow().length, 1);
  for (let i = 0; i < 100 && pendingNow().length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepStrictEqual(pendingNow(), [], log);
  assert.strictEqual(ms.orders.length, 3, log);
  assert.match(ms.orders[2].description, new RegExp(`список №${out.number},`));
});

test('phone at /start, amoCRM lead for Charos, No phone stage until the client shares', async (t) => {
  sent.length = 0;
  const mockServer = http.createServer(mock).listen(0);
  await new Promise((r) => mockServer.once('listening', r));
  mockUrl = `http://127.0.0.1:${mockServer.address().port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-'));
  const port = 4100 + Math.floor(Math.random() * 90);
  const app = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      PATH: process.env.PATH, PORT: String(port), DATA_DIR: dataDir, IMAGE_CACHE_DIR: path.join(dataDir, 'img'),
      BOT_TOKEN: TOKEN, WEBAPP_URL: 'https://example.test',
      TELEGRAM_API_URL: mockUrl, MOYSKLAD_TOKEN: 'MS', MOYSKLAD_API_URL: `${mockUrl}/ms`,
      CATALOG_ROOT_FOLDER: 'Каталог', MOYSKLAD_SHOW_ATTR: 'В боте',
      MOYSKLAD_ORDERS: 'on', MOYSKLAD_RETRY_SECONDS: '5',
      AMO_DOMAIN: `${mockUrl}/amo`, AMO_TOKEN: 'AMO', AMO_PIPELINE_ID: '7', AMO_STATUS_NEW: '1', AMO_STATUS_NO_PHONE: '2',
      AMO_SOURCE_FIELD_ID: '55', AMO_TG_USERNAME_FIELD_ID: '66',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  app.stdout.on('data', (d) => (log += d));
  app.stderr.on('data', (d) => (log += d));
  t.after(() => { app.kill(); mockServer.close(); mockServer.closeAllConnections(); });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  const wait = async (fn, what) => {
    for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(fn(), `${what}\n${log}`);
  };
  let uid = 1;
  const from = { id: 555, first_name: 'Dilnoza', username: 'dilnoza', language_code: 'uz' };
  const say = (extra) => updates.push({ update_id: uid++, message: { message_id: uid, chat: { id: 555, type: 'private' }, from, ...extra } });
  const asks = () => sent.filter((m) => m.reply_markup?.keyboard?.[0]?.[0]?.request_contact);

  const welcomes = () => sent.filter((m) => /Assalomu/.test(m.text || ''));

  // 1. /start: only the Share phone button, no greeting yet
  say({ text: '/start' });
  await wait(() => asks().length === 1, 'phone ask after /start');
  assert.match(asks()[0].text, /Telefon raqamingizni/);
  assert.strictEqual(asks()[0].reply_markup.one_time_keyboard, true);
  await new Promise((r) => setTimeout(r, 300));
  assert.strictEqual(welcomes().length, 0, 'no greeting before the phone');

  // 2. a list without a phone: MoySklad order, lead in No phone, one more ask
  const initData = sign({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify(from) });
  const post = (items) => fetch(`${base}/api/order`, { method: 'POST', body: JSON.stringify({ initData, items, lang: 'uz', comment: 'Maktab zali' }) }).then((r) => r.json());

  // the catalog stays closed: outside Telegram, and in Telegram until the phone is shared
  const catalogAs = (data) => fetch(`${base}/api/catalog`, { headers: data ? { 'X-Telegram-Init-Data': data } : {} });
  let r = await catalogAs(null);
  assert.strictEqual(r.status, 401);
  r = await catalogAs('user=%7B%22id%22%3A555%7D&auth_date=1&hash=00');
  assert.strictEqual(r.status, 401, 'forged initData');
  r = await catalogAs(initData);
  assert.strictEqual(r.status, 403);
  assert.strictEqual((await r.json()).needPhone, true);
  assert.strictEqual((await fetch(`${base}/api/product/p1`, { headers: { 'X-Telegram-Init-Data': initData } })).status, 403);
  let out = await post([{ id: 'p1', qty: 2 }]);
  assert.strictEqual(out.hasPhone, false, log);
  let lead = amo.calls.find((c) => c.path === '/leads/complex').body[0];
  assert.strictEqual(lead.status_id, 2);
  assert.strictEqual(lead.pipeline_id, 7);
  assert.strictEqual(lead.price, 3000000); // 2 × 150000000 tiyin = 3 000 000 so'm
  assert.strictEqual(lead.name, `Telegram catalog, заказ №${out.number}`);
  assert.deepStrictEqual(lead._embedded.tags, [{ name: 'Telegram catalog' }]);
  assert.deepStrictEqual(lead.custom_fields_values, [{ field_id: 55, values: [{ value: 'Telegram catalog' }] }]);
  assert.deepStrictEqual(lead._embedded.contacts[0], { first_name: 'Dilnoza', custom_fields_values: [{ field_id: 66, values: [{ value: '@dilnoza' }] }] });
  const note = amo.calls.find((c) => c.path === '/leads/100/notes').body[0].params.text;
  assert.match(note, /Дорожка <T-1> — 2 шт\. \(арт\. A-p1\)/);
  assert.match(note, /Комментарий клиента: Maktab zali/);
  assert.match(note, /Заказ в МойСклад: https:\/\/online\.moysklad\.ru/);
  assert.strictEqual(asks().length, 2);

  // 3. someone else's contact is ignored
  say({ contact: { phone_number: '998901112233', user_id: 999, first_name: 'Other' } });
  await wait(() => asks().length === 3, 'ask again after a foreign contact');
  assert.ok(!amo.calls.some((c) => c.path === '/contacts'));

  // 4. own contact: thanks, phone on the counterparty and contact, lead moved to New leads
  say({ contact: { phone_number: '998901234567', user_id: 555, first_name: 'Dilnoza' } });
  await wait(() => amo.calls.some((c) => c.method === 'PATCH' && c.path === '/leads'), 'lead moved');
  assert.ok(sent.some((m) => m.reply_markup?.remove_keyboard && /Rahmat/.test(m.text)));
  // then the greeting with the catalog button
  await wait(() => welcomes().length === 1, 'greeting after the phone');
  assert.ok(welcomes()[0].reply_markup.inline_keyboard[0][0].web_app);
  assert.ok(sent.indexOf(welcomes()[0]) > sent.findIndex((m) => /Rahmat/.test(m.text || '')));
  // after the phone the catalog opens
  r = await catalogAs(initData);
  assert.strictEqual(r.status, 200);
  assert.ok((await r.json()).products.length > 0);
  assert.strictEqual((await fetch(`${base}/api/product/p1`, { headers: { 'X-Telegram-Init-Data': initData } })).status, 200);
  assert.deepStrictEqual(ms.updates.at(-1), { id: ms.orders.at(-1).agent.meta.href.split('/').pop(), phone: '+998901234567' });
  assert.deepStrictEqual(amo.calls.find((c) => c.path === '/contacts').body,
    [{ id: 1000, custom_fields_values: [{ field_code: 'PHONE', values: [{ value: '+998901234567', enum_code: 'WORK' }] }] }]);
  assert.deepStrictEqual(amo.calls.find((c) => c.method === 'PATCH' && c.path === '/leads').body, [{ id: 100, status_id: 1, pipeline_id: 7 }]);

  // 5. next list goes straight to New leads, on the same contact, with no phone ask
  out = await post([{ id: 'p2', qty: 1 }]);
  assert.strictEqual(out.hasPhone, true);
  lead = amo.calls.filter((c) => c.path === '/leads/complex').at(-1).body[0];
  assert.strictEqual(lead.status_id, 1);
  assert.deepStrictEqual(lead._embedded.contacts, [{ id: 1000 }]);
  const asksBefore = asks().length;

  // 6. /start again: no phone ask
  say({ text: '/start' });
  await wait(() => welcomes().length === 2, 'second welcome');
  await new Promise((r) => setTimeout(r, 300));
  assert.strictEqual(asks().length, asksBefore);

  // 7. amoCRM down: the list still goes out, the lead is created on retry
  amo.down = true;
  const leadsBefore = amo.calls.filter((c) => c.path === '/leads/complex').length;
  out = await post([{ id: 'p1', qty: 1 }]);
  assert.strictEqual(out.ok, true);
  amo.down = false;
  await wait(() => amo.calls.filter((c) => c.path === '/leads/complex').length === leadsBefore + 1, 'lead retried');
});

test('restart serves the saved catalog copy even if MoySklad is down', async (t) => {
  const mockServer = http.createServer(mock).listen(0);
  await new Promise((r) => mockServer.once('listening', r));
  mockUrl = `http://127.0.0.1:${mockServer.address().port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-'));
  const start = (port) => {
    const app = spawn(process.execPath, ['src/server.js'], {
      cwd: path.join(__dirname, '..'),
      env: { PATH: process.env.PATH, PORT: String(port), DATA_DIR: dataDir, IMAGE_CACHE_DIR: path.join(dataDir, 'img'),
        MOYSKLAD_TOKEN: 'MS', MOYSKLAD_API_URL: `${mockUrl}/ms` },
      stdio: 'ignore',
    });
    t.after(() => app.kill());
    return app;
  };
  const waitCatalog = async (base) => {
    for (let i = 0; i < 50; i++) {
      try { const r = await fetch(`${base}/api/catalog`); if (r.ok) return r.json(); } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('no catalog');
  };
  t.after(() => { mockServer.close(); mockServer.closeAllConnections(); });

  msDown = false;
  const a = start(3980);
  const first = await waitCatalog('http://127.0.0.1:3980');
  for (let i = 0; i < 30 && !fs.existsSync(path.join(dataDir, 'catalog-snapshot.json')); i++) await new Promise((r) => setTimeout(r, 100));
  a.kill();

  msDown = true; // MoySklad unavailable after the restart
  start(3981);
  const second = await waitCatalog('http://127.0.0.1:3981');
  msDown = false;
  assert.deepStrictEqual(second.products.map((p) => p.id), first.products.map((p) => p.id));
  assert.ok(second.products.length > 0);
});
