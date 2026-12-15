'use strict';
// Loads the catalog (MoySklad or demo), normalises it and keeps it cached in memory.
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const moysklad = require('./moysklad');

const OTHER_ID = '_other';

/** "01. Кардио | Kardio" → { order: 1, ru: "Кардио", uz: "Kardio" } */
function parseName(raw, uzOverride = '') {
  let s = String(raw || '').trim();
  let order = null;
  const m = s.match(/^(\d{1,4})[.)]\s+/);
  if (m) {
    order = Number(m[1]);
    s = s.slice(m[0].length);
  }
  const [ru, uz] = s.split(/\s+\|\s+/);
  return { order, ru: ru.trim(), uz: (uzOverride || uz || ru).trim() };
}

function build(rawFolders, rawProducts) {
  // 1. folders
  const folders = new Map();
  for (const f of rawFolders) {
    const n = parseName(f.name);
    folders.set(f.id, { id: f.id, parentId: f.parentId, order: n.order, name: { ru: n.ru, uz: n.uz }, raw: f.name });
  }

  // 2. optional root folder: only its descendants are shown
  let allowed = null;
  if (config.catalogRootFolder) {
    const want = config.catalogRootFolder.toLowerCase();
    const root = [...folders.values()].find(
      (f) => f.raw.toLowerCase() === want || f.name.ru.toLowerCase() === want
    );
    if (!root) {
      console.warn(`[catalog] CATALOG_ROOT_FOLDER "${config.catalogRootFolder}" not found, showing all folders`);
    } else {
      allowed = new Set();
      const isDescendant = (f) => {
        for (let p = f.parentId, guard = 0; p && guard < 50; p = folders.get(p)?.parentId, guard++) {
          if (p === root.id) return true;
        }
        return false;
      };
      for (const f of folders.values()) if (isDescendant(f)) allowed.add(f.id);
      for (const f of folders.values()) {
        if (!allowed.has(f.id)) folders.delete(f.id);
        else if (f.parentId === root.id) f.parentId = null;
      }
    }
  }

  // 2b. optional folder list: only these folders and their sub-folders,
  //     shown as top categories in the order of the list
  if (config.catalogFolders.length) {
    const norm = (s) => String(s).trim().toLowerCase().replace(/\s*\/\s*/g, '/');
    const pathOf = new Map();
    for (const f of folders.values()) {
      const parts = [];
      for (let x = f, g = 0; x && g < 50; x = folders.get(x.parentId), g++) parts.unshift(x.name.ru);
      pathOf.set(f.id, norm(parts.join('/')));
    }
    const picked = new Map(); // folder id → position in the list
    config.catalogFolders.forEach((want, i) => {
      const w = norm(want);
      const hits = [...folders.values()].filter((f) =>
        w.includes('/') ? pathOf.get(f.id) === w || pathOf.get(f.id).endsWith('/' + w) : norm(f.raw) === w || norm(f.name.ru) === w
      );
      if (!hits.length) console.warn(`[catalog] CATALOG_FOLDERS: folder "${want}" not found`);
      if (hits.length > 1) {
        console.warn(`[catalog] CATALOG_FOLDERS: "${want}" matches ${hits.length} folders; write its path (e.g. "Parent/${want}") to pick one`);
      }
      for (const h of hits) if (!picked.has(h.id)) picked.set(h.id, i);
    });
    if (!picked.size) {
      console.warn('[catalog] CATALOG_FOLDERS: none of the folders were found, showing all folders');
    } else {
      const underPicked = (f) => {
        for (let p = f.parentId, g = 0; p && g < 50; p = folders.get(p)?.parentId, g++) if (picked.has(p)) return true;
        return false;
      };
      const keep = new Set([...folders.values()].filter((f) => picked.has(f.id) || underPicked(f)).map((f) => f.id));
      const tops = new Set([...picked.keys()].filter((id) => !underPicked(folders.get(id))));
      for (const id of [...folders.keys()]) if (!keep.has(id)) folders.delete(id);
      for (const id of tops) {
        const f = folders.get(id);
        f.parentId = null;
        f.order = picked.get(id); // order of the list
      }
      allowed = keep;
    }
  }

  // 3. products
  const products = new Map();
  for (const p of rawProducts) {
    let folderId = p.folderId && folders.has(p.folderId) ? p.folderId : null;
    if (!folderId) {
      if (allowed) continue; // outside the catalog root
      folderId = OTHER_ID;
      if (!folders.has(OTHER_ID)) {
        folders.set(OTHER_ID, { id: OTHER_ID, parentId: null, order: 9999, name: { ru: 'Другое', uz: 'Boshqa' } });
      }
    }
    const n = parseName(p.name, p.nameUz);
    products.set(p.id, {
      id: p.id,
      folderId,
      name: { ru: n.ru, uz: n.uz },
      desc: { ru: p.description.trim(), uz: (p.descriptionUz || p.description).trim() },
      article: p.article,
      price: p.price || 0, // internal: never sent to the mini-app
      images: p.images,
      imagesExpanded: p.imagesExpanded,
    });
  }

  // 4. counts, covers, prune empty folders
  const children = new Map();
  for (const f of folders.values()) {
    const key = f.parentId && folders.has(f.parentId) ? f.parentId : null;
    f.parentId = key;
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(f);
  }
  const direct = new Map();
  for (const p of products.values()) {
    if (!direct.has(p.folderId)) direct.set(p.folderId, []);
    direct.get(p.folderId).push(p);
  }
  const hasPhoto = (p) => Boolean(p && (p.images || p.imagesExpanded === false));
  const forcedCover = chosenCovers(folders, products, hasPhoto);
  const visit = (f, depth = 0) => {
    const own = direct.get(f.id) || [];
    let count = own.length;
    let cover = forcedCover.get(f.id) || own.find(hasPhoto)?.id || null;
    for (const c of children.get(f.id) || []) {
      if (depth > 50) break;
      visit(c, depth + 1);
      count += c.count;
      cover = cover || c.cover;
    }
    f.count = count;
    f.cover = cover;
  };
  for (const f of children.get(null) || []) visit(f);
  for (const f of [...folders.values()]) if (!f.count) folders.delete(f.id);

  const byOrderThenName = (a, b) =>
    (a.order ?? 1e6) - (b.order ?? 1e6) || a.name.ru.localeCompare(b.name.ru, 'ru');

  // folders in tree order: each category followed by its sub-categories
  const treeOrder = [];
  const walk = (parentId, depth = 0) => {
    if (depth > 50) return;
    for (const f of (children.get(parentId) || []).filter((x) => folders.has(x.id)).sort(byOrderThenName)) {
      treeOrder.push(f);
      walk(f.id, depth + 1);
    }
  };
  walk(null);

  return {
    updatedAt: new Date().toISOString(),
    folders: treeOrder,
    products: [...products.values()].sort((a, b) => a.name.ru.localeCompare(b.name.ru, 'ru', { numeric: true })),
    productById: products,
    folderById: folders,
  };
}

let current = null;
let loading = null;

/**
 * CATALOG_COVERS: "Selectorized=XMH-002A" makes that category tile show the
 * photo of product XMH-002A (by article or code, or by its exact name).
 * A folder may be written as its name or its path ("INSIGHT/Selectorized").
 */
function chosenCovers(folders, products, hasPhoto) {
  const out = new Map();
  if (!config.catalogCovers.length) return out;
  const norm = (s) => String(s).trim().toLowerCase().replace(/\s*\/\s*/g, '/');
  const pathOf = (f) => {
    const parts = [];
    for (let x = f, g = 0; x && g < 50; x = folders.get(x.parentId), g++) parts.unshift(x.name.ru);
    return norm(parts.join('/'));
  };
  for (const { folder, product } of config.catalogCovers) {
    const w = norm(folder);
    const hits = [...folders.values()].filter((f) =>
      w.includes('/') ? pathOf(f) === w || pathOf(f).endsWith('/' + w) : norm(f.raw ?? f.name.ru) === w || norm(f.name.ru) === w || norm(f.name.uz || '') === w
    );
    const want = norm(product);
    const all = [...products.values()];
    const prod = all.find((p) => norm(p.article || '') === want) || all.find((p) => norm(p.name.ru) === want || norm(p.name.uz) === want);
    if (!hits.length) { console.warn(`[catalog] CATALOG_COVERS: folder "${folder}" not found`); continue; }
    if (!prod) { console.warn(`[catalog] CATALOG_COVERS: product "${product}" not found in the catalog`); continue; }
    if (!hasPhoto(prod)) { console.warn(`[catalog] CATALOG_COVERS: product "${product}" has no photo in MoySklad`); continue; }
    if (hits.length > 1) console.warn(`[catalog] CATALOG_COVERS: "${folder}" matches ${hits.length} folders, all get this photo; write its path to pick one`);
    for (const f of hits) out.set(f.id, prod.id);
    console.log(`[catalog] cover of "${folder}" = ${product}`);
  }
  return out;
}

async function load() {
  if (loading) return loading;
  loading = (async () => {
    try {
      if (!config.moyskladToken) {
        const demo = require('./demo-catalog');
        current = build(demo.folders, demo.products);
        current.demo = true;
      } else {
        const t = Date.now();
        const [f, p] = await Promise.all([moysklad.fetchFolders(), moysklad.fetchProducts()]);
        current = build(f, p);
        console.log(`[catalog] loaded ${current.products.length} products, ${current.folders.length} folders in ${Date.now() - t} ms`);
        logFolderTree(f, p);
        logTopCategories(current);
        saveSnapshot(f, p, current.updatedAt);
      }
    } catch (err) {
      console.error('[catalog] load failed:', err.message);
      if (!current) throw err; // keep serving the previous copy if we have one
    } finally {
      loading = null;
    }
    return current;
  })();
  return loading;
}

// A copy of the last catalog on disk, so a restart serves at once
// while the fresh copy loads from MoySklad in the background.
const snapshotFile = () => path.join(config.dataDir, 'catalog-snapshot.json');

function saveSnapshot(folders, products, savedAt) {
  const file = snapshotFile();
  const tmp = `${file}.tmp`;
  fs.promises
    .mkdir(config.dataDir, { recursive: true })
    .then(() => fs.promises.writeFile(tmp, JSON.stringify({ savedAt, folders, products })))
    .then(() => fs.promises.rename(tmp, file))
    .catch((err) => console.warn('[catalog] could not save snapshot:', err.message));
}

function readSnapshot() {
  try {
    const s = JSON.parse(fs.readFileSync(snapshotFile(), 'utf8'));
    const cat = build(s.folders, s.products);
    cat.updatedAt = s.savedAt || cat.updatedAt;
    return cat;
  } catch {
    return null;
  }
}

/** Logs every MoySklad folder with its product count, to choose CATALOG_FOLDERS. */
let lastTreeLog = '';
function logFolderTree(rawFolders, rawProducts) {
  const kids = new Map();
  const byId = new Map(rawFolders.map((f) => [f.id, f]));
  for (const f of rawFolders) {
    const k = f.parentId && byId.has(f.parentId) ? f.parentId : '';
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k).push(f);
  }
  const own = new Map();
  for (const p of rawProducts) own.set(p.folderId, (own.get(p.folderId) || 0) + 1);
  const total = (id, d = 0) => (own.get(id) || 0) + (d > 50 ? 0 : (kids.get(id) || []).reduce((a, c) => a + total(c.id, d + 1), 0));
  // one full path per line: log viewers may reorder lines with the same timestamp
  const lines = [];
  const walk = (k, prefix, depth) => {
    if (depth > 50) return;
    for (const f of (kids.get(k) || []).sort((a, b) => a.name.localeCompare(b.name, 'ru'))) {
      const p = prefix ? `${prefix} / ${f.name}` : f.name;
      lines.push(`  folder: ${p} (${total(f.id)})`);
      walk(f.id, p, depth + 1);
    }
  };
  walk('', '', 0);
  const text = lines.join('\n');
  if (text !== lastTreeLog) console.log(`[catalog] all MoySklad folders (${rawFolders.length}):\n${text}`);
  lastTreeLog = text;
}

let lastTopLog = '';
function logTopCategories(cat) {
  const top = cat.folders.filter((f) => !f.parentId).map((f) => `${f.name.ru} (${f.count})`).join(', ');
  if (top !== lastTopLog) console.log(`[catalog] top categories: ${top}`);
  lastTopLog = top;
}

async function get() {
  if (current) return current;
  if (config.moyskladToken) {
    const snap = readSnapshot();
    if (snap) {
      current = snap;
      console.log(`[catalog] serving saved copy from ${snap.updatedAt} (${snap.products.length} products), refreshing`);
      load().catch(() => {});
      return current;
    }
  }
  return load();
}

/** JSON sent to the mini-app (no internal fields). Descriptions only with withDesc. */
function publicJson(cat, { withDesc = false } = {}) {
  return {
    updatedAt: cat.updatedAt,
    demo: Boolean(cat.demo),
    folders: cat.folders.map((f) => ({ id: f.id, parentId: f.parentId, name: f.name, count: f.count, cover: f.cover })),
    products: cat.products.map((p) => ({
      id: p.id,
      folderId: p.folderId,
      name: p.name,
      ...(withDesc ? { desc: p.desc } : { d: p.desc.ru || p.desc.uz ? 1 : 0 }),
      article: p.article,
      img: Boolean(p.images) || p.imagesExpanded === false,
    })),
  };
}

/** "Кардио → Беговые дорожки" for a folder id */
function folderPath(cat, folderId, lang) {
  const parts = [];
  for (let f = cat.folderById.get(folderId), g = 0; f && g < 50; f = cat.folderById.get(f.parentId), g++) {
    parts.unshift(f.name[lang] || f.name.ru);
  }
  return parts.join(' → ');
}

function startAutoRefresh() {
  setInterval(() => load().catch(() => {}), config.refreshMinutes * 60 * 1000).unref();
}

module.exports = { load, get, publicJson, folderPath, startAutoRefresh, parseName, build, logTopCategories };
