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
  // "Selectorized=XMH-002A; Кардио=T50": the category tile shows that product's photo
  catalogCovers: env('CATALOG_COVERS').split(/[;\n]/).map((s) => s.trim()).filter(Boolean)
    .map((s) => { const i = s.lastIndexOf('='); return i > 0 ? { folder: s.slice(0, i).trim(), product: s.slice(i + 1).trim() } : null; })
    .filter((c) => c && c.folder && c.product),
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

  // amoCRM leads for Charos (off unless AMO_DOMAIN, AMO_TOKEN and AMO_STATUS_NEW are set)
  // e.g. yourcompany.amocrm.ru (https:// is added); a full http(s) address is used as is
  amoDomain: env('AMO_DOMAIN').replace(/\/+$/, ''),
  amoToken: env('AMO_TOKEN'),
  amoPipelineId: env('AMO_PIPELINE_ID'),
  amoStatusNew: env('AMO_STATUS_NEW'),
  amoStatusNoPhone: env('AMO_STATUS_NO_PHONE'),
  amoTag: env('AMO_TAG', 'Telegram catalog'),
  amoSourceFieldId: env('AMO_SOURCE_FIELD_ID'),
  amoTgUsernameFieldId: env('AMO_TG_USERNAME_FIELD_ID'),

  // Ad form leads from a Google Sheet into amoCRM (off unless SHEET_LEADS=on and amoCRM is set)
  // One-time read-only amoCRM check for these numbers, written to the log at start
  amoLookupPhones: String(env('AMO_LOOKUP_PHONES') || '').split(/[\s,]+/).filter(Boolean),
  sheetLeadsEnabled: /^(1|on|yes|true)$/i.test(env('SHEET_LEADS')),
  sheetLeadsUrl: env('SHEET_LEADS_URL'),
  sheetLeadsGid: env('SHEET_LEADS_GID'),
  // e.g. 2026-12-16T14:23+05:00: rows created before it are never sent
  sheetLeadsSince: (() => { const s = env('SHEET_LEADS_SINCE'); const d = s ? new Date(s) : null; return d && !isNaN(d) ? d : null; })(),
  sheetLeadsMinutes: Math.max(1, Number(env('SHEET_LEADS_MINUTES', '5')) || 5),
  sheetLeadsTag: env('SHEET_LEADS_TAG', 'Ad form'),
  sheetLeadsPhonePrefix: env('SHEET_LEADS_PHONE_PREFIX', '+998'),
  // One-time import of chosen rows (lead ids like l:123) from a sheet, a few seconds after start
  sheetImportUrl: env('SHEET_IMPORT_URL'),
  sheetImportIds: String(env('SHEET_IMPORT_IDS') || '').split(/[\s,]+/).filter(Boolean),

  refreshMinutes: Math.max(1, Number(env('CATALOG_REFRESH_MINUTES', '15')) || 15),
};
