'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'ps5watch.user.js');
const text = fs.readFileSync(FILE, 'utf8');
const RAW = 'https://raw.githubusercontent.com/palmkungkrab/ps5snipe/main/userscript/ps5watch.user.js';

function metaLines() {
  const m = text.match(/\/\/ ==UserScript==\r?\n([\s\S]*?)\/\/ ==\/UserScript==/);
  assert.ok(m, 'metadata block present');
  return m[1].split(/\r?\n/).map((l) => l.replace(/^\/\/\s?/, '').replace(/\s+/g, ' ').trim());
}

test('metadata block has the required lines', () => {
  const lines = metaLines();
  const has = (s) => assert.ok(lines.includes(s), `missing: ${s}`);
  has('@name PS5 watch (laptop)');
  has('@namespace https://github.com/palmkungkrab/ps5snipe');
  assert.ok(lines.some((l) => /^@version \d+\.\d+\.\d+$/.test(l)), 'semver @version');
  has('@match https://www.powerbuy.co.th/*');
  has('@match https://www.bnn.in.th/*');
  has('@match https://www.jib.co.th/*');
  has('@match https://www.dotlife.store/*');
  has('@match https://www.makro.pro/*');
  has('@match https://store.sony.co.th/*');
  has('@grant GM_getValue');
  has('@grant GM_setValue');
  has('@grant GM_xmlhttpRequest');
  has('@grant GM_openInTab');
  has('@grant unsafeWindow');
  has('@connect discord.com');
  has('@connect discordapp.com');
  has('@connect hc-ping.com');
  has('@run-at document-idle');
  has('@noframes');
  has('@updateURL ' + RAW);
  has('@downloadURL ' + RAW);
});

test('no secrets in the file', () => {
  assert.doesNotMatch(text, /discord(app)?\.com\/api\/webhooks\/\d+\//);
  assert.doesNotMatch(text, /hc-ping\.com\/[A-Za-z0-9_-]{8,}/);
});

test('status box shadow root is closed and never read back (settings form holds the webhook)', () => {
  const attaches = text.match(/attachShadow\([^)]*\)/g) || [];
  assert.deepEqual(attaches, ["attachShadow({ mode: 'closed' })"]);
  assert.doesNotMatch(text, /\.shadowRoot\b/);
});

test('non-watcher pills are passive, so they never cover a checkout button', () => {
  assert.match(text, /const pill = \(text\) => paint\(PS5W\.renderBox\(\{[^}]*passive: true[^}]*\}\)\);/);
  const pillCalls = text.match(/\bpill\((?:'[^']*'|busyText)\)/g) || [];
  assert.ok(pillCalls.length >= 2, 'already-watching pills go through pill()');
  assert.match(text, /const showOtherPill = \(\) => pill\(/);
});

test('store table', () => {
  const PS5W = require('../ps5watch.user.js');
  assert.equal(PS5W.storeForHost('www.powerbuy.co.th').name, 'Powerbuy');
  assert.equal(PS5W.storeForHost('example.com'), null);
  assert.equal(PS5W.watchUrl(PS5W.STORES.banana), 'https://www.bnn.in.th/th/p?q=playstation%205#ps5watch');
  assert.equal(PS5W.STORES.jib.hcSlug, 'jib');
  assert.equal(PS5W.STORES.banana.hcSlug, 'banana-it');
  assert.equal(PS5W.storeForHost('www.dotlife.store').name, 'Dotlife');
  assert.equal(PS5W.STORES.dotlife.hcSlug, 'dotlife');
  // With page=1 already there the PWA leaves the URL alone; without it, it adds page=1 and drops #ps5watch
  // (seen live 2026-11-27), and the tab would never watch.
  assert.equal(PS5W.watchUrl(PS5W.STORES.dotlife), 'https://www.dotlife.store/digital-lifestyle/gaming-toy/gaming-console.html?brand%5Bfilter%5D=SONY%2C481&page=1#ps5watch');
});

test('page fetch: a per-request init overrides the defaults (the Dotlife feed must not send cookies)', () => {
  assert.match(text, /fetch\(url, \{ cache: 'no-store', credentials: 'include', signal: AbortSignal\.timeout\(30000\), \.\.\.init \}\)/);
});

test('the Sony tab runs the login guard, reloads only when its round asks, and waits for Sony scripts first', () => {
  assert.match(text, /store\.guard \? await PS5W\.runGuard\(env, store\) : await PS5W\.runCheck\(env, store\)/);
  assert.match(text, /if \(r\.reload\) loopTimer = setTimeout\(\(\) => env\.reload\(\), r\.delayMs\);/);
  assert.match(text, /store\.guard \? PS5W\.GUARD_SETTLE_MS : PS5W\.firstDelayMs\(/);
  assert.match(text, /document\.title = view\.guard \? PS5W\.guardTitle\(view\.login, view\.stock\) : PS5W\.tabTitle\(view\.mode, store\.name\);/);
});

test('the browser sets the ping label from this browser\'s settings, on start and on save', () => {
  const sets = text.match(/PS5W\.LABEL = PS5W\.labelFor\(/g) || [];
  assert.ok(sets.length >= 2, 'label set at start and after Save');
  assert.match(text, /device: value\('device'\)/);
});

test('Sony auto-checkout is wired: version, grant, stock loop, switch, worker timer, test button', () => {
  assert.ok(metaLines().includes('@version 1.5.0'));
  assert.match(text, /\/\* global [^*]*GM_openInTab/);
  assert.match(text, /GM_openInTab\(url, \{ active: true, insert: true, setParent: true \}\)/);
  assert.match(text, /if \(store\.guard\) startStock\(\);/);
  assert.match(text, /PS5W\.runStock\(env, store\)/);
  assert.match(text, /!holding \|\| left/);
  assert.match(text, /name="autoCheckout"/);
  assert.ok(text.includes('Open Sony checkout by itself on a drop (this computer)'));
  assert.match(text, /autoCheckout: [^,}]*\.checked/);
  assert.match(text, /act === 'testcheckout'\) Promise\.resolve\(PS5W\.runTestCheckout\(env, store\)\)\.catch\(\(\) => \{\}\)/);
  assert.match(text, /new Blob\(/);
  assert.match(text, /slowTimer/);
  assert.match(text, /\.chk input/);
});

test('the blob worker timer is created only for the guard (Sony) tab', () => {
  assert.match(text, /if \(store\.guard\) \{\s*try \{\s*const src = /);
});

test('Sony checkout goes through Buy Now; the guard checks the account login and survives the sign-in bounce', () => {
  // A product page opened with #ps5buy presses Sony's own Buy Now (switch on only), once per page.
  assert.match(text, /location\.hash === PS5W\.BUY_HASH/);
  assert.match(text, /location\.pathname\.startsWith\('\/products\/'\)/);
  assert.match(text, /PS5W\.pickBuyNow\(/);
  assert.match(text, /settings\.autoCheckout/);
  // The guard asks Sony's own display-name check, through the page's function.
  assert.match(text, /checkAccount: async \(\) =>/);
  assert.match(text, /callAPIWithGWXToken/);
  assert.match(text, /\/\* global [^*]*unsafeWindow/);
  // Sony's sign-in bounce comes back without #ps5watch: a tab that was the guard puts it back.
  assert.match(text, /PS5W\.shouldRestoreGuard\(location, store, /);
  assert.match(text, /history\.replaceState\(/);
  // The busy pill names the guard on Sony, not "PS5 watch".
  assert.match(text, /const busyText = /);
});
