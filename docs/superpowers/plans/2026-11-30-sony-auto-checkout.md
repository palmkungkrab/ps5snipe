# Sony Auto-Checkout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the switch is on, the Sony login guard tab checks Sony stock about every 20 s. On a console drop it
opens checkout in a new tab and pings Discord.

**Architecture:** Pure, Node-tested core functions go in a new "sony auto-checkout" section of
`userscript/ps5watch.user.js`, placed after the "sony login guard" section. That covers:
- feed parse
- model rank
- the once-per-drop and back-off step
- messages
- `runStock`
- `runTestCheckout`

The browser layer in `bootstrap()` adds `GM_openInTab`, a blob-Worker ticker (hidden tabs throttle main-thread
timers to about one a minute), a second loop beside the guard loop, a checkbox and a "Test checkout" button.

**Tech Stack:** Tampermonkey userscript (plain JS). Tests use `node --test`, run from `userscript/`.

**Spec:** `docs/superpowers/specs/2026-11-30-sony-auto-checkout-design.md`

## Global Constraints

- Feeds: `/collections/playstation/products.json?limit=250&page=1` and `/collections/console/products.json?limit=250&page=1`,
  requested with `{ headers: { Accept: 'application/json' } }`. Cookies stay on, as the default.
- Stock interval: 20 s ± 2 s. Back-off: 1 failure → 120 s; 2 or more → 300 s. "Paused" ping when failures reach 2;
  "working again" ping on the first good check after that.
- A console counts when `PS5W.isConsole(title)` is true and it has a variant with `available === true` and `Number(price) > 0`.
- Model rank: Disc 0, Digital 1, Pro 2, other 3. Classify in this order:
  - Pro: `/\bpro\b/i` or `/cfi-7\d{3}/i`.
  - Digital: `/digital/i`, `/cfi-\d{4}\s*b\d{2}/i`, or a handle matching `/(^|-)de(-|$)/`.
  - Disc: `/\bdisc\b/i`, `/cfi-\d{4}\s*a\d{2}/i`, or a handle containing `disc`.
  - Otherwise: other.
  - Ties keep feed order.
- Checkout URL: `https://store.sony.co.th/cart/<variantId>:1`.
- Once per drop: open nothing while any already-opened variant is still in stock. A variant missing from a good
  check is dropped from the record. Failed checks leave the record unchanged.
- Switch: setting `autoCheckout` (boolean, default false). The label is exactly
  `Open Sony checkout by itself on a drop (this computer)`.
- Never pay, fill, or click anything on the checkout page.
- `@version 1.4.0`; add `@grant GM_openInTab`.

## Review Focus

1. A drop seen again after the guard's 10-minute reload must not open a second checkout. State lives in GM storage
   under `items:sony-stock`, and a test runs `stockStep` with the stored record.
2. A feed that answers 200 with an HTML challenge page is a failure, not "0 consoles". Tested in Task 1.
3. Only games or accessories in stock: nothing opens. Tested in Task 1.
4. Switch off: `runStock` makes no request at all. Tested in Task 2.
5. A corrupted stored record (string, array, null) is treated as empty and never throws. Tested in Task 1.

---

### Task 1: Pure stock core (settings field, feed parse, model rank, step, messages)

**Files:**
- Modify: `userscript/ps5watch.user.js`
  - In `cleanSettings`, add `autoCheckout`.
  - Add the new section "sony auto-checkout" after `PS5W.runGuard`.
- Create: `userscript/test/sony-stock.test.js`
- Modify: `userscript/test/messages.test.js`. The `cleanSettings` expected object gains `autoCheckout: false`.

**Interfaces (Produces):**
- Constants:
  - `PS5W.STOCK_MS = 20000`
  - `PS5W.STOCK_JITTER_MS = 2000`
  - `PS5W.STOCK_FAIL1_MS = 120000`
  - `PS5W.STOCK_FAIL_MS = 300000`
  - `PS5W.STOCK_KEY = 'sony-stock'`
  - `PS5W.SONY_FEEDS`, holding the two paths above
- `cleanSettings(raw).settings.autoCheckout`: `true` only when `raw.autoCheckout === true`. It is never an error.
- `PS5W.sonyModel(title: string, handle: string) -> 'disc'|'digital'|'pro'|'other'`
- `PS5W.parseSonyFeed(status: number, text: string, origin: string)` returns
  `{ ok:false, why }` or `{ ok:true, items: Item[] }`, where:
  - `Item = { variantId: string, title, handle, price: string, console: boolean, model, url, buyUrl }`.
  - There is one item per product, using its first buyable variant. Products with no buyable variant are left out.
  - `url` is `${origin}/products/${handle}`.
- `PS5W.pickConsole(items: Item[]) -> Item|null`: the lowest-rank `console` item. Ties keep feed order.
- `PS5W.stockStep(prev, result, now)` returns `{ record: { opened: {[variantId]: number}, fails: number }, open: Item|null, alert: 'paused'|'resumed'|null }`.
  - `result` is `{ ok:true, items }` or `{ ok:false, why }`.
- `PS5W.stockDelay(fails: number, random: number) -> number`
- `PS5W.buildCheckoutOpen(userId, item, loggedOut: boolean)`
- `PS5W.buildStockPaused(userId, why)`
- `PS5W.buildStockResumed()`
- `PS5W.buildTestCheckout(userId, item)`
- All four builders return Discord payloads. The exact copy:
  - Checkout open: `<@id> 🛒 **Sony checkout is open on ${PS5W.LABEL}**: go pay now, it isn't yours until you pay.\n${title} · ฿${price}`
    - When `loggedOut` is true, add `\nYou look logged out: log in on the checkout page.`
    - Then add `\n${buyUrl}`.
    - `allowed_mentions: { users: [id] }`.
  - Paused: `<@id> ⚠️ **Sony stock check is failing on ${PS5W.LABEL}** (${why}). Auto-checkout is paused and retries every 5 min; GitHub still watches Sony.`
    - `allowed_mentions: { users: [id] }`.
  - Resumed: `✅ Sony stock check is working again on ${PS5W.LABEL}. Auto-checkout is back on.`
    - `allowed_mentions: { parse: [] }`.
  - Test: `<@id> 🧪 **Test: Sony checkout opened on ${PS5W.LABEL}** for "${title}". It is not a console: close that tab, don't pay.`
    - `allowed_mentions: { users: [id] }`.

- [ ] **Step 1: Write failing tests in `userscript/test/sony-stock.test.js`**
  - Build feeds with a helper `feed(products)` → `JSON.stringify({ products })`.
  - Build products with `prod(title, handle, variants)`.
  - Required tests:
  - `sonyModel`:
    - `('PlayStation®5 Console – 1TB (CFI-2118 A01)','ps5-console-e-disc-edition')` → `disc`
    - `('PS5 Digital Console (Slim) – Two DualSense Bundle [825GB] (ASIA-00498)','ps5-e-chassis-de-console-2nd-dualsense-bundle')` → `digital`
    - `('PlayStation®5 Pro Console (CFI-7018 B01)','ps5-pro')` → `pro`. Pro wins over the B01 code.
    - `('PlayStation®5 Console','ps5-console')` → `other`
  - `parseSonyFeed`:
    - 429 → `{ ok:false, why:'HTTP 429' }`
    - 200 with `<html>` → `ok:false`, with a `why` starting `not JSON`
    - 200 with `{}` (no `products` array) → `ok:false`
    - A mixed feed (in-stock disc console, sold-out digital console, in-stock game "PlayStation®5 God of War™ Ragnarök (ECAS-00026E)", console variant at price "0.00") gives exactly two items:
      - the disc console, with `console:true`, `buyUrl` `https://store.sony.co.th/cart/<id>:1` and `price` as served
      - the game, with `console:false`
  - `pickConsole`: [pro, digital, disc] → disc. [other, pro] → pro. Only games → `null`.
  - `stockStep`:
    - A first drop opens the best console and records `opened[id] = now`.
    - The same items again (also with `prev` read back from storage, simulating a reload) → `open:null`.
    - A second console appearing while the first is still in stock → `open:null`.
    - A good check without the opened id drops it; the next drop opens again.
    - A failure keeps `opened` and increments `fails`. `alert` is `'paused'` exactly when `fails` becomes 2, and `null` at 3.
    - A good check after `fails >= 2` → `alert:'resumed'` and `fails: 0`. After `fails === 1` → `alert:null`.
    - `prev` as `'x'`, `[]`, `null` or `{opened:'x'}` → treated as empty, no throw.
  - `stockDelay`:
    - `(0, 0)` → 18000
    - `(0, 0.999)` → ≤ 22000
    - `(1, 0.5)` → 120000
    - `(5, 0.5)` → 300000
  - Messages:
    - Checkout open contains the label, the title, `฿`, the buyUrl, and the logged-out line only when `loggedOut` is true.
    - The paused and resumed `allowed_mentions` are as listed above.
  - `cleanSettings({...good, autoCheckout: true}).settings.autoCheckout === true`; `'on'` → `false`; missing → `false`.

- [ ] **Step 2: Run the tests and check that they fail**
  - Run: `cd userscript && node --test`
  - Expected: the new tests FAIL (functions not defined). `messages.test.js` fails on `autoCheckout`.

- [ ] **Step 3: Implement the Interfaces above in `ps5watch.user.js`**
  - `parseSonyFeed` uses `PS5W.isConsole`.
  - `stockStep` follows the once-per-drop rule in Global Constraints.
  - `stockDelay(0, r)` is `STOCK_MS - STOCK_JITTER_MS + Math.floor(r * 2 * STOCK_JITTER_MS)`.

- [ ] **Step 4: Run all tests and check that they pass**
  - Run: `cd userscript && node --test`
  - Expected: all pass, 0 fail.

- [ ] **Step 5: Commit**
  - `git add userscript/ps5watch.user.js userscript/test/sony-stock.test.js userscript/test/messages.test.js`
  - `git commit -m "feat(userscript): Sony stock parse, model order and once-per-drop step for auto-checkout"`

### Task 2: Stock rounds and the guard box

**Files:**
- Modify: `userscript/ps5watch.user.js`. This adds `runStock` and `runTestCheckout` to the auto-checkout section, and changes:
  - `runGuard`: its `show` view gains `stock: mem.stock || null`
  - `guardTitle`
  - `guardStatus`
  - `renderGuardBox`
  - `pillText`, in its guard branch
- Modify: `userscript/test/sony-stock.test.js`, adding round tests. The fake env is copied from `sony.test.js` plus
  `openTab: (url) => calls.open.push(url)` and `slowTimer: false`.

**Interfaces:**
- Consumes: everything from Task 1, plus the existing `fetchPage`, `memoryOf`, `show`, `settled`, `PS5W.GUARD_KEY`
  and `env.getItems`/`setItems`/`postDiscord`/`settings`/`random`/`now`.
- Produces:
  - `PS5W.runStock(env, store) -> Promise<{ delayMs: number, off?: true }>`
    - **Switch off or settings invalid:**
      - no request at all;
      - `mem.stock = null`;
      - returns `{ delayMs: STOCK_MS, off: true }`.
    - **Otherwise:**
      - Fetches each `SONY_FEEDS` path in order, from `https://${store.host}`, with the Accept header. The first failure becomes `{ok:false, why}`. A network error becomes the why `network error: <msg>`.
      - Merges the items by `variantId`.
      - Runs `stockStep` and stores the record with `env.setItems(STOCK_KEY, record)`.
      - When `open` is set:
        - calls `env.openTab(item.buyUrl)`;
        - posts `buildCheckoutOpen`, where `loggedOut` = stored `GUARD_KEY` record `state === 'out'`.
      - Posts paused or resumed alerts.
      - Sets `mem.stock = { lastCheck, failing: fails > 0, why, openedAt, openedTitle, slowTimer: env.slowTimer === true }`. `openedAt` and `openedTitle` carry over from earlier rounds.
      - Re-renders `{ ...mem.view, stock: mem.stock, discordOk: mem.discordOk }` when `mem.view && mem.view.guard`.
      - Returns `{ delayMs: stockDelay(fails, env.random()) }`.
  - `PS5W.runTestCheckout(env, store) -> Promise<boolean>`
    - Fetches the first feed only.
    - Takes the first `console:false` item, calls `env.openTab(item.buyUrl)`, and posts `buildTestCheckout`.
    - Returns `false` when the switch is off, the settings are invalid, the feed fails, or there are no non-console items. Nothing opens in that case.
  - `PS5W.guardTitle(login, stock)`:
    - `stock && stock.openedAt` → `'🛒 CHECKOUT OPEN · Sony'`
    - otherwise unchanged
  - Guard box lines, appended under the login line:
    - opened: `🛒 Checkout opened for <title> at HH:MM:SS. Go pay in the new tab.` (class `st stock`)
    - failing: `🛒 Auto-checkout paused: stock check failing (<why>). Retrying in a few min.` (class `st warn`)
    - on: `🛒 Auto-checkout on · stock checked HH:MM:SS`, plus ` (slow timer)` when `slowTimer` is true
    - `view.stock` null: no line
  - The footer gains `<button class="b" data-act="testcheckout">Test checkout</button>`, shown only when `view.stock` is set.
  - `PS5W.pillText(view)`, guard branch: `view.stock && view.stock.openedAt` → `'🛒 CHECKOUT OPEN · Sony'`, checked first.

- [ ] **Step 1: Write failing tests**
  - `runStock`:
    - Switch off: zero fetches and zero posts; returns `off:true`.
    - Drop:
      - opens the disc `buyUrl` once and posts one checkout message;
      - a second round with the same feed opens nothing;
      - the stored record survives into a fresh env built on the same `state.items`, which simulates the guard reload, and opens nothing.
    - Logged out: with stored `sony-login` `{state:'out'}`, the message has the logged-out line.
    - 429 twice: the first round gives `delayMs` 120000 and no post. The second gives 300000 and one paused post. A good round after that gives one resumed post.
    - Network error (`fetchText` throws) counts as a failure.
  - `runTestCheckout` opens the game's `buyUrl` and posts the test message. It returns false and opens nothing when the switch is off.
  - Render tests:
    - `renderGuardBox` with each stock state contains the line text, and the Test checkout button only when `stock` is set.
    - `guardTitle('in', {openedAt: 1})` is the checkout title.

- [ ] **Step 2: Run the tests and check that they fail**
  - Run: `cd userscript && node --test`
  - Expected: the new tests FAIL.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run all tests and check that they pass**
  - Run: `cd userscript && node --test`
  - Expected: all pass. The existing `sony.test.js` still passes, since `guardTitle` with one argument is unchanged.

- [ ] **Step 5: Commit**
  - `git commit -m "feat(userscript): Sony stock round opens checkout once per drop and shows it in the guard box"`

### Task 3: Browser wiring, switch, docs, version

**Files:**
- Modify: `userscript/ps5watch.user.js`:
  - metadata
  - `BOX_CSS` (checkbox sizing)
  - setup form in `renderBox`
  - `bootstrap()`
- Modify: `userscript/test/meta.test.js`
- Modify: `userscript/README.md` (new section "Sony auto-checkout (main PC)") and `README.md` (one line under the
  Sony row or "Who watches what").

**Interfaces:**
- Consumes: `PS5W.runStock`, `PS5W.runTestCheckout`, `PS5W.guardTitle(login, stock)`, `cleanSettings().settings.autoCheckout`.
- Produces (browser only):
  - `env.openTab(url)` = `GM_openInTab(url, { active: true, insert: true, setParent: true })`.
  - `env.slowTimer`.
  - A ticker:
    - a blob `Worker` whose `onmessage` runs `setTimeout(() => postMessage(id), ms)`;
    - `after(ms, fn)` maps ids to callbacks;
    - if the worker can't be created or throws, it falls back to `setTimeout` and sets `slowTimer = true`.

- [ ] **Step 1: Write failing meta tests**
  - Add to `meta.test.js`:
    - `has('@grant GM_openInTab')`.
    - `@version` is `1.4.0`.
    - The text matches `/store\.guard\) startStock\(\)/` or an equivalent, so that `start()` starts the stock loop for the guard store.
    - `document.title = view.guard ? PS5W.guardTitle(view.login, view.stock)`. Update the existing guard-wiring regex to match.
    - The setup form contains `name="autoCheckout"` and the exact label text.
    - `saveForm` passes `autoCheckout:` from the checkbox's `.checked`.
    - The click handler handles `testcheckout`, calling `PS5W.runTestCheckout(env, store)`.

- [ ] **Step 2: Run the tests and check that they fail**
  - Run: `cd userscript && node --test`
  - Expected: the meta tests FAIL.

- [ ] **Step 3: Implement**
  - Metadata:
    - `@version 1.4.0`.
    - `@grant GM_openInTab`.
    - Add `, and can open Sony checkout by itself on a drop` to `@description`.
    - `/* global ... */` gains `GM_openInTab`.
  - Setup form: after the device input, add:

    ```
    <label class="chk"><input type="checkbox" name="autoCheckout"${s.autoCheckout ? ' checked' : ''}> Open Sony checkout by itself on a drop (this computer)</label>
    ```

    In `BOX_CSS`, give `.chk input` `width:auto`.
  - `saveForm`: add `autoCheckout: checkbox.checked`.
  - Stock loop in `bootstrap()`:
    - A `stockRunning` flag and `function startStock()`. It does nothing when the flag is already set or the store is not the guard store. Otherwise it sets the flag and runs `after(3000, stockTick)`.
    - `stockTick`:
      - stops (clears the flag) when `!holding || left`;
      - otherwise runs `r = await PS5W.runStock(env, store)`, catching errors as `{ delayMs: PS5W.STOCK_MS }`;
      - then runs `after(r.delayMs, stockTick)`.
    - `start()` calls `if (store.guard) startStock()`.
    - The switch is read on every tick, so turning it on with Save takes effect within about 20 s, with no reload.
  - Click handler: `else if (act === 'testcheckout') PS5W.runTestCheckout(env, store);`.
  - Docs, in `userscript/README.md`:
    - what it does;
    - turn it on only on the main PC;
    - checkout isn't reserved until you pay;
    - Test checkout opens checkout for a game: close the tab, don't pay;
    - the paused and working-again pings.
  - Docs, `README.md`: one line.

- [ ] **Step 4: Run all tests and check that they pass**
  - Run: `cd userscript && node --test`, then `cd .. && .venv/Scripts/python -m pytest -q`.
  - Expected: all pass.

- [ ] **Step 5: Commit**
  - `git commit -m "feat(userscript): Sony auto-checkout switch, worker timer and Test checkout button (1.4.0)"`

### After the tasks: live check on the main PC (Palm, guided)
1. Push. Tampermonkey on the main PC updates to 1.4.0: Dashboard → Check for updates, or reinstall from the raw URL.
2. In the guard tab: Settings → tick the switch → Save. Within ~20 s the box shows `🛒 Auto-checkout on · stock checked …`,
   without `(slow timer)`.
3. Press Test checkout. A new tab opens Sony checkout for a game, and Discord gets the 🧪 ping. Close that tab.
4. Leave the switch off on the laptop.
