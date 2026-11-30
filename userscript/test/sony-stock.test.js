'use strict';
// Sony auto-checkout, pure core: feed parsing, model order, once-per-drop step, messages.
const test = require('node:test');
const assert = require('node:assert/strict');
const PS5W = require('../ps5watch.user.js');

const USER = '123456789012345678';
const ORIGIN = 'https://store.sony.co.th';
const GOOD = { webhook: 'https://discord.com/api/webhooks/1/x-y', userId: USER, hcKey: 'abcdefgh12' };

const feed = (products) => JSON.stringify({ products });
const prod = (title, handle, variants) => ({ title, handle, variants });
const variant = (id, price, available) => ({ id, price, available });

const DISC = 'PlayStation®5 Console – 1TB (CFI-2118 A01)';
const DIGITAL = 'PS5 Digital Console (Slim) – Two DualSense Bundle [825GB] (ASIA-00498)';
const PRO = 'PlayStation®5 Pro Console (CFI-7018 B01)';
const GAME = 'PlayStation®5 God of War™ Ragnarök (ECAS-00026E)';

const item = (id, model, over = {}) => ({
  variantId: String(id), title: `t${id}`, handle: `h${id}`, price: '15990.00', console: true, model,
  url: `${ORIGIN}/products/h${id}`, buyUrl: `${ORIGIN}/cart/${id}:1`, ...over,
});

test('sonyModel ranks by title, code and handle; Pro beats the B01 code', () => {
  assert.equal(PS5W.sonyModel(DISC, 'ps5-console-e-disc-edition'), 'disc');
  assert.equal(PS5W.sonyModel(DIGITAL, 'ps5-e-chassis-de-console-2nd-dualsense-bundle'), 'digital');
  assert.equal(PS5W.sonyModel(PRO, 'ps5-pro'), 'pro');
  assert.equal(PS5W.sonyModel('PlayStation®5 Console', 'ps5-console'), 'other');
});

test('parseSonyFeed: a non-200 status is a failure', () => {
  assert.deepEqual(PS5W.parseSonyFeed(429, '', ORIGIN), { ok: false, why: 'HTTP 429' });
});

test('parseSonyFeed: an HTML challenge page is a failure, not zero consoles', () => {
  const r = PS5W.parseSonyFeed(200, '<html>Just a moment...</html>', ORIGIN);
  assert.equal(r.ok, false);
  assert.match(r.why, /^not JSON/);
});

test('parseSonyFeed: JSON without a products array is a failure', () => {
  assert.deepEqual(PS5W.parseSonyFeed(200, '{}', ORIGIN), { ok: false, why: 'unexpected reply' });
  assert.equal(PS5W.parseSonyFeed(200, JSON.stringify({ products: 'x' }), ORIGIN).ok, false);
});

test('parseSonyFeed: keeps only buyable products, one item each, with buy links', () => {
  const text = feed([
    prod(DISC, 'ps5-console-e-disc-edition', [variant(111, '15990.00', false), variant(222, '15990.00', true)]),
    prod(DIGITAL, 'ps5-digital', [variant(333, '14990.00', false)]),
    prod(GAME, 'god-of-war', [variant(444, '1990.00', true)]),
    prod(DISC, 'ps5-zero-price', [variant(555, '0.00', true)]),
  ]);
  const r = PS5W.parseSonyFeed(200, text, ORIGIN);
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0], {
    variantId: '222', title: DISC, handle: 'ps5-console-e-disc-edition', price: '15990.00', console: true, model: 'disc',
    url: `${ORIGIN}/products/ps5-console-e-disc-edition`, buyUrl: `${ORIGIN}/cart/222:1`,
  });
  assert.equal(r.items[1].console, false);
  assert.equal(r.items[1].variantId, '444');
  assert.equal(typeof r.items[1].variantId, 'string');
});

test('pickConsole: lowest rank wins, ties keep feed order, games alone give null', () => {
  const pro = item(1, 'pro'), digital = item(2, 'digital'), disc = item(3, 'disc'), disc2 = item(4, 'disc');
  assert.equal(PS5W.pickConsole([pro, digital, disc]), disc);
  assert.equal(PS5W.pickConsole([disc, disc2]), disc);
  assert.equal(PS5W.pickConsole([item(5, 'other'), pro]), pro);
  assert.equal(PS5W.pickConsole([item(6, 'other', { console: false }), item(7, 'disc', { console: false })]), null);
  assert.equal(PS5W.pickConsole([]), null);
});

test('stockStep: the first drop opens the best console and records it', () => {
  const disc = item(3, 'disc');
  const s = PS5W.stockStep(null, { ok: true, items: [item(1, 'pro'), disc] }, 1000);
  assert.equal(s.open, disc);
  assert.deepEqual(s.record, { opened: { 3: 1000 }, fails: 0 });
  assert.equal(s.alert, null);
});

test('stockStep: the same drop again, even after a storage round trip, opens nothing', () => {
  const disc = item(3, 'disc');
  const first = PS5W.stockStep(null, { ok: true, items: [disc] }, 1000);
  const reloaded = JSON.parse(JSON.stringify(first.record));
  const again = PS5W.stockStep(reloaded, { ok: true, items: [disc] }, 2000);
  assert.equal(again.open, null);
  assert.deepEqual(again.record.opened, { 3: 1000 });
});

test('stockStep: a second console while the first is still in stock opens nothing', () => {
  const first = PS5W.stockStep(null, { ok: true, items: [item(3, 'disc')] }, 1000);
  const s = PS5W.stockStep(first.record, { ok: true, items: [item(3, 'disc'), item(2, 'digital')] }, 2000);
  assert.equal(s.open, null);
});

test('stockStep: once the opened one sells out, the next drop opens again', () => {
  const first = PS5W.stockStep(null, { ok: true, items: [item(3, 'disc')] }, 1000);
  const gone = PS5W.stockStep(first.record, { ok: true, items: [] }, 2000);
  assert.deepEqual(gone.record.opened, {});
  const next = PS5W.stockStep(gone.record, { ok: true, items: [item(3, 'disc')] }, 3000);
  assert.equal(next.open.variantId, '3');
  assert.deepEqual(next.record.opened, { 3: 3000 });
});

test('stockStep: games only open nothing', () => {
  const s = PS5W.stockStep(null, { ok: true, items: [item(9, 'other', { console: false })] }, 1000);
  assert.equal(s.open, null);
  assert.deepEqual(s.record.opened, {});
});

test('stockStep: a failed check keeps opened, counts fails, pauses exactly at 2', () => {
  const start = { opened: { 3: 1000 }, fails: 0 };
  const f1 = PS5W.stockStep(start, { ok: false, why: 'HTTP 429' }, 2000);
  assert.deepEqual(f1.record, { opened: { 3: 1000 }, fails: 1 });
  assert.equal(f1.alert, null);
  assert.equal(f1.open, null);
  const f2 = PS5W.stockStep(f1.record, { ok: false, why: 'HTTP 429' }, 3000);
  assert.equal(f2.record.fails, 2);
  assert.equal(f2.alert, 'paused');
  const f3 = PS5W.stockStep(f2.record, { ok: false, why: 'HTTP 429' }, 4000);
  assert.equal(f3.record.fails, 3);
  assert.equal(f3.alert, null);
});

test('stockStep: a good check after 2+ failures says resumed; after 1 it stays quiet', () => {
  const after2 = PS5W.stockStep({ opened: {}, fails: 2 }, { ok: true, items: [] }, 1000);
  assert.equal(after2.alert, 'resumed');
  assert.equal(after2.record.fails, 0);
  const after1 = PS5W.stockStep({ opened: {}, fails: 1 }, { ok: true, items: [] }, 1000);
  assert.equal(after1.alert, null);
  assert.equal(after1.record.fails, 0);
});

test('stockStep: a corrupted stored record counts as empty and never throws', () => {
  const disc = item(3, 'disc');
  for (const bad of ['x', [], null, undefined, 5, { opened: 'x' }, { opened: [] }, { opened: {}, fails: 'many' }]) {
    const s = PS5W.stockStep(bad, { ok: true, items: [disc] }, 1000);
    assert.equal(s.open, disc);
    assert.deepEqual(s.record, { opened: { 3: 1000 }, fails: 0 });
  }
});

test('stockStep never mutates prev', () => {
  const prev = { opened: { 3: 1000 }, fails: 0 };
  const snap = JSON.stringify(prev);
  PS5W.stockStep(prev, { ok: true, items: [] }, 2000);
  PS5W.stockStep(prev, { ok: false, why: 'x' }, 2000);
  assert.equal(JSON.stringify(prev), snap);
});

test('stockDelay: 20 s +/- 2 s, then back-off 2 min and 5 min', () => {
  assert.equal(PS5W.stockDelay(0, 0), 18000);
  assert.ok(PS5W.stockDelay(0, 0.999) <= 22000);
  assert.equal(PS5W.stockDelay(1, 0.5), 120000);
  assert.equal(PS5W.stockDelay(2, 0.5), 300000);
  assert.equal(PS5W.stockDelay(5, 0.5), 300000);
});

test('constants and feed paths', () => {
  assert.equal(PS5W.STOCK_KEY, 'sony-stock');
  assert.deepEqual(PS5W.SONY_FEEDS, [
    '/collections/playstation/products.json?limit=250&page=1',
    '/collections/console/products.json?limit=250&page=1',
  ]);
});

test('checkout open message: label, title, price, link; logged-out line only when logged out', () => {
  const it = item(222, 'disc', { title: DISC });
  const a = PS5W.buildCheckoutOpen(USER, it, false);
  assert.ok(a.content.includes(PS5W.LABEL));
  assert.ok(a.content.includes(DISC));
  assert.ok(a.content.includes('฿15990.00'));
  assert.ok(a.content.includes(`${ORIGIN}/cart/222:1`));
  assert.ok(!a.content.includes('logged out'));
  assert.deepEqual(a.allowed_mentions, { users: [USER] });
  const b = PS5W.buildCheckoutOpen(USER, it, true);
  assert.ok(b.content.includes('You look logged out: log in on the checkout page.'));
  assert.ok(b.content.endsWith(`\n${ORIGIN}/cart/222:1`));
});

test('paused, resumed and test messages', () => {
  const p = PS5W.buildStockPaused(USER, 'HTTP 429');
  assert.ok(p.content.includes('(HTTP 429)'));
  assert.ok(p.content.includes(PS5W.LABEL));
  assert.deepEqual(p.allowed_mentions, { users: [USER] });
  const r = PS5W.buildStockResumed();
  assert.ok(r.content.includes('working again'));
  assert.deepEqual(r.allowed_mentions, { parse: [] });
  const t = PS5W.buildTestCheckout(USER, item(444, 'other', { title: GAME, console: false }));
  assert.ok(t.content.includes(`for "${GAME}"`));
  assert.ok(t.content.includes("don't pay"));
  assert.deepEqual(t.allowed_mentions, { users: [USER] });
});

test('cleanSettings: autoCheckout is true only for boolean true, never an error', () => {
  assert.equal(PS5W.cleanSettings({ ...GOOD, autoCheckout: true }).settings.autoCheckout, true);
  assert.equal(PS5W.cleanSettings({ ...GOOD, autoCheckout: 'on' }).settings.autoCheckout, false);
  assert.equal(PS5W.cleanSettings(GOOD).settings.autoCheckout, false);
  assert.deepEqual(PS5W.cleanSettings({ ...GOOD, autoCheckout: 'on' }).errors, []);
});
