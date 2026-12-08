'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');

process.env.BOT_TOKEN = '123:TEST';
const { parseName } = require('../src/catalog');
const { verifyInitData } = require('../src/telegram');
const { chunk } = require('../src/order');

function sign(fields, token = '123:TEST') {
  const p = new URLSearchParams(fields);
  const dcs = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  p.set('hash', crypto.createHmac('sha256', secret).update(dcs).digest('hex'));
  return p.toString();
}

test('parseName: order prefix and Uzbek part', () => {
  assert.deepStrictEqual(parseName('01. Кардио | Kardio'), { order: 1, ru: 'Кардио', uz: 'Kardio' });
  assert.deepStrictEqual(parseName('Гантели'), { order: null, ru: 'Гантели', uz: 'Гантели' });
  assert.deepStrictEqual(parseName('Жим 45°', 'Siqish 45°'), { order: null, ru: 'Жим 45°', uz: 'Siqish 45°' });
  // model numbers must not be read as an order prefix
  assert.deepStrictEqual(parseName('2000 Series'), { order: null, ru: '2000 Series', uz: '2000 Series' });
});

test('verifyInitData accepts valid, rejects forged and stale', () => {
  const now = Math.floor(Date.now() / 1000);
  const user = JSON.stringify({ id: 42, first_name: 'Ali' });
  const good = sign({ auth_date: String(now), user, query_id: 'q' });
  assert.strictEqual(verifyInitData(good).id, 42);
  assert.strictEqual(verifyInitData(good.replace('Ali', 'Bob')), null);
  assert.strictEqual(verifyInitData(sign({ auth_date: String(now), user }, '999:OTHER')), null);
  assert.strictEqual(verifyInitData(sign({ auth_date: String(now - 3 * 86400), user })), null);
  assert.strictEqual(verifyInitData(''), null);
});

test('chunk splits long messages under the Telegram limit', () => {
  const lines = Array.from({ length: 500 }, (_, i) => `${i}. ${'x'.repeat(40)}`);
  const parts = chunk(lines);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 4096));
  assert.strictEqual(parts.join('\n'), lines.join('\n'));
});

module.exports = { sign };
