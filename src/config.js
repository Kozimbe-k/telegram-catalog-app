'use strict';
const path = require('node:path');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  /* no .env file: rely on real environment variables */
}

const env = (name, def = '') => (process.env[name] ?? def).trim();

module.exports = {
  port: Number(env('PORT', '3000')),
  dataDir: path.resolve(env('DATA_DIR', './data')),
  // Photo cache: temporary disk by default, so it never fills a small volume.
  imageCacheDir: path.resolve(env('IMAGE_CACHE_DIR', path.join(require('node:os').tmpdir(), 'catalog-img'))),

  botToken: env('BOT_TOKEN'),
  webAppUrl: env('WEBAPP_URL').replace(/\/+$/, ''),
  managerUsername: env('MANAGER_USERNAME').replace(/^@/, ''),
  companyName: env('COMPANY_NAME'),
  telegramApiUrl: env('TELEGRAM_API_URL', 'https://api.telegram.org').replace(/\/+$/, ''),

  moyskladToken: env('MOYSKLAD_TOKEN'),
  moyskladApiUrl: env('MOYSKLAD_API_URL', 'https://api.moysklad.ru/api/remap/1.2').replace(/\/+$/, ''),
  catalogRootFolder: env('CATALOG_ROOT_FOLDER'),
  // "Кардио, Силовой тренажер, Matrix equipment gym/Беговые дорожки"
  catalogFolders: env('CATALOG_FOLDERS').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean),
  showAttr: env('MOYSKLAD_SHOW_ATTR'),
  uzNameAttr: env('MOYSKLAD_UZ_NAME_ATTR', 'Название UZ'),
  uzDescAttr: env('MOYSKLAD_UZ_DESC_ATTR', 'Описание UZ'),

  // Customer orders in MoySklad (off unless MOYSKLAD_ORDERS=on)
  ordersEnabled: /^(1|on|yes|true)$/i.test(env('MOYSKLAD_ORDERS')),
  msOrganization: env('MOYSKLAD_ORGANIZATION'),
  msSalesChannel: env('MOYSKLAD_SALES_CHANNEL', 'Telegram catalog'),
  msTelegramIdAttr: env('MOYSKLAD_TELEGRAM_ID_ATTR'),
  msCounterpartyTag: env('MOYSKLAD_COUNTERPARTY_TAG', 'telegram-catalog'),
  msOrderNote: env('MOYSKLAD_ORDER_NOTE', 'Из Telegram-каталога'),
  msRetrySeconds: Math.max(5, Number(env('MOYSKLAD_RETRY_SECONDS', '120')) || 120),

  refreshMinutes: Math.max(1, Number(env('CATALOG_REFRESH_MINUTES', '15')) || 15),
};
