'use strict';
// 2026-12-01: Sony's checkout answers a Shopify cart permalink with "Your session is expired", even freshly logged
// in; Sony's own Buy Now button works. A stale Sony account (MySony) login breaks checkout ("too many redirects")
// while the shop still shows logged in. Sony's sign-in bounce drops #ps5watch from the guard tab.
const test = require('node:test');
const assert = require('node:assert/strict');
const PS5W = require('../ps5watch.user.js');

const USER = '123456789012345678';
const GOOD = { webhook: 'https://discord.com/api/webhooks/1/x-y', userId: USER, hcKey: 'abcdefgh12' };
const SONY = PS5W.STORES.sony;
const ORIGIN = 'https://store.sony.co.th';
const IN_PAGE = '<script>window.theme = { isLoggedIn: Boolean(7345678901) };</script>';
const OUT_PAGE = '<script>window.theme = { isLoggedIn: Boolean() };</script>';

function fakeEnv(over = {}) {
  const calls = { fetch: [], post: [], render: [], open: [], account: 0 };
  const state = { items: {}, settings: GOOD, now: 1700000000000, ...over };
  const env = {
    calls,
    state,
    page: () => ({ status: 200, text: IN_PAGE }),
    fetchText: async (url) => { calls.fetch.push(url); return env.page(url); },
    sleep: async () => {},
    now: () => state.now,
    random: () => 0.5,
    getItems: (slug) => state.items[slug],
    setItems: (slug, items) => { state.items[slug] = items; },
    getFlags: () => ({}),
    setFlags: () => {},
    settings: () => state.settings,
    postDiscord: async (payload) => { calls.post.push(payload); return true; },
    pingHealthchecks: async () => true,
    reload: () => {},
    render: (view) => { calls.render.push(view); },
    openTab: (url) => { calls.open.push(url); },
  };
  return env;
}
const lastView = (env) => env.calls.render[env.calls.render.length - 1];

test('the buy link is the product page with #ps5buy, never a cart permalink', () => {
  const r = PS5W.parseSonyFeed(200, JSON.stringify({ products: [
    { title: 'PlayStation®5 Console – 1TB (CFI-2118 A01)', handle: 'ps5-disc', variants: [{ id: 9, price: '17990.00', available: true }] },
  ] }), ORIGIN);
  assert.equal(r.items[0].buyUrl, `${ORIGIN}/products/ps5-disc#ps5buy`);
  assert.equal(PS5W.BUY_HASH, '#ps5buy');
});

test('pickBuyNow: the unbranded Buy Now first, else a Buy Now in the add-to-cart form; never a disabled one', () => {
  const unbranded = { cls: 'shopify-payment-button__button shopify-payment-button__button--unbranded lang-en', text: 'Buy Now', disabled: false, inCartForm: true };
  const branded = { cls: 'shopify-payment-button__button shopify-payment-button__button--branded', text: '', disabled: false, inCartForm: true };
  const add = { cls: 'btn add-to-cart', text: 'Add to cart', disabled: false, inCartForm: true };
  const textOnly = { cls: 'btn', text: ' Buy  now ', disabled: false, inCartForm: true };
  const outside = { cls: 'btn', text: 'Buy Now', disabled: false, inCartForm: false };
  assert.equal(PS5W.pickBuyNow([add, branded, unbranded]), 2);
  assert.equal(PS5W.pickBuyNow([add, outside, textOnly]), 2);
  assert.equal(PS5W.pickBuyNow([add, { ...unbranded, disabled: true }]), -1);
  assert.equal(PS5W.pickBuyNow([add, branded, outside]), -1);
  assert.equal(PS5W.pickBuyNow([]), -1);
});

test('shouldRestoreGuard: only a tab that was the guard, back on the guard page without the hash', () => {
  const loc = (pathname, hash = '') => ({ pathname, hash });
  assert.equal(PS5W.shouldRestoreGuard(loc('/collections/playstation'), SONY, 'guard'), true);
  assert.equal(PS5W.shouldRestoreGuard(loc('/collections/playstation', '#ps5watch'), SONY, 'guard'), false);
  assert.equal(PS5W.shouldRestoreGuard(loc('/collections/playstation'), SONY, ''), false);
  assert.equal(PS5W.shouldRestoreGuard(loc('/products/x'), SONY, 'guard'), false);
  assert.equal(PS5W.shouldRestoreGuard(loc('/collections/playstation', '#other'), SONY, 'guard'), false);
  assert.equal(PS5W.shouldRestoreGuard(loc('/th/p'), PS5W.STORES.banana, 'guard'), false, 'guard stores only');
});

test('parseAccount: a display name means in; 401/403 or no name means out; anything else is unknown', () => {
  assert.deepEqual(PS5W.parseAccount({ displayName: 'P' }, null), { state: 'in' });
  assert.equal(PS5W.parseAccount({ displayName: '' }, null).state, 'out');
  assert.equal(PS5W.parseAccount({}, null).state, 'out');
  assert.equal(PS5W.parseAccount(null, { statusCode: 401 }).state, 'out');
  assert.equal(PS5W.parseAccount(null, { status: 403 }).state, 'out');
  const u = PS5W.parseAccount(null, new Error('boom'));
  assert.equal(u.state, 'unknown');
  assert.match(u.why, /boom/);
});

test('combineLogin: the shop says in but the account is out = out (stale); unknown account keeps the shop answer', () => {
  assert.deepEqual(PS5W.combineLogin({ state: 'in' }, { state: 'out' }), { state: 'out', stale: true, why: 'Sony account (MySony) login expired' });
  assert.deepEqual(PS5W.combineLogin({ state: 'in' }, { state: 'in' }), { state: 'in' });
  assert.deepEqual(PS5W.combineLogin({ state: 'in' }, { state: 'unknown', why: 'x' }), { state: 'in' });
  assert.deepEqual(PS5W.combineLogin({ state: 'out' }, { state: 'in' }), { state: 'out' });
  assert.deepEqual(PS5W.combineLogin({ state: 'unknown', why: 'HTTP 429' }, null), { state: 'unknown', why: 'HTTP 429' });
});

test('runGuard: a stale account login pings "log out and log in again" and shows it in the box', async () => {
  const env = fakeEnv();
  env.checkAccount = async () => { env.calls.account += 1; return { state: 'in' }; };
  await PS5W.runGuard(env, SONY);
  assert.equal(env.calls.account, 1);
  assert.equal(lastView(env).login, 'in');
  env.checkAccount = async () => ({ state: 'out' });
  env.state.now += 60 * 60000;
  const r = await PS5W.runGuard(env, SONY);
  assert.equal(r.reload, false);
  assert.equal(env.calls.post.length, 1);
  assert.match(env.calls.post[0].content, /Sony account login expired/);
  assert.match(env.calls.post[0].content, /Log out of Sony Store and log in again now/);
  const v = lastView(env);
  assert.equal(v.login, 'out');
  assert.equal(v.stale, true);
  assert.match(PS5W.renderGuardBox(v), /account login expired/i);
});

test('runGuard: no account check when the shop page already says logged out, or when the env has none', async () => {
  const env = fakeEnv();
  env.page = () => ({ status: 200, text: OUT_PAGE });
  env.checkAccount = async () => { env.calls.account += 1; return { state: 'in' }; };
  await PS5W.runGuard(env, SONY);
  assert.equal(env.calls.account, 0);
  assert.equal(lastView(env).login, 'out');
  assert.doesNotMatch(env.calls.post[0].content, /account login expired/);
  const plain = fakeEnv();
  await PS5W.runGuard(plain, SONY);
  assert.equal(lastView(plain).login, 'in');
});

test('runGuard: a throwing account check counts as unknown and keeps the shop answer', async () => {
  const env = fakeEnv();
  env.checkAccount = async () => { throw new Error('nope'); };
  await PS5W.runGuard(env, SONY);
  assert.equal(lastView(env).login, 'in');
  assert.equal(env.calls.post.length, 0);
});

test('checkout and test messages say Buy Now is being pressed and link the #ps5buy page', () => {
  const it = { title: 'PS5 Disc', price: '17990.00', buyUrl: `${ORIGIN}/products/ps5-disc#ps5buy` };
  const c = PS5W.buildCheckoutOpen(USER, it, false).content;
  assert.match(c, /Sony checkout is opening on/);
  assert.match(c, /pressing Buy Now/);
  assert.ok(c.endsWith(`\n${ORIGIN}/products/ps5-disc#ps5buy`));
  const t = PS5W.buildTestCheckout(USER, { title: 'Game', buyUrl: `${ORIGIN}/products/g#ps5buy` }).content;
  assert.match(t, /Test: opened "Game" on/);
  assert.match(t, /presses Buy Now by itself/);
  assert.match(t, /close the checkout tab, don't pay/);
});

test('review fixes: Unauthorized is out; Buy Now must sit in the add-to-cart form', () => {
  assert.equal(PS5W.parseAccount(null, new Error('Unauthorized')).state, 'out');
  const unbrandedOutside = { cls: 'shopify-payment-button__button--unbranded', text: 'Buy Now', disabled: false, inCartForm: false };
  assert.equal(PS5W.pickBuyNow([unbrandedOutside]), -1);
});

test('review fixes: a hung account check times out as unknown and the round still finishes', async () => {
  const saved = PS5W.ACCOUNT_TIMEOUT_MS;
  PS5W.ACCOUNT_TIMEOUT_MS = 20;
  try {
    const env = fakeEnv();
    env.checkAccount = () => new Promise(() => {});
    const r = await PS5W.runGuard(env, SONY);
    assert.equal(r.reload, true);
    const v = lastView(env);
    assert.equal(v.login, 'in');
    assert.equal(v.account, 'unknown');
    assert.match(PS5W.renderGuardBox(v), /account check unavailable/i);
  } finally {
    PS5W.ACCOUNT_TIMEOUT_MS = saved;
  }
});

test('review fixes: the box says the account login is fine when it is', async () => {
  const env = fakeEnv();
  env.checkAccount = async () => ({ state: 'in' });
  await PS5W.runGuard(env, SONY);
  assert.equal(lastView(env).account, 'in');
  assert.match(PS5W.renderGuardBox(lastView(env)), /Sony account ✓/);
});

test('review fixes: after an account-expired ping, an unknown account check is not "logged in again"', async () => {
  const env = fakeEnv();
  env.checkAccount = async () => ({ state: 'in' });
  await PS5W.runGuard(env, SONY);
  env.checkAccount = async () => ({ state: 'out' });
  await PS5W.runGuard(env, SONY);
  assert.equal(env.state.items[PS5W.GUARD_KEY].stale, true);
  env.checkAccount = async () => ({ state: 'unknown', why: 'flaky' });
  const r = await PS5W.runGuard(env, SONY);
  assert.equal(r.reload, false);
  assert.equal(lastView(env).login, 'unknown');
  assert.equal(env.calls.post.length, 1, 'no "logged in again" ping');
  env.checkAccount = async () => ({ state: 'in' });
  await PS5W.runGuard(env, SONY);
  assert.match(env.calls.post[1].content, /Logged in to Sony Store again/);
});

test('review fixes: checkout ping advice matches an expired account login; wording when the tab failed', () => {
  const it = { title: 'PS5 Disc', price: '17990.00', buyUrl: `${ORIGIN}/products/ps5-disc#ps5buy` };
  const stale = PS5W.buildCheckoutOpen(USER, it, true, false, true).content;
  assert.match(stale, /log out of Sony Store and log in again/i);
  assert.doesNotMatch(stale, /log in on the checkout page/);
  const failed = PS5W.buildCheckoutOpen(USER, it, false, true).content;
  assert.doesNotMatch(failed, /pressing Buy Now/);
  assert.match(failed, /Couldn't open the tab by itself/);
});

test('review fixes: runStock passes the stale flag from the guard record', async () => {
  const env = fakeEnv({ settings: { ...GOOD, autoCheckout: true } });
  env.state.items[PS5W.GUARD_KEY] = { state: 'out', since: 1, stale: true };
  env.page = () => ({ status: 200, text: JSON.stringify({ products: [
    { title: 'PlayStation®5 Console – 1TB (CFI-2118 A01)', handle: 'ps5-disc', variants: [{ id: 9, price: '17990.00', available: true }] },
  ] }) });
  await PS5W.runStock(env, SONY);
  assert.match(env.calls.post[0].content, /log out of Sony Store and log in again/i);
});
