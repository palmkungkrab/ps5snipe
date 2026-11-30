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
  url: `${ORIGIN}/products/h${id}`, buyUrl: `${ORIGIN}/products/h${id}#ps5buy`, ...over,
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
    url: `${ORIGIN}/products/ps5-console-e-disc-edition`, buyUrl: `${ORIGIN}/products/ps5-console-e-disc-edition#ps5buy`,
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
  assert.deepEqual(s.record, { opened: { 3: 1000 }, fails: 0, last: { 3: 1000 } });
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
  const next = PS5W.stockStep(gone.record, { ok: true, items: [item(3, 'disc')] }, 1000 + PS5W.STOCK_REOPEN_MS + 1);
  assert.equal(next.open.variantId, '3');
  assert.deepEqual(next.record.opened, { 3: 1000 + PS5W.STOCK_REOPEN_MS + 1 });
});

test('stockStep: games only open nothing', () => {
  const s = PS5W.stockStep(null, { ok: true, items: [item(9, 'other', { console: false })] }, 1000);
  assert.equal(s.open, null);
  assert.deepEqual(s.record.opened, {});
});

test('stockStep: a failed check keeps opened, counts fails, pauses exactly at 2', () => {
  const start = { opened: { 3: 1000 }, fails: 0 };
  const f1 = PS5W.stockStep(start, { ok: false, why: 'HTTP 429' }, 2000);
  assert.deepEqual(f1.record, { opened: { 3: 1000 }, fails: 1, last: {} });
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
    assert.deepEqual(s.record, { opened: { 3: 1000 }, fails: 0, last: { 3: 1000 } });
  }
});

test('stockStep: the same variant flickering absent then present within 3 min does not reopen', () => {
  const first = PS5W.stockStep(null, { ok: true, items: [item(3, 'disc')] }, 1000);
  const gone = PS5W.stockStep(first.record, { ok: true, items: [] }, 2000);
  const back = PS5W.stockStep(gone.record, { ok: true, items: [item(3, 'disc')] }, 3000);
  assert.equal(back.open, null);
  assert.deepEqual(back.record.last, { 3: 1000 });
  const later = PS5W.stockStep(back.record, { ok: true, items: [] }, 4000);
  const open = PS5W.stockStep(later.record, { ok: true, items: [item(3, 'disc')] }, 1000 + PS5W.STOCK_REOPEN_MS);
  assert.equal(open.open.variantId, '3');
});

test('stockStep: a different variant after the first vanished opens within the cooldown; old last entries are pruned', () => {
  const first = PS5W.stockStep(null, { ok: true, items: [item(3, 'disc')] }, 1000);
  const gone = PS5W.stockStep(first.record, { ok: true, items: [] }, 2000);
  const other = PS5W.stockStep(gone.record, { ok: true, items: [item(2, 'digital')] }, 3000);
  assert.equal(other.open.variantId, '2');
  const picked = PS5W.stockStep(gone.record, { ok: true, items: [item(3, 'disc'), item(2, 'digital')] }, 3000);
  assert.equal(picked.open.variantId, '2', 'best eligible console, not the cooled one');
  const pruned = PS5W.stockStep(other.record, { ok: true, items: [item(2, 'digital')] }, 1000 + PS5W.STOCK_REOPEN_MS + 1000);
  assert.deepEqual(pruned.record.last, { 2: 3000 });
});

test('stockStep: a corrupt last map counts as empty', () => {
  for (const bad of [null, 'x', [1], 5]) {
    const s = PS5W.stockStep({ opened: {}, fails: 0, last: bad }, { ok: true, items: [item(3, 'disc')] }, 1000);
    assert.equal(s.open.variantId, '3');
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
  assert.ok(a.content.includes(`${ORIGIN}/products/h222#ps5buy`));
  assert.ok(!a.content.includes('logged out'));
  assert.deepEqual(a.allowed_mentions, { users: [USER] });
  const b = PS5W.buildCheckoutOpen(USER, it, true);
  assert.ok(b.content.includes('You look logged out: log in on the checkout page.'));
  assert.ok(b.content.endsWith(`\n${ORIGIN}/products/h222#ps5buy`));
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
  assert.ok(t.content.includes(`opened "${GAME}"`));
  assert.ok(t.content.includes("don't pay"));
  assert.deepEqual(t.allowed_mentions, { users: [USER] });
});

test('cleanSettings: autoCheckout is true only for boolean true, never an error', () => {
  assert.equal(PS5W.cleanSettings({ ...GOOD, autoCheckout: true }).settings.autoCheckout, true);
  assert.equal(PS5W.cleanSettings({ ...GOOD, autoCheckout: 'on' }).settings.autoCheckout, false);
  assert.equal(PS5W.cleanSettings(GOOD).settings.autoCheckout, false);
  assert.deepEqual(PS5W.cleanSettings({ ...GOOD, autoCheckout: 'on' }).errors, []);
});

// ---- rounds and the guard box
const SONY = PS5W.STORES.sony;
const FEED1 = `${ORIGIN}${PS5W.SONY_FEEDS[0]}`;
function fakeEnv(over = {}) {
  const calls = { fetch: [], init: [], post: [], render: [], open: [] };
  const state = { items: {}, settings: GOOD, postOk: true, now: 1700000000000, ...over };
  const env = {
    calls,
    state,
    slowTimer: false,
    page: () => ({ status: 200, text: feed([]) }),
    fetchText: async (url, init) => { calls.fetch.push(url); calls.init.push(init); return env.page(url); },
    sleep: async () => {},
    now: () => state.now,
    random: () => 0.5,
    getItems: (slug) => state.items[slug],
    setItems: (slug, items) => { state.items[slug] = items; },
    settings: () => state.settings,
    postDiscord: async (payload) => { calls.post.push(payload); return state.postOk; },
    render: (view) => { calls.render.push(view); },
    openTab: (url) => calls.open.push(url),
  };
  return env;
}
const DROP = feed([
  prod(GAME, 'god-of-war', [variant(1, '1990.00', true)]),
  prod(DIGITAL, 'ps5-digital', [variant(2, '15990.00', true)]),
  prod(DISC, 'ps5-disc', [variant(3, '17990.00', true)]),
]);
const withSwitch = (env) => { env.state.settings = { ...GOOD, autoCheckout: true }; return env; };

test('runStock: switch off makes no request and no post', async () => {
  const env = fakeEnv();
  env.page = () => ({ status: 200, text: DROP });
  const r = await PS5W.runStock(env, SONY);
  assert.deepEqual(r, { delayMs: PS5W.STOCK_MS, off: true });
  assert.equal(env.calls.fetch.length, 0);
  assert.equal(env.calls.post.length, 0);
  assert.equal(env.calls.open.length, 0);
});

test('runStock: invalid settings behave as off and render nothing', async () => {
  const env = withSwitch(fakeEnv());
  env.state.settings = { autoCheckout: true };
  const r = await PS5W.runStock(env, SONY);
  assert.equal(r.off, true);
  assert.equal(env.calls.fetch.length, 0);
  assert.equal(env.calls.render.length, 0);
});

test('runStock: a drop opens the disc once and posts once; later rounds and a reload open nothing', async () => {
  const env = withSwitch(fakeEnv());
  env.page = () => ({ status: 200, text: DROP });
  const r = await PS5W.runStock(env, SONY);
  assert.equal(r.delayMs, PS5W.STOCK_MS);
  assert.deepEqual(env.calls.fetch, PS5W.SONY_FEEDS.map((p) => ORIGIN + p));
  assert.deepEqual(env.calls.init[0], { headers: { Accept: 'application/json' } });
  assert.deepEqual(env.calls.open, [`${ORIGIN}/products/ps5-disc#ps5buy`]);
  assert.equal(env.calls.post.length, 1);
  assert.match(env.calls.post[0].content, /Sony checkout is opening/);
  await PS5W.runStock(env, SONY);
  assert.equal(env.calls.open.length, 1);
  assert.equal(env.calls.post.length, 1);
  const fresh = withSwitch(fakeEnv({ items: env.state.items }));
  fresh.page = () => ({ status: 200, text: DROP });
  await PS5W.runStock(fresh, SONY);
  assert.equal(fresh.calls.open.length, 0);
  assert.equal(fresh.calls.post.length, 0);
});

test('runStock: logged out (stored sony-login) adds the logged-out line', async () => {
  const env = withSwitch(fakeEnv({ items: { 'sony-login': { state: 'out', since: 1 } } }));
  env.page = () => ({ status: 200, text: DROP });
  await PS5W.runStock(env, SONY);
  assert.match(env.calls.post[0].content, /logged out/);
  const env2 = withSwitch(fakeEnv({ items: { 'sony-login': { state: 'in', since: 1 } } }));
  env2.page = () => ({ status: 200, text: DROP });
  await PS5W.runStock(env2, SONY);
  assert.doesNotMatch(env2.calls.post[0].content, /logged out/);
});

test('runStock: 429 twice backs off and pauses, then a good round resumes', async () => {
  const env = withSwitch(fakeEnv());
  env.page = () => ({ status: 429, text: '' });
  let r = await PS5W.runStock(env, SONY);
  assert.equal(r.delayMs, 120000);
  assert.equal(env.calls.post.length, 0);
  r = await PS5W.runStock(env, SONY);
  assert.equal(r.delayMs, 300000);
  assert.equal(env.calls.post.length, 1);
  assert.match(env.calls.post[0].content, /failing/);
  assert.match(env.calls.post[0].content, /HTTP 429/);
  env.page = () => ({ status: 200, text: feed([]) });
  r = await PS5W.runStock(env, SONY);
  assert.equal(r.delayMs, PS5W.STOCK_MS);
  assert.equal(env.calls.post.length, 2);
  assert.match(env.calls.post[1].content, /working again/);
});

test('runStock: a network error counts as a failure', async () => {
  const env = withSwitch(fakeEnv());
  env.fetchText = async () => { throw new Error('boom'); };
  const r = await PS5W.runStock(env, SONY);
  assert.equal(r.delayMs, 120000);
  assert.equal(env.state.items['sony-stock'].fails, 1);
});

test('runStock: keeps its status in memory and re-renders the guard view with it', async () => {
  const g = withSwitch(fakeEnv());
  g.page = (url) => (url.includes('/products.json')
    ? { status: 200, text: DROP } : { status: 200, text: '<script>isLoggedIn: Boolean(7)</script>' });
  const stockOnly = withSwitch(fakeEnv());
  stockOnly.page = g.page;
  await PS5W.runStock(stockOnly, SONY);
  assert.equal(stockOnly.calls.render.length, 0, 'no guard view yet, so nothing to re-render');
  await PS5W.runGuard(g, SONY);
  await PS5W.runStock(g, SONY);
  const v = g.calls.render[g.calls.render.length - 1];
  assert.equal(v.guard, true);
  assert.equal(v.stock.failing, false);
  assert.equal(v.stock.openedTitle, DISC);
  assert.equal(v.stock.openedAt, g.state.now);
  assert.equal(v.stock.slowTimer, false);
  await PS5W.runGuard(g, SONY);
  assert.equal(g.calls.render[g.calls.render.length - 1].stock.openedTitle, DISC, 'guard render keeps the stock line');
  g.state.now += 1000;
  await PS5W.runStock(g, SONY);
  assert.equal(g.calls.render[g.calls.render.length - 1].stock.openedAt, g.state.now - 1000, 'openedAt carries over');
});

test('runTestCheckout: opens a non-console and posts the test message', async () => {
  const env = withSwitch(fakeEnv());
  env.page = () => ({ status: 200, text: DROP });
  assert.equal(await PS5W.runTestCheckout(env, SONY), true);
  assert.deepEqual(env.calls.fetch, [FEED1]);
  assert.deepEqual(env.calls.open, [`${ORIGIN}/products/god-of-war#ps5buy`]);
  assert.match(env.calls.post[0].content, /Test/);
});

test('runTestCheckout: false and nothing opens when off, failing, or no games', async () => {
  const off = fakeEnv();
  off.page = () => ({ status: 200, text: DROP });
  assert.equal(await PS5W.runTestCheckout(off, SONY), false);
  assert.equal(off.calls.open.length, 0);
  const bad = withSwitch(fakeEnv());
  bad.page = () => ({ status: 500, text: '' });
  assert.equal(await PS5W.runTestCheckout(bad, SONY), false);
  const none = withSwitch(fakeEnv());
  none.page = () => ({ status: 200, text: feed([prod(DISC, 'ps5-disc', [variant(3, '1', true)])]) });
  assert.equal(await PS5W.runTestCheckout(none, SONY), false);
  assert.equal(bad.calls.open.length + none.calls.open.length, 0);
  assert.equal(none.calls.post.length, 0);
});

test('guard box: stock lines, test button and titles', () => {
  const base = { guard: true, mode: 'ok', login: 'in', since: 1700000000000, lastCheck: 1700000000000, discordOk: true };
  const none = PS5W.renderGuardBox({ ...base, stock: null });
  assert.doesNotMatch(none, /Auto-checkout|Checkout opened|testcheckout/);
  const okBox = PS5W.renderGuardBox({ ...base, stock: { lastCheck: 1700000000000, failing: false } });
  assert.match(okBox, /🛒 Auto-checkout on · stock checked \d\d:\d\d:\d\d/);
  assert.doesNotMatch(okBox, /slow timer/);
  assert.match(okBox, /data-act="testcheckout">Test checkout<\/button>/);
  assert.match(PS5W.renderGuardBox({ ...base, stock: { lastCheck: 1, failing: false, slowTimer: true } }), /\(slow timer\)/);
  const bad = PS5W.renderGuardBox({ ...base, stock: { failing: true, why: 'HTTP <429>' } });
  assert.match(bad, /class="st warn">🛒 Auto-checkout paused: stock check failing \(HTTP &lt;429&gt;\)\. Retrying in a few min\./);
  const opened = PS5W.renderGuardBox({ ...base, stock: { failing: false, openedAt: 1700000000000, openedTitle: 'A <b>' } });
  assert.match(opened, /class="st stock">🛒 Checkout opened for A &lt;b&gt; at \d\d:\d\d:\d\d\. Go pay in the new tab\./);
  assert.equal(PS5W.guardTitle('in', { openedAt: 1 }), '🛒 CHECKOUT OPEN · Sony');
  assert.equal(PS5W.guardTitle('in'), '🟢 Sony login OK');
  assert.equal(PS5W.guardTitle('in', { lastCheck: 1 }), '🟢 Sony login OK');
  assert.equal(PS5W.pillText({ ...base, stock: { openedAt: 1 } }), '🛒 CHECKOUT OPEN · Sony');
  assert.match(PS5W.pillText({ ...base, stock: null }), /Sony login/);
});

test('runStock: openTab throws, the drop is still posted with the tap-the-link line and counts as opened', async () => {
  const env = withSwitch(fakeEnv());
  env.page = () => ({ status: 200, text: DROP });
  env.openTab = () => { throw new Error('blocked'); };
  const r = await PS5W.runStock(env, SONY);
  assert.equal(r.delayMs, PS5W.STOCK_MS);
  assert.equal(env.calls.post.length, 1);
  const c = env.calls.post[0].content;
  assert.match(c, /Couldn't open the tab by itself: tap the link below./);
  assert.ok(c.includes(`${ORIGIN}/products/ps5-disc#ps5buy`));
  assert.ok(c.indexOf("Couldn't open") < c.indexOf(`${ORIGIN}/products/ps5-disc#ps5buy`));
  await PS5W.runStock(env, SONY);
  assert.equal(env.calls.post.length, 1);
});

test('buildCheckoutOpen and buildTestCheckout: tabFailed adds the line, default does not', () => {
  const it = item(3, 'disc');
  assert.doesNotMatch(PS5W.buildCheckoutOpen(USER, it, false).content, /Couldn't open/);
  assert.match(PS5W.buildCheckoutOpen(USER, it, false, true).content, /Couldn't open the tab by itself/);
  assert.doesNotMatch(PS5W.buildTestCheckout(USER, it).content, /Couldn't open/);
  assert.match(PS5W.buildTestCheckout(USER, it, true).content, /Couldn't open the tab by itself/);
});

test('runTestCheckout: openTab throws, resolves false and still posts once with the line', async () => {
  const env = withSwitch(fakeEnv());
  env.page = () => ({ status: 200, text: DROP });
  env.openTab = () => { throw new Error('blocked'); };
  assert.equal(await PS5W.runTestCheckout(env, SONY), false);
  assert.equal(env.calls.post.length, 1);
  assert.match(env.calls.post[0].content, /Couldn't open the tab by itself/);
});

test('runStock: switching off clears the opened line and re-renders the guard view without stock', async () => {
  const env = withSwitch(fakeEnv());
  const login = { status: 200, text: '<script>isLoggedIn: Boolean(7)</script>' };
  env.page = (url) => (url.includes('/products.json') ? { status: 200, text: DROP } : login);
  await PS5W.runGuard(env, SONY);
  await PS5W.runStock(env, SONY);
  assert.ok(env.calls.render[env.calls.render.length - 1].stock.openedTitle);
  env.state.settings = GOOD;
  await PS5W.runStock(env, SONY);
  assert.equal(env.calls.render[env.calls.render.length - 1].stock, null);
  env.state.settings = { ...GOOD, autoCheckout: true };
  env.page = (url) => (url.includes('/products.json') ? { status: 200, text: feed([]) } : login);
  await PS5W.runStock(env, SONY);
  assert.equal(env.calls.render[env.calls.render.length - 1].stock.openedTitle, undefined);
});
