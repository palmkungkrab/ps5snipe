'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const PS5W = require('../ps5watch.user.js');

const P = { title: 'PlayStation 5 Console', url: 'https://example.test/ps5', price: '฿18,990', available: true, reason: 'cart button' };
const FAKE_HOOK = 'https://discord.com/api/webhooks/123/abc-DEF_9';
const FAKE_ID = '12345678901234567';

test('LABEL', () => assert.equal(PS5W.LABEL, '💻 laptop'));

test('buildInStock mirrors the Python in-stock payload', () => {
  const m = PS5W.buildInStock(P, 'Powerbuy', '42');
  assert.equal(m.content, '<@42> 🟢 **PS5 IN STOCK at Powerbuy!** 💻 laptop ' + P.url);
  assert.equal(m.embeds.length, 1);
  const e = m.embeds[0];
  assert.equal(e.title, P.title);
  assert.equal(e.url, P.url);
  assert.equal(e.color, 0x2ECC71);
  assert.deepEqual(e.fields, [
    { name: 'Store', value: 'Powerbuy', inline: true },
    { name: 'Price', value: '฿18,990', inline: true },
    { name: 'Detected by', value: 'cart button', inline: false },
  ]);
  assert.equal(new Date(e.timestamp).toISOString(), e.timestamp);
  assert.deepEqual(m.allowed_mentions, { users: ['42'] });
});

test('buildInStock falls back to - and cuts long titles', () => {
  const m = PS5W.buildInStock({ ...P, price: null, reason: '', title: 'x'.repeat(300) }, 'JIB', '42');
  assert.equal(m.embeds[0].title.length, 250);
  assert.equal(m.embeds[0].fields[1].value, '-');
  assert.equal(m.embeds[0].fields[2].value, '-');
});

const HUMAN_CHECK = '<@42> ⚠️ **Powerbuy needs you** 💻 laptop\n'
  + "Powerbuy is asking whether you're human. The tab reloaded once and is still stuck, so **Powerbuy is NOT being watched**. Solve the check on the Powerbuy tab on the laptop and watching restarts by itself.";

test('buildNeedsYou: a challenge page, HTTP 403 or HTTP 429 is a human check', () => {
  for (const why of ['challenge page: Just a moment...', 'HTTP 403', 'HTTP 429']) {
    const m = PS5W.buildNeedsYou('Powerbuy', '42', why);
    assert.equal(m.content, HUMAN_CHECK, why);
    assert.deepEqual(m.allowed_mentions, { users: ['42'] });
  }
});

test('buildNeedsYou: any other cause says what is wrong, not "human"', () => {
  for (const why of ['HTTP 404', 'HTTP 500', 'HTTP 503', 'not the normal search page', 'Powerbuy product fields changed']) {
    const m = PS5W.buildNeedsYou('Powerbuy', '42', why);
    assert.equal(m.content, '<@42> ⚠️ **Powerbuy needs you** 💻 laptop\n'
      + `Powerbuy is NOT being watched: ${why}. If the Powerbuy tab on the laptop looks normal, reload it once. `
      + 'If this keeps happening, the script needs an update.', why);
    assert.doesNotMatch(m.content, /human/);
    assert.deepEqual(m.allowed_mentions, { users: ['42'] });
  }
});

test('buildWatchingAgain', () => {
  const m = PS5W.buildWatchingAgain('Powerbuy');
  assert.equal(m.content, '✅ Powerbuy is being watched again 💻 laptop');
  assert.deepEqual(m.allowed_mentions, { parse: [] });
});

test('buildTest is clearly a test with a normal link', () => {
  const m = PS5W.buildTest(PS5W.STORES.jib, '42');
  const e = m.embeds[0];
  assert.equal(e.title, 'Test notification from ps5watch (not a real restock)');
  assert.equal(e.url, PS5W.watchUrl(PS5W.STORES.jib).replace('#ps5watch', ''));
  assert.ok(!e.url.includes('#'));
  assert.equal(e.fields[0].value, 'TEST (JIB)');
  assert.equal(e.fields[1].value, '฿0');
  assert.equal(e.fields[2].value, 'test ping button');
  assert.match(m.content, /^<@42> 🟢 \*\*PS5 IN STOCK at TEST \(JIB\)!\*\*/);
});

test('hcUrl', () => assert.equal(PS5W.hcUrl('k1', 'powerbuy'), 'https://hc-ping.com/k1/powerbuy'));

test('cleanSettings accepts good values and trims', () => {
  const r = PS5W.cleanSettings({ webhook: `  ${FAKE_HOOK}\n`, userId: ` ${FAKE_ID}\n`, hcKey: '\nabcd1234_-X ' });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.settings, { webhook: FAKE_HOOK, userId: FAKE_ID, hcKey: 'abcd1234_-X', device: '', autoCheckout: false });
});

test('cleanSettings accepts discordapp.com webhooks', () => {
  const r = PS5W.cleanSettings({ webhook: 'https://discordapp.com/api/webhooks/9/a_b-C', userId: FAKE_ID, hcKey: 'abcd1234' });
  assert.deepEqual(r.errors, []);
});

test('cleanSettings reports each bad or missing field', () => {
  assert.deepEqual(PS5W.cleanSettings({}).errors, ['Discord webhook link', 'Discord user ID', 'Healthchecks ping key']);
  assert.deepEqual(PS5W.cleanSettings(undefined).errors, ['Discord webhook link', 'Discord user ID', 'Healthchecks ping key']);
  const r = PS5W.cleanSettings({ webhook: 'http://discord.com/api/webhooks/1/a', userId: '123', hcKey: 'short' });
  assert.deepEqual(r.errors, ['Discord webhook link', 'Discord user ID', 'Healthchecks ping key']);
  assert.equal(r.settings.userId, '123');
  assert.deepEqual(PS5W.cleanSettings({ webhook: FAKE_HOOK, userId: FAKE_ID, hcKey: 'abcd1234 x' }).errors, ['Healthchecks ping key']);
  assert.deepEqual(PS5W.cleanSettings({ webhook: FAKE_HOOK, userId: '1234567890123456789012', hcKey: 'abcd1234' }).errors, ['Discord user ID']);
});

// A second PC (the main PC) runs the same script for its own Sony login guard; its pings must say which PC.
test('device name: optional, cleaned, never an error, and labels the pings', () => {
  const good = { webhook: FAKE_HOOK, userId: FAKE_ID, hcKey: 'abcd1234' };
  assert.equal(PS5W.cleanSettings({ ...good, device: '  main   PC \n' }).settings.device, 'main PC');
  assert.deepEqual(PS5W.cleanSettings({ ...good, device: '<@everyone> **x**' }).errors, []);
  assert.equal(PS5W.cleanSettings({ ...good, device: '<@everyone> **x**' }).settings.device, 'everyone x');
  assert.equal(PS5W.cleanSettings({ ...good, device: 'คอมหลัก' }).settings.device, 'คอมหลัก');
  assert.equal(PS5W.cleanSettings({ ...good, device: 'a'.repeat(40) }).settings.device.length, 24);
  assert.equal(PS5W.labelFor({ device: 'main PC' }), '💻 main PC');
  assert.equal(PS5W.labelFor({ device: '' }), '💻 laptop');
  assert.equal(PS5W.labelFor(undefined), '💻 laptop');
  const form = PS5W.renderBox({ mode: 'setup', storeName: 'Sony Store', settings: { ...good, device: 'main PC' }, errors: [] });
  assert.match(form, /<input name="device" value="main PC"/);
});
