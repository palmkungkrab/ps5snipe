'use strict';
// Sony Store login guard: keeps a Sony Store tab reloading so the login stays fresh, and pings Discord when
// Sony logs Palm out (2026-11-30: frequent logouts meant he could not add to cart during a drop).
const test = require('node:test');
const assert = require('node:assert/strict');
const PS5W = require('../ps5watch.user.js');

const USER = '123456789012345678';
const GOOD_SETTINGS = { webhook: 'https://discord.com/api/webhooks/1/x-y', userId: USER, hcKey: 'abcdefgh12' };
const SONY = PS5W.STORES.sony;
const MIN = 60000;
// The theme's own settings script, as served on 2026-11-30 (logged out). Logged in is assumed to fill Boolean(...).
const page = (inside) => `<html><script>window.theme = { locale: "en", isLoggedIn: Boolean(${inside}), shopUrl: "https:\\/\\/store.sony.co.th" };</script></html>`;
const OUT_PAGE = page('');
const IN_PAGE = page('7345678901');

function fakeEnv(over = {}) {
  const calls = { fetch: [], post: [], ping: [], render: [], setItems: [], reload: 0 };
  const state = { items: {}, settings: GOOD_SETTINGS, postOk: true, now: 1700000000000, ...over };
  const env = {
    calls,
    state,
    page: () => ({ status: 200, text: IN_PAGE }),
    fetchText: async (url) => { calls.fetch.push(url); return env.page(url); },
    sleep: async () => {},
    now: () => state.now,
    random: () => 0.5,
    getItems: (slug) => state.items[slug],
    setItems: (slug, items) => { calls.setItems.push([slug, items]); state.items[slug] = items; },
    getFlags: () => ({}),
    setFlags: () => {},
    settings: () => state.settings,
    postDiscord: async (payload) => { calls.post.push(payload); return state.postOk; },
    pingHealthchecks: async (slug) => { calls.ping.push(slug); return true; },
    reload: () => { calls.reload += 1; },
    render: (view) => { calls.render.push(view); },
  };
  return env;
}
const lastView = (env) => env.calls.render[env.calls.render.length - 1];

test('store table: Sony is a guard store on store.sony.co.th', () => {
  assert.equal(PS5W.storeForHost('store.sony.co.th'), SONY);
  assert.equal(SONY.guard, true);
  assert.equal(PS5W.watchUrl(SONY), 'https://store.sony.co.th/collections/playstation#ps5watch');
});

test('parseSonyLogin: logged out, logged in, and anything it cannot read', () => {
  assert.deepEqual(PS5W.parseSonyLogin(200, OUT_PAGE), { state: 'out' });
  assert.deepEqual(PS5W.parseSonyLogin(200, page(' ')), { state: 'out' });
  assert.deepEqual(PS5W.parseSonyLogin(200, page('false')), { state: 'out' });
  assert.deepEqual(PS5W.parseSonyLogin(200, page('null')), { state: 'out' });
  assert.deepEqual(PS5W.parseSonyLogin(200, IN_PAGE), { state: 'in' });
  assert.deepEqual(PS5W.parseSonyLogin(200, page('true')), { state: 'in' });
  // Shopify's own analytics meta carries the customer ID when logged in.
  assert.deepEqual(PS5W.parseSonyLogin(200, '<script>var meta = {"page":{"customerId":7345678901}};</script>'), { state: 'in' });
  assert.deepEqual(PS5W.parseSonyLogin(429, OUT_PAGE), { state: 'unknown', why: 'HTTP 429' });
  assert.deepEqual(PS5W.parseSonyLogin(200, '<html>Access Denied</html>'), { state: 'unknown', why: 'no login marker on the page' });
});

test('guardStep: first look, staying in, logging out, coming back', () => {
  const t0 = 1700000000000;
  assert.deepEqual(PS5W.guardStep(null, { state: 'in' }, t0), { record: { state: 'in', since: t0 }, alert: null, inForMs: null });
  assert.deepEqual(PS5W.guardStep({ state: 'in', since: t0 }, { state: 'in' }, t0 + 10 * MIN),
    { record: { state: 'in', since: t0 }, alert: null, inForMs: null });
  assert.deepEqual(PS5W.guardStep({ state: 'in', since: t0 }, { state: 'out' }, t0 + 133 * MIN),
    { record: { state: 'out', since: t0 + 133 * MIN }, alert: 'out', inForMs: 133 * MIN });
  // Out on the very first look still pings (the guard was started while logged out), but has no duration.
  assert.deepEqual(PS5W.guardStep(null, { state: 'out' }, t0), { record: { state: 'out', since: t0 }, alert: 'out', inForMs: null });
  assert.deepEqual(PS5W.guardStep({ state: 'out', since: t0 }, { state: 'out' }, t0 + MIN),
    { record: { state: 'out', since: t0 }, alert: null, inForMs: null });
  assert.deepEqual(PS5W.guardStep({ state: 'out', since: t0 }, { state: 'in' }, t0 + 5 * MIN),
    { record: { state: 'in', since: t0 + 5 * MIN }, alert: 'backIn', inForMs: null });
  // Can't read the page: keep what we knew, never ping.
  assert.deepEqual(PS5W.guardStep({ state: 'in', since: t0 }, { state: 'unknown', why: 'HTTP 429' }, t0 + MIN),
    { record: { state: 'in', since: t0 }, alert: null, inForMs: null });
  assert.deepEqual(PS5W.guardStep(null, { state: 'unknown', why: 'x' }, t0), { record: null, alert: null, inForMs: null });
  // Junk in storage counts as no record.
  assert.deepEqual(PS5W.guardStep({}, { state: 'in' }, t0), { record: { state: 'in', since: t0 }, alert: null, inForMs: null });
});

test('durations read like a person wrote them', () => {
  assert.equal(PS5W.duration(20 * 1000), 'under a minute');
  assert.equal(PS5W.duration(45 * MIN), '45 min');
  assert.equal(PS5W.duration(133 * MIN), '2 h 13 min');
  assert.equal(PS5W.duration(120 * MIN), '2 h 0 min');
});

test('logged-out message mentions Palm, says how long the login lasted, and links the store', () => {
  const p = PS5W.buildLoggedOut(USER, 133 * MIN);
  assert.match(p.content, new RegExp(`^<@${USER}> 🔑 \\*\\*Sony Store logged you out\\*\\* 💻 laptop\\n`));
  assert.match(p.content, /You were logged in for 2 h 13 min\./);
  assert.match(p.content, /https:\/\/store\.sony\.co\.th\/collections\/playstation/);
  assert.deepEqual(p.allowed_mentions, { users: [USER] });
  assert.doesNotMatch(PS5W.buildLoggedOut(USER, null).content, /logged in for/);
  const back = PS5W.buildLoggedInAgain();
  assert.equal(back.content, '✅ Logged in to Sony Store again 💻 laptop');
  assert.deepEqual(back.allowed_mentions, { parse: [] });
});

test('runGuard logged in: no post, record saved, reload in about 10 minutes', async () => {
  const env = fakeEnv();
  const r = await PS5W.runGuard(env, SONY);
  assert.deepEqual(env.calls.fetch, ['https://store.sony.co.th/collections/playstation']);
  assert.equal(env.calls.post.length, 0);
  assert.equal(env.calls.ping.length, 0); // no Healthchecks check for the guard
  assert.deepEqual(env.state.items['sony-login'], { state: 'in', since: env.state.now });
  assert.equal(r.reload, true);
  assert.ok(r.delayMs >= 9 * MIN && r.delayMs <= 11 * MIN, `delay ${r.delayMs}`);
  const v = lastView(env);
  assert.equal(v.guard, true);
  assert.equal(v.login, 'in');
  assert.equal(v.mode, 'ok');
  assert.equal(v.since, env.state.now);
});

test('runGuard logged out after being in: one ping, recheck every minute without reloading', async () => {
  const env = fakeEnv();
  env.state.items['sony-login'] = { state: 'in', since: env.state.now - 133 * MIN };
  env.page = () => ({ status: 200, text: OUT_PAGE });
  const r = await PS5W.runGuard(env, SONY);
  assert.equal(env.calls.post.length, 1);
  assert.match(env.calls.post[0].content, /logged in for 2 h 13 min/);
  assert.deepEqual(r, { delayMs: MIN, reload: false });
  assert.equal(lastView(env).mode, 'warn');
  assert.equal(lastView(env).login, 'out');
  await PS5W.runGuard(env, SONY); // still out: no second ping
  assert.equal(env.calls.post.length, 1);
});

test('runGuard back in: quiet message, reload cycle again', async () => {
  const env = fakeEnv();
  env.state.items['sony-login'] = { state: 'out', since: env.state.now - 5 * MIN };
  const r = await PS5W.runGuard(env, SONY);
  assert.equal(env.calls.post.length, 1);
  assert.equal(env.calls.post[0].content, PS5W.buildLoggedInAgain().content);
  assert.equal(r.reload, true);
});

test('runGuard cannot read the page: no ping, warn box with the reason, recheck in a minute', async () => {
  const env = fakeEnv();
  env.state.items['sony-login'] = { state: 'in', since: env.state.now - MIN };
  env.page = () => ({ status: 429, text: '' });
  const r = await PS5W.runGuard(env, SONY);
  assert.equal(env.calls.post.length, 0);
  assert.deepEqual(r, { delayMs: MIN, reload: false });
  assert.equal(lastView(env).login, 'unknown');
  assert.equal(lastView(env).why, 'HTTP 429');
  assert.deepEqual(env.state.items['sony-login'], { state: 'in', since: env.state.now - MIN });
});

test('runGuard network error: warn box, recheck in a minute, the loop survives', async () => {
  const env = fakeEnv();
  env.fetchText = async () => { throw new Error('offline'); };
  const r = await PS5W.runGuard(env, SONY);
  assert.deepEqual(r, { delayMs: MIN, reload: false });
  assert.equal(lastView(env).login, 'unknown');
  assert.match(lastView(env).why, /network error: offline/);
});

test('runGuard without usable settings shows the setup box and stops', async () => {
  const env = fakeEnv({ settings: {} });
  assert.equal(await PS5W.runGuard(env, SONY), null);
  assert.equal(lastView(env).mode, 'setup');
});

test('guard box, tab title and pill for each login state', () => {
  const base = { guard: true, storeName: SONY.name, lastCheck: 1700000000000, since: 1700000000000, discordOk: true };
  const inBox = PS5W.renderBox({ ...base, mode: 'ok', login: 'in' });
  assert.match(inBox, /Sony login guard/);
  assert.match(inBox, /Logged in since \d\d:\d\d/);
  assert.match(inBox, /data-act="test"/);
  const outBox = PS5W.renderBox({ ...base, mode: 'warn', login: 'out' });
  assert.match(outBox, /class="st warn"/);
  assert.match(outBox, /LOGGED OUT/);
  const unk = PS5W.renderBox({ ...base, mode: 'warn', login: 'unknown', why: '<b>HTTP 429</b>' });
  assert.match(unk, /&lt;b&gt;HTTP 429&lt;\/b&gt;/);
  assert.match(PS5W.renderBox({ ...base, mode: 'ok', login: 'wait' }), /Checking your login/);
  assert.equal(PS5W.guardTitle('in'), '🟢 Sony login OK');
  assert.equal(PS5W.guardTitle('out'), '⚠️ Logged out · Sony Store');
  assert.equal(PS5W.guardTitle('unknown'), '⚠️ Sony login ?');
  assert.equal(PS5W.pillText({ ...base, mode: 'warn', login: 'out' }), '⚠️ Logged out · Sony');
  assert.match(PS5W.pillText({ ...base, mode: 'ok', login: 'in' }), /^🟢 Sony login · \d\d:\d\d$/);
});
