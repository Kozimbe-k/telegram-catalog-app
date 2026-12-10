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
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

const folder = (id, name, parent) => ({
  id, name, archived: false,
  ...(parent ? { productFolder: { meta: { href: `https://x/entity/productfolder/${parent}` } } } : {}),
});
let mockUrl;
const product = (id, name, folderId, extra = {}) => ({
  id, name, article: `A-${id}`, archived: false, description: 'Описание',
  productFolder: { meta: { href: `https://x/entity/productfolder/${folderId}` } },
  images: { meta: { size: extra.img ? 1 : 0 }, rows: extra.img ? [{ meta: { downloadHref: `${mockUrl}/ms/download/${id}` }, miniature: { downloadHref: `${mockUrl}/ms/download/${id}?miniature=true` } }] : [] },
  attributes: extra.attrs || [],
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
      if (u.pathname === '/ms/entity/product') {
        assert.strictEqual(u.searchParams.get('expand'), 'images');
        const all = [
          product('p1', 'Дорожка <T-1>', 't', { img: true, attrs: [{ name: 'Название UZ', value: 'Yo\'lakcha T-1' }, { name: 'В боте', value: true }] }),
          product('p2', 'Гантели', 'f', { attrs: [{ name: 'В боте', value: true }] }),
          product('p3', 'Скрытый', 'f', { attrs: [{ name: 'В боте', value: false }] }),
          product('p4', 'Ремень', 'svc', { attrs: [{ name: 'В боте', value: true }] }),
        ];
        const off = Number(u.searchParams.get('offset'));
        return json(res, { rows: all.slice(off, off + Number(u.searchParams.get('limit'))) });
      }
      if (u.pathname.startsWith('/ms/download/')) {
        res.writeHead(302, { Location: `${mockUrl}/signed/img.png` });
        return res.end();
      }
    }
    if (u.pathname === '/signed/img.png') {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(PNG);
    }
    const m = u.pathname.match(/^\/bot([^/]+)\/(\w+)$/);
    if (m) {
      assert.strictEqual(m[1], TOKEN);
      const params = body ? JSON.parse(body) : {};
      if (m[2] === 'getUpdates') return setTimeout(() => json(res, { ok: true, result: [] }), 200);
      if (m[2] === 'getMe') return json(res, { ok: true, result: { username: 'test_bot' } });
      if (m[2] === 'sendMessage') sent.push(params);
      return json(res, { ok: true, result: true });
    }
    res.writeHead(404); res.end();
  });
}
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
