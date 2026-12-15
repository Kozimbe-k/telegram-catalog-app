'use strict';
// Builds dist/pilot.html: the mini-app as one self-contained page with demo products,
// for showing the idea without a server or bot. Run: node scripts/build-pilot.js
process.env.MOYSKLAD_TOKEN = '';
process.env.BOT_TOKEN = '';
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const demo = require('../src/demo-catalog');
const catalog = require('../src/catalog');
const { t } = require('../src/i18n');

const cat = catalog.publicJson(catalog.build(demo.folders, demo.products), { withDesc: true });
cat.demo = true;
const texts = {};
for (const lang of ['ru', 'uz']) {
  const L = t[lang];
  texts[lang] = { listTitle: L.listTitle, pcs: L.pcs, article: L.article, comment: L.comment, forward: L.forward, total: L.total('{l}', '{u}') };
}

// Stands in for the server: answers api/catalog and api/order inside the page.
const shim = `
(function () {
  var CAT = ${JSON.stringify(cat)};
  var TX = ${JSON.stringify(texts)};
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var folders = {}; CAT.folders.forEach(function (f, i) { f._i = i; folders[f.id] = f; });
  var products = {}; CAT.products.forEach(function (p) { products[p.id] = p; });
  function path(id, lang) { var a = []; for (var f = folders[id]; f; f = folders[f.parentId]) a.unshift(f.name[lang]); return a.join(' → '); }
  function format(body) {
    var lang = body.lang === 'uz' ? 'uz' : 'ru', L = TX[lang], n = 1;
    try { n = Number(localStorage.getItem('pilotNo') || 0) + 1; localStorage.setItem('pilotNo', n); } catch (e) {}
    var items = body.items.filter(function (it) { return products[it.id]; }).map(function (it) { return { p: products[it.id], q: it.qty }; });
    items.sort(function (a, b) { return folders[a.p.folderId]._i - folders[b.p.folderId]._i; });
    var out = ['🏋️ <b>' + esc(L.listTitle) + ' №' + n + '</b>', new Date().toLocaleDateString('ru-RU')];
    var group = null, i = 0, units = 0;
    items.forEach(function (it) {
      if (it.p.folderId !== group) { group = it.p.folderId; out.push('', '<b>' + esc(path(group, lang)) + '</b>'); }
      i++; units += it.q;
      out.push(i + '. ' + esc(it.p.name[lang]) + ' — <b>' + it.q + ' ' + L.pcs + '</b>' + (it.p.article ? ' · ' + L.article + ' <code>' + esc(it.p.article) + '</code>' : ''));
    });
    out.push('', esc(L.total.replace('{l}', i).replace('{u}', units)));
    if (body.comment && body.comment.trim()) out.push('', '💬 <b>' + esc(L.comment) + ':</b> ' + esc(body.comment.trim().slice(0, 1000)));
    out.push('', esc(L.forward));
    return out.join('\\n');
  }
  var json = function (o) { return Promise.resolve(new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } })); };
  var realFetch = window.fetch;
  window.fetch = function (url, opts) {
    url = String(url);
    if (url.indexOf('api/catalog') === 0) return json(CAT);
    if (url.indexOf('api/order') === 0) return json({ ok: true, preview: format(JSON.parse(opts.body)) });
    return realFetch.apply(this, arguments);
  };
})();
`;

let html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const replaceOnce = (from, to) => {
  if (!html.includes(from)) throw new Error('not found: ' + from);
  html = html.replace(from, () => to);
};
replaceOnce('<script src="https://telegram.org/js/telegram-web-app.js?59"></script>\n', '');
replaceOnce(', viewport-fit=cover', '');
replaceOnce('<title>Каталог оборудования</title>',
  '<title>Каталог оборудования</title>\n  <meta name="claude:search" content="Pilot of a Telegram mini-app equipment catalog for gym equipment. Browse categories such as cardio, free weights and selectorised machines, add products with quantities, and see the list message the bot would send. Mobile shop-style catalog with Russian and Uzbek languages and sample products.">');
replaceOnce('<link rel="stylesheet" href="styles.css?v=2">', `<style>\n${css}</style>`);
replaceOnce('<script src="app.js?v=2"></script>', `<script>${shim}</script>\n  <script>\n${js}</script>`);

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/pilot.html'), html);
console.log('dist/pilot.html', (html.length / 1024).toFixed(1), 'KB');
