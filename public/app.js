(() => {
  'use strict';

  // ───────────────────────── Telegram ─────────────────────────
  const tg = window.Telegram && window.Telegram.WebApp;
  const inTg = Boolean(tg && tg.initData);
  if (inTg) {
    document.documentElement.classList.add('tg');
    tg.ready();
    tg.expand();
    try { tg.setHeaderColor('secondary_bg_color'); tg.setBackgroundColor('secondary_bg_color'); } catch (e) {}
    try { tg.disableVerticalSwipes(); } catch (e) {}
  }
  const haptic = (kind) => { try { inTg && tg.HapticFeedback[kind === 'ok' ? 'notificationOccurred' : 'impactOccurred'](kind === 'ok' ? 'success' : 'light'); } catch (e) {} };

  // ───────────────────────── Texts ─────────────────────────
  const T = {
    ru: {
      catalog: 'Каталог оборудования',
      search: 'Поиск по названию или артикулу',
      products: (n) => `${n} ${plural(n, 'товар', 'товара', 'товаров')}`,
      categories: 'Категории',
      productsTitle: 'Товары',
      add: 'Добавить',
      addToList: 'Добавить в список',
      article: 'Артикул',
      myList: 'Мой список',
      viewList: (n) => `Мой список · ${n}`,
      send: 'Отправить список в чат',
      units: (lines, units) => `Позиций: ${lines}, всего единиц: ${units}`,
      comment: 'Комментарий (необязательно): площадь зала, сроки, город доставки…',
      note: 'Бот пришлёт этот список в чат. Перешлите его нашему менеджеру — мы подготовим коммерческое предложение.',
      clear: 'Очистить список',
      clearConfirm: 'Удалить все товары из списка?',
      emptyList: 'Список пока пуст',
      emptyListHint: 'Откройте каталог и добавьте оборудование',
      toCatalog: 'Перейти в каталог',
      nothing: 'Ничего не найдено',
      nothingHint: 'Попробуйте другое название или артикул',
      emptyFolder: 'В этой категории пока нет товаров',
      sent: 'Готово! Список отправлен в чат с ботом. Перешлите его нашему менеджеру.',
      sentAuto: 'Готово! Мы получили ваш список и подготовим коммерческое предложение. Копия — в чате с ботом.',
      phoneThanks: 'Спасибо! Наш специалист позвонит вам с 10:00 до 19:00.',
      error: 'Не удалось отправить. Проверьте интернет и попробуйте ещё раз.',
      expired: 'Сессия устарела. Закройте и снова откройте каталог.',
      loadError: 'Не удалось загрузить каталог',
      retry: 'Повторить',
      demo: 'Демо-режим: показаны примерные товары',
      preview: 'Предпросмотр сообщения (вне Telegram)',
      back: 'Назад',
      cancel: 'Отмена',
      slow: 'Загружаем каталог, это может занять несколько секунд…',
      phoneTitle: 'Поделитесь номером телефона',
      phoneText: 'Каталог откроется сразу после этого. Наш специалист позвонит вам с 10:00 до 19:00 и поможет с подбором оборудования.',
      phoneBtn: 'Поделиться номером',
      phoneWait: 'Получаем номер…',
      phoneInChat: 'Закройте каталог и нажмите «Поделиться номером» в чате с ботом.',
      openInTg: 'Откройте каталог в Telegram, через нашего бота.',
    },
    uz: {
      catalog: 'Uskunalar katalogi',
      search: 'Nomi yoki artikul bo\'yicha qidirish',
      products: (n) => `${n} ta mahsulot`,
      categories: 'Kategoriyalar',
      productsTitle: 'Mahsulotlar',
      add: 'Qo\'shish',
      addToList: 'Ro\'yxatga qo\'shish',
      article: 'Artikul',
      myList: 'Mening ro\'yxatim',
      viewList: (n) => `Mening ro'yxatim · ${n}`,
      send: 'Ro\'yxatni chatga yuborish',
      units: (lines, units) => `Pozitsiyalar: ${lines}, jami: ${units} dona`,
      comment: 'Izoh (ixtiyoriy): zal maydoni, muddatlar, yetkazib berish shahri…',
      note: 'Bot ushbu ro\'yxatni chatga yuboradi. Uni menejerimizga yuboring (forward) — biz tijoriy taklif tayyorlaymiz.',
      clear: 'Ro\'yxatni tozalash',
      clearConfirm: 'Ro\'yxatdagi barcha mahsulotlar o\'chirilsinmi?',
      emptyList: 'Ro\'yxat hozircha bo\'sh',
      emptyListHint: 'Katalogni oching va uskunalarni qo\'shing',
      toCatalog: 'Katalogga o\'tish',
      nothing: 'Hech narsa topilmadi',
      nothingHint: 'Boshqa nom yoki artikulni sinab ko\'ring',
      emptyFolder: 'Bu kategoriyada hozircha mahsulot yo\'q',
      sent: 'Tayyor! Ro\'yxat bot bilan chatga yuborildi. Uni menejerimizga yuboring.',
      sentAuto: 'Tayyor! Ro\'yxatingizni qabul qildik va tijoriy taklif tayyorlaymiz. Nusxasi bot bilan chatda.',
      phoneThanks: 'Rahmat! Mutaxassisimiz sizga 10:00 dan 19:00 gacha qo\'ng\'iroq qiladi.',
      error: 'Yuborib bo\'lmadi. Internetni tekshiring va qayta urinib ko\'ring.',
      expired: 'Sessiya eskirgan. Katalogni yopib, qaytadan oching.',
      loadError: 'Katalogni yuklab bo\'lmadi',
      retry: 'Qayta urinish',
      demo: 'Demo rejim: namunaviy mahsulotlar ko\'rsatilgan',
      preview: 'Xabarni oldindan ko\'rish (Telegramdan tashqarida)',
      back: 'Orqaga',
      cancel: 'Bekor qilish',
      slow: 'Katalog yuklanmoqda, bir necha soniya kuting…',
      phoneTitle: 'Telefon raqamingizni yuboring',
      phoneText: 'Shundan so\'ng katalog darhol ochiladi. Mutaxassisimiz 10:00 dan 19:00 gacha qo\'ng\'iroq qilib, uskunalarni tanlashda yordam beradi.',
      phoneBtn: 'Raqamni yuborish',
      phoneWait: 'Raqam qabul qilinmoqda…',
      phoneInChat: 'Katalogni yoping va bot bilan chatda «Raqamni yuborish» tugmasini bosing.',
      openInTg: 'Katalogni Telegramda, botimiz orqali oching.',
    },
  };
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  }

  // ───────────────────────── State ─────────────────────────
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  const tgLang = inTg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.language_code;
  let lang = store.get('lang', null) || (String(tgLang || '').startsWith('uz') ? 'uz' : 'ru');
  const cart = new Map(store.get('cart', []));
  let comment = store.get('comment', '');
  let stack = [{ v: 'home' }];
  let query = '';
  let cat = null; // catalog
  let idx = null; // lookups
  let sending = false;
  let gate = null; // 'phone' | 'telegram' | 'wait': the catalog is closed until the phone is shared

  const t = () => T[lang];
  const $ = (s) => document.querySelector(s);
  const view = $('#view');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // keeps model codes like "T-500" on one line (non-breaking hyphen)
  const nm = (o) => ((o && (o[lang] || o.ru)) || '').replace(/([\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, '$1\u2011');
  const top = () => stack[stack.length - 1];
  const saveCart = () => store.set('cart', [...cart.entries()]);
  const totalUnits = () => [...cart.values()].reduce((a, b) => a + b, 0);

  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/></svg>';
  const img = (productId, size) =>
    productId ? `<img loading="lazy" alt="" src="api/img/${encodeURIComponent(productId)}?s=${size}" onerror="this.remove()">` : '';

  // ───────────────────────── Data ─────────────────────────
  // The server checks this to open the catalog only for clients who shared their phone.
  const authHeaders = () => (inTg ? { 'X-Telegram-Init-Data': tg.initData } : {});

  async function loadCatalog(quiet) {
    if (!quiet) view.innerHTML = '<div class="note" id="slowNote" hidden style="margin:4px 4px 10px"></div><div class="grid">' + '<div class="skeleton"></div>'.repeat(6) + '</div>';
    const slow = quiet ? null : setTimeout(() => { const n = $('#slowNote'); if (n) { n.textContent = t().slow; n.hidden = false; } }, 4000);
    try {
      const res = await fetch('api/catalog', { headers: authHeaders() }); // server answers 304 if unchanged
      if (res.status === 401 || res.status === 403) {
        clearTimeout(slow);
        const data = await res.json().catch(() => ({}));
        if (data.needPhone || data.needTelegram) {
          if (gate !== 'wait') { gate = data.needPhone ? 'phone' : 'telegram'; render(); }
          return false;
        }
      }
      if (!res.ok) throw new Error(res.status);
      cat = await res.json();
      gate = null;
      clearTimeout(slow);
    } catch (e) {
      clearTimeout(slow);
      if (quiet) return false;
      view.innerHTML = `<div class="empty"><b>${esc(t().loadError)}</b><br><br><button class="btn" data-act="reload">${esc(t().retry)}</button></div>`;
      return false;
    }
    idx = { folder: new Map(), children: new Map(), products: new Map(), product: new Map() };
    for (const f of cat.folders) {
      idx.folder.set(f.id, f);
      const k = f.parentId || '';
      if (!idx.children.has(k)) idx.children.set(k, []);
      idx.children.get(k).push(f);
    }
    for (const p of cat.products) {
      idx.product.set(p.id, p);
      if (!idx.products.has(p.folderId)) idx.products.set(p.folderId, []);
      idx.products.get(p.folderId).push(p);
    }
    for (const id of [...cart.keys()]) if (!idx.product.has(id)) cart.delete(id);
    saveCart();
    render();
    return true;
  }

  // ───────────────────────── Phone first ─────────────────────────
  const canAskInApp = () => inTg && typeof tg.requestContact === 'function' && tg.isVersionAtLeast && tg.isVersionAtLeast('6.9');
  function screenGate() {
    const PHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>';
    if (gate === 'telegram') return `<div class="empty">${PHONE}<b>${esc(t().catalog)}</b>${esc(t().openInTg)}</div>`;
    if (gate === 'wait') return `<div class="empty">${PHONE}<b>${esc(t().phoneWait)}</b></div>`;
    return `<div class="empty">${PHONE}<b>${esc(t().phoneTitle)}</b>${esc(t().phoneText)}<br><br>` +
      (canAskInApp() ? `<button class="btn" data-act="share">${esc(t().phoneBtn)}</button>` : esc(t().phoneInChat)) + '</div>';
  }
  function sharePhone() {
    // Telegram's own popup sends the number to the bot as a contact message;
    // the catalog opens as soon as the bot has saved it.
    tg.requestContact(async (shared) => {
      if (!shared) return;
      gate = 'wait';
      render();
      for (let i = 0; i < 20; i++) {
        if (await loadCatalog(true)) return;
        await new Promise((r) => setTimeout(r, 1000));
      }
      gate = 'phone';
      render();
    });
  }

  // ───────────────────────── Pieces ─────────────────────────
  function qtyControl(id, big) {
    const q = cart.get(id) || 0;
    if (!q) {
      return big
        ? `<button class="btn" data-act="add" data-id="${esc(id)}">${esc(t().addToList)}</button>`
        : `<button class="add" data-act="add" data-id="${esc(id)}">${esc(t().add)}</button>`;
    }
    return `<div class="stepper${big ? ' big' : ''}">
      <button data-act="dec" data-id="${esc(id)}" aria-label="−">−</button>
      <input type="number" inputmode="numeric" min="0" max="999" value="${q}" data-qty="${esc(id)}">
      <button data-act="inc" data-id="${esc(id)}" aria-label="+">+</button></div>`;
  }

  function productRow(p, opts = {}) {
    const sub = opts.sub != null ? opts.sub : p.article ? `${t().article}: ${p.article}` : '';
    return `<div class="row">
      <button class="ph" data-act="product" data-id="${esc(p.id)}" tabindex="-1">${ICON}${p.img ? img(p.id, 'sm') : ''}</button>
      <button class="row-main" data-act="product" data-id="${esc(p.id)}">
        <span class="row-name">${esc(nm(p.name))}</span>${sub ? `<span class="row-sub">${esc(sub)}</span>` : ''}
      </button>
      <span data-qty-for="${esc(p.id)}">${qtyControl(p.id)}</span>
      ${opts.remove ? `<button class="remove" data-act="remove" data-id="${esc(p.id)}" aria-label="×">
        <svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>` : ''}
    </div>`;
  }

  function folderCards(folders) {
    return '<div class="grid">' + folders.map((f) => `
      <button class="cat" data-act="folder" data-id="${esc(f.id)}">
        <div class="ph">${ICON}${img(f.cover, 'sm')}</div>
        <div class="cat-body"><div class="cat-name">${esc(nm(f.name))}</div><div class="cat-count">${esc(t().products(f.count))}</div></div>
      </button>`).join('') + '</div>';
  }

  const empty = (title, hint, btn) =>
    `<div class="empty">${ICON}<b>${esc(title)}</b>${esc(hint || '')}${btn ? `<br><br><button class="btn" data-act="${btn[0]}">${esc(btn[1])}</button>` : ''}</div>`;

  // ───────────────────────── Screens ─────────────────────────
  function screenHome() {
    const roots = idx.children.get('') || [];
    return (cat.demo ? `<div class="note" style="margin:4px 4px 10px">ℹ️ ${esc(t().demo)}</div>` : '') + folderCards(roots);
  }

  function screenFolder(id) {
    const subs = idx.children.get(id) || [];
    const prods = idx.products.get(id) || [];
    let html = '';
    if (subs.length) html += (prods.length ? `<div class="section-title">${esc(t().categories)}</div>` : '') + folderCards(subs);
    if (prods.length) html += (subs.length ? `<div class="section-title">${esc(t().productsTitle)}</div>` : '') +
      `<div class="list">${prods.map((p) => productRow(p)).join('')}</div>`;
    return html || empty(t().emptyFolder);
  }

  // Descriptions are not in the catalog download: fetched when a product is opened.
  const descCache = new Map();
  function loadDesc(p) {
    if (p.desc || !p.d || descCache.has(p.id)) return;
    descCache.set(p.id, null);
    fetch(`api/product/${encodeURIComponent(p.id)}`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) { descCache.delete(p.id); return; }
        p.desc = data.desc;
        const s = top();
        if (s.v === 'product' && s.id === p.id) {
          const el = document.querySelector(`[data-desc-for="${CSS.escape(p.id)}"]`);
          if (el) { el.textContent = nm(p.desc) || ''; el.hidden = !nm(p.desc); el.classList.remove('loading'); }
        }
      })
      .catch(() => descCache.delete(p.id));
  }

  function screenProduct(id) {
    const p = idx.product.get(id);
    if (!p) return empty(t().nothing);
    loadDesc(p);
    if (!p.desc && p.d) {
      return productPage(p, `<div class="desc loading" data-desc-for="${esc(p.id)}">…</div>`);
    }
    const desc = nm(p.desc);
    return productPage(p, desc ? `<div class="desc">${esc(desc)}</div>` : '');
  }

  function productPage(p, descHtml) {
    return `<div class="product">
      <div class="ph">${ICON}${p.img ? img(p.id, 'lg') : ''}</div>
      <h2>${esc(nm(p.name))}</h2>
      ${p.article ? `<div class="art">${esc(t().article)}: ${esc(p.article)}</div>` : ''}
      ${descHtml}
      <div class="actions" data-qty-for="${esc(p.id)}" data-big="1">${qtyControl(p.id, true)}</div>
    </div>`;
  }

  function folderPath(folderId) {
    const parts = [];
    for (let f = idx.folder.get(folderId), g = 0; f && g < 20; f = idx.folder.get(f.parentId), g++) parts.unshift(nm(f.name));
    return parts.join(' → ');
  }

  function cartItems() {
    const order = new Map(cat.folders.map((f, i) => [f.id, i]));
    return [...cart.keys()].map((id) => idx.product.get(id)).filter(Boolean)
      .sort((a, b) => (order.get(a.folderId) - order.get(b.folderId)) || nm(a.name).localeCompare(nm(b.name)));
  }

  function screenCart() {
    const items = cartItems();
    if (!items.length) return empty(t().emptyList, t().emptyListHint, ['home', t().toCatalog]);
    let html = '';
    let group = null;
    let open = false;
    for (const p of items) {
      if (p.folderId !== group) {
        if (open) html += '</div>';
        group = p.folderId;
        html += `<div class="cart-group">${esc(folderPath(group))}</div><div class="list">`;
        open = true;
      }
      html += productRow(p, { remove: true });
    }
    if (open) html += '</div>';
    html += `<div class="summary" id="summary">${esc(t().units(items.length, totalUnits()))}</div>`;
    html += `<div class="section-title"></div><textarea id="comment" maxlength="1000" placeholder="${esc(t().comment)}">${esc(comment)}</textarea>`;
    html += `<div class="note">${esc(t().note)}</div>`;
    html += `<button class="clear" data-act="clear">${esc(t().clear)}</button>`;
    return html;
  }

  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[ʻʼ‘’`']/g, "'");
  function screenSearch(q) {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const found = cat.products.filter((p) => {
      const hay = norm(`${p.name.ru} ${p.name.uz} ${p.article}`);
      return words.every((w) => hay.includes(w));
    }).slice(0, 100);
    if (!found.length) return empty(t().nothing, t().nothingHint);
    return `<div class="list">${found.map((p) => productRow(p, { sub: folderPath(p.folderId) })).join('')}</div>`;
  }

  function screenPreview(text) {
    return `<div class="section-title">${esc(t().preview)}</div><div class="preview">${text}</div>`;
  }

  // ───────────────────────── Render ─────────────────────────
  function render(keepScroll) {
    const y = window.scrollY;
    document.documentElement.lang = lang;
    document.querySelectorAll('.lang button').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
    $('#search').placeholder = t().search;
    $('#backBtn').setAttribute('aria-label', t().back);

    const s = top();
    const searching = query.trim() && (s.v === 'home' || s.v === 'folder');
    $('#searchBox').hidden = !(s.v === 'home' || s.v === 'folder');

    let title = t().catalog;
    if (gate) { view.innerHTML = screenGate(); $('#searchBox').hidden = true; }
    else if (!cat) { /* loading */ }
    else if (searching) view.innerHTML = screenSearch(query);
    else if (s.v === 'home') view.innerHTML = screenHome();
    else if (s.v === 'folder') { view.innerHTML = screenFolder(s.id); title = nm(idx.folder.get(s.id)?.name); }
    else if (s.v === 'product') { view.innerHTML = screenProduct(s.id); const p = idx.product.get(s.id); title = p ? nm(idx.folder.get(p.folderId)?.name) : ''; }
    else if (s.v === 'cart') { view.innerHTML = screenCart(); title = t().myList; }
    else if (s.v === 'preview') { view.innerHTML = screenPreview(s.html); title = t().myList; }
    $('#title').textContent = title;
    document.title = title;

    updateNav();
    window.scrollTo(0, keepScroll ? y : 0);
  }

  function updateNav() {
    const canBack = stack.length > 1;
    if (inTg) {
      canBack ? tg.BackButton.show() : tg.BackButton.hide();
    } else {
      $('#backBtn').hidden = !canBack;
    }
    updateMainButton();
  }

  function mainButtonState() {
    const s = top();
    if (!cat) return null;
    if (s.v === 'cart') return cart.size ? { text: t().send, action: sendOrder } : null;
    if (s.v === 'preview') return null;
    if (cart.size) return { text: t().viewList(totalUnits()), action: () => go({ v: 'cart' }) };
    return null;
  }

  let mainAction = null;
  function updateMainButton() {
    const st = mainButtonState();
    mainAction = st && st.action;
    if (inTg) {
      if (st) tg.MainButton.setParams({ text: st.text, is_visible: true, is_active: !sending });
      else tg.MainButton.hide();
    } else {
      $('#fallbackBar').hidden = !st;
      document.body.classList.toggle('has-fallback', Boolean(st));
      if (st) $('#fallbackBtn').textContent = st.text;
    }
  }
  const onMain = () => { if (mainAction && !sending) mainAction(); };
  if (inTg) tg.MainButton.onClick(onMain);
  $('#fallbackBtn').addEventListener('click', onMain);

  function go(screen) {
    if (query) { query = ''; $('#search').value = ''; }
    stack.push(screen);
    render();
  }
  function back() {
    if (stack.length > 1) stack.pop();
    render();
  }
  if (inTg) tg.BackButton.onClick(back);
  $('#backBtn').addEventListener('click', back);

  // ───────────────────────── Cart ─────────────────────────
  function setQty(id, q) {
    q = Math.max(0, Math.min(999, Math.floor(Number(q) || 0)));
    const had = cart.has(id);
    if (q) cart.set(id, q); else cart.delete(id);
    saveCart();
    if (top().v === 'cart' && !q && had) { render(true); return; }
    document.querySelectorAll(`[data-qty-for="${CSS.escape(id)}"]`).forEach((el) => {
      el.innerHTML = qtyControl(id, el.dataset.big === '1');
    });
    const sum = $('#summary');
    if (sum) sum.textContent = t().units(cart.size, totalUnits());
    updateMainButton();
  }

  view.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const id = el.dataset.id;
    switch (el.dataset.act) {
      case 'folder': go({ v: 'folder', id }); break;
      case 'product': go({ v: 'product', id }); break;
      case 'add': setQty(id, 1); haptic(); break;
      case 'inc': setQty(id, (cart.get(id) || 0) + 1); haptic(); break;
      case 'dec': setQty(id, (cart.get(id) || 0) - 1); haptic(); break;
      case 'remove': setQty(id, 0); haptic(); break;
      case 'home': stack = [{ v: 'home' }]; render(); break;
      case 'reload': loadCatalog(); break;
      case 'share': sharePhone(); break;
      case 'clear': confirmBox(t().clearConfirm, (ok) => { if (ok) { cart.clear(); saveCart(); render(); } }); break;
    }
  });
  view.addEventListener('change', (e) => {
    if (e.target.dataset.qty) setQty(e.target.dataset.qty, e.target.value);
  });
  view.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.dataset.qty) e.target.blur();
  });
  view.addEventListener('input', (e) => {
    if (e.target.id === 'comment') { comment = e.target.value; store.set('comment', comment); }
  });

  // ───────────────────────── Send ─────────────────────────
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { el.hidden = true; }, 3500);
  }
  // Outside Telegram use an in-page dialog (browsers' alert/confirm are blocked in some frames)
  function pageDialog(msg, withCancel, cb) {
    const d = document.createElement('div');
    d.className = 'modal';
    d.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true"><p>${esc(msg)}</p><div class="modal-actions">` +
      (withCancel ? `<button data-v="0">${esc(t().cancel)}</button>` : '') +
      `<button data-v="1" class="primary">OK</button></div></div>`;
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b && e.target !== d) return;
      d.remove();
      if (cb) cb(b ? b.dataset.v === '1' : false);
    });
    document.body.appendChild(d);
    d.querySelector('.primary').focus();
  }
  const alertBox = (msg, cb) => (inTg ? tg.showAlert(msg, cb) : pageDialog(msg, false, cb));
  const confirmBox = (msg, cb) => (inTg ? tg.showConfirm(msg, cb) : pageDialog(msg, true, cb));

  async function sendOrder() {
    if (sending || !cart.size) return;
    sending = true;
    if (inTg) tg.MainButton.showProgress(false);
    updateMainButton();
    try {
      const res = await fetch('api/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          initData: inTg ? tg.initData : '',
          lang,
          comment,
          items: [...cart.entries()].map(([id, qty]) => ({ id, qty })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) throw Object.assign(new Error('expired'), { expired: true });
      if (!res.ok || !data.ok) throw new Error(data.error || res.status);

      cart.clear(); saveCart();
      comment = ''; store.set('comment', '');
      haptic('ok');
      if (data.preview) {
        stack = [{ v: 'home' }, { v: 'preview', html: data.preview }];
        render();
      } else {
        const done = () => { inTg ? tg.close() : (stack = [{ v: 'home' }], render()); };
        // No phone yet: Telegram's own popup asks for it. The number reaches the bot as a
        // contact message, the same way as the chat button, so the server needs nothing new.
        const askPhone = data.hasPhone === false && inTg && typeof tg.requestContact === 'function' &&
          tg.isVersionAtLeast && tg.isVersionAtLeast('6.9');
        alertBox(data.auto ? t().sentAuto : t().sent, () => {
          if (!askPhone) return done();
          try {
            tg.requestContact((shared) => (shared ? alertBox(t().phoneThanks, done) : done()));
          } catch {
            done();
          }
        });
      }
    } catch (err) {
      toast(err.expired ? t().expired : t().error);
    } finally {
      sending = false;
      if (inTg) tg.MainButton.hideProgress();
      updateMainButton();
    }
  }

  // ───────────────────────── Header ─────────────────────────
  document.querySelectorAll('.lang button').forEach((b) => b.addEventListener('click', () => {
    lang = b.dataset.lang;
    store.set('lang', lang);
    render(true);
  }));
  let searchTimer = null;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { query = e.target.value; render(); }, 150);
  });
  $('#search').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

  render();
  loadCatalog();
})();
