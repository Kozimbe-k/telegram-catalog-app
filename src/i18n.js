'use strict';
// Texts the bot sends. The mini-app has its own copy in public/app.js.
const config = require('./config');

const company = config.companyName;

const t = {
  ru: {
    welcome: (name) =>
      `Здравствуйте${name ? ', ' + name : ''}! 👋\n\n` +
      `Это каталог оборудования${company ? ' ' + company : ''}.\n\n` +
      `1. Откройте каталог кнопкой ниже.\n` +
      `2. Выберите оборудование и укажите количество.\n` +
      (config.ordersEnabled
        ? `3. Отправьте список — мы получим его и подготовим коммерческое предложение.`
        : `3. Бот пришлёт вам список — перешлите его нашему менеджеру, и мы подготовим коммерческое предложение.`),
    open: '🏋️ Открыть каталог',
    menuButton: 'Каталог',
    listTitle: 'Список оборудования',
    pcs: 'шт.',
    article: 'арт.',
    total: (lines, units) => `Позиций: ${lines}, всего единиц: ${units}`,
    comment: 'Комментарий',
    forward: config.managerUsername
      ? `👉 Перешлите это сообщение нашему менеджеру @${config.managerUsername} — мы подготовим коммерческое предложение.`
      : '👉 Перешлите это сообщение нашему менеджеру — мы подготовим коммерческое предложение.',
    writeManager: '✉️ Написать менеджеру',
    askPhone: '📞 Поделитесь номером телефона, чтобы наш специалист позвонил вам и помог с подбором оборудования.',
    sharePhone: '📱 Поделиться номером',
    thanksPhone: 'Спасибо! Наш специалист позвонит вам в рабочее время, с 10:00 до 19:00.',
    noWebApp: 'Каталог пока не настроен: укажите WEBAPP_URL на сервере.',
    commands: [{ command: 'start', description: 'Открыть каталог оборудования' }],
  },
  uz: {
    welcome: (name) =>
      `Assalomu alaykum${name ? ', ' + name : ''}! 👋\n\n` +
      `Bu${company ? ' ' + company : ''} uskunalar katalogi.\n\n` +
      `1. Quyidagi tugma orqali katalogni oching.\n` +
      `2. Uskunalarni tanlang va sonini belgilang.\n` +
      (config.ordersEnabled
        ? `3. Ro'yxatni yuboring — biz uni qabul qilib, tijoriy taklif tayyorlaymiz.`
        : `3. Bot sizga ro'yxat yuboradi — uni menejerimizga yuboring, biz tijoriy taklif tayyorlaymiz.`),
    open: '🏋️ Katalogni ochish',
    menuButton: 'Katalog',
    listTitle: 'Uskunalar ro\'yxati',
    pcs: 'dona',
    article: 'art.',
    total: (lines, units) => `Pozitsiyalar: ${lines}, jami: ${units} dona`,
    comment: 'Izoh',
    forward: config.managerUsername
      ? `👉 Ushbu xabarni menejerimiz @${config.managerUsername} ga yuboring (forward) — biz tijoriy taklif tayyorlaymiz.`
      : '👉 Ushbu xabarni menejerimizga yuboring (forward) — biz tijoriy taklif tayyorlaymiz.',
    writeManager: '✉️ Menejerga yozish',
    askPhone: '📞 Telefon raqamingizni yuboring, mutaxassisimiz sizga qo\'ng\'iroq qilib, uskunalarni tanlashda yordam beradi.',
    sharePhone: '📱 Raqamni yuborish',
    thanksPhone: 'Rahmat! Mutaxassisimiz ish vaqtida, 10:00 dan 19:00 gacha sizga qo\'ng\'iroq qiladi.',
    noWebApp: 'Katalog hali sozlanmagan: serverda WEBAPP_URL ni ko\'rsating.',
    commands: [{ command: 'start', description: 'Uskunalar katalogini ochish' }],
  },
};

/** Telegram language_code → our language */
const pickLang = (code) => (String(code || '').toLowerCase().startsWith('uz') ? 'uz' : 'ru');

module.exports = { t, pickLang };
