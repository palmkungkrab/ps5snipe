# Sony auto-checkout on the main PC (design)

Date: 2026-11-30. Status: draft, awaiting Palm's approval.

## Why
Sony Store TH drops are gone in under ~30 s (2026-11-25, 2026-11-30). Palm is at a computer when pings come, but
reading the GitHub ping, tapping ⚡ Buy now and waiting for checkout to load eats most of that window. Goal: when a
console drops, checkout with that console is **already open** in the main PC's Chrome, and Discord says so.

Shopify holds stock only once payment details are submitted, not in a cart or on the checkout page
(https://help.shopify.com/en/manual/checkout-settings). So this saves seconds; it does not reserve anything. Palm
still has to pay first.

## Goals
- On the main PC only, the Sony login guard tab also checks Sony stock about every 20 s.
- On a drop, open `https://store.sony.co.th/cart/<variant_id>:1` (Shopify cart permalink → checkout) in a **new
  active tab**; the guard tab keeps running.
- Discord @mention: "🛒 Sony checkout is open on 💻 main PC" + product, price, and "it isn't yours until you pay".
- Pick by model: **Disc → Digital → Pro → any other console**. Any console is fine; the order only breaks ties
  when several are in stock at once.

## Non-goals
- Paying, filling the checkout form, or pressing anything on the checkout page. Palm pays.
- Auto-checkout on the laptop (lid mostly closed). Its guard stays login-only.
- Replacing GitHub's Sony watch. GitHub keeps pinging as before; the main PC ping is extra.

## Anti-goals (a failure even if it "works")
- Getting the home connection blocked by Sony, since it is also Palm's checkout connection.
- Opening checkout over and over for the same drop (tab spam), or for an accessory or game.
- Hiding Sony refusing us: if the stock checks stop working, Palm must hear about it.

## Constraints and evidence
- 2026-11-30 21:52–21:57 BKK: test from real Chrome on the home IP. Both Sony feeds were fetched every ~21 s,
  30/30 HTTP 200. The 2026-11-25 HTTP 429 was the Python script, not real Chrome.
- Chrome slows a hidden tab's main-thread timers to ~1/min after 5 min hidden (measured 65 s;
  https://developer.chrome.com/blog/timer-throttling-in-chrome-88). A blob Web Worker timer stayed at 20 s, and
  store.sony.co.th allows blob workers. So the stock tick comes from a worker; the main-thread fallback is
  `setTimeout`, if the worker can't start.
- Settings live in Tampermonkey storage per browser, so the main PC and the laptop already have separate settings.

## Approaches considered
- **A. Guard tab watches stock itself (chosen by Palm).** Fastest: no relay. Cost: one more 2-request check every
  ~20 s from the home connection, shown fine in the test above.
- B. GitHub detects and relays to the tab (e.g. ntfy.sh). No extra Sony traffic from home, but it adds another
  service, a shared secret, and seconds of delay. Rejected because A tested fine.
- C. Status quo (⚡ Buy now link only). It already opens checkout in one tap, but only after Palm reads the ping.

## Decided
- **Switch:** new setting `Open Sony checkout by itself on a drop (this computer)`. It is off by default; Palm
  turns it on on the main PC only.
- **Stock check:** the same two feeds GitHub reads (`/collections/playstation/products.json` and
  `/collections/console/products.json`, `limit=250`), every 20 s ± 2 s. A product counts when `PS5W.isConsole(title)`
  is true and it has a variant with `available` and a price > 0. This is the same rule as `checkers/shopify.py`.
- **Model order:** from the title and handle, checked in this order:
  - Pro: `\bpro\b` or `CFI-7xxx`.
  - Digital: `digital` or a `CFI-xxxx Bxx` code. The handle check covers `-de-`.
  - Disc: `disc` or a `CFI-xxxx Axx` code.
  - Otherwise "other".
  - Rank: Disc 0, Digital 1, Pro 2, other 3. A bundle ranks by its console. Example titles from real drops:
    - "PlayStation®5 Console – 1TB (CFI-2118 A01)" is Disc.
    - "PS5 Digital Console (Slim) – Two DualSense Bundle …" is Digital.
- **Once per drop:** a variant opens checkout once. It can open again only after a good check has seen it out of
  stock or gone. This state is stored in Tampermonkey storage, so the guard's 10-minute reload doesn't re-open it.
- **Sony refuses (HTTP 403/429/503, or a non-JSON reply):**
  - Stock checks back off: 2 min, then 5 min, then every 5 min.
  - After 2 refusals in a row, Discord gets "⚠️ Sony is refusing the stock check on 💻 main PC; auto-checkout paused,
    GitHub still watches".
  - When a check succeeds again, Discord gets "✅ Sony stock check working again".
- **Login and stock checks are independent.** A drop while logged out still opens checkout, and the ping adds
  "you look logged out, log in on the checkout page".
- **Box:** the guard box gains a line, "🛒 Auto-checkout on · stock checked HH:MM:SS". On a drop, the guard tab
  title becomes "🛒 CHECKOUT OPEN · Sony".
- **New grant:** `@grant GM_openInTab`, needed because a script can't open a tab without a click otherwise.
  Version bumps to 1.4.0.

## Left to the builder (my calls; Palm can override)
- The exact Discord wording, and how the worker tick and the guard's reload timer are wired.
- Tests: Node tests for the pure parts (feed → candidates, model rank, once-per-drop step, back-off step, messages).
  Live check on the main PC: switch on, confirm the box line, confirm a Test-checkout button opens a cart permalink
  for an in-stock non-console item. That item is never bought; Palm closes the tab.

## Revision 2026-12-01 (live test findings, Palm: "do it all as you see fit")
- **Cart permalinks don't work on Sony.** `/cart/<id>:1` lands on Sony checkout with "Your session is expired".
  This happens even right after a fresh login: tested on the main PC and the laptop.
  Sony's own **Buy Now** (`.shopify-payment-button__button--unbranded`) gives a clean checkout, including when a
  script presses it (laptop).
- **Auto-checkout now opens `/products/<handle>#ps5buy`.** On that page the script presses Buy Now once, and only
  when the switch is on. If no button shows up within 15 s, the tab says "Press Buy Now yourself".
  GitHub pings drop the ⚡ Buy now link and give the product page instead (commit a4b76a6).
- **The MySony account login can expire while the shop login still shows in.** Checkout then fails with "too many
  redirects", and a logout plus login fixes it.
  - The guard now also calls Sony's own `callAPIWithGWXToken('<country>/displayname?…&appId=SEA_SSO')`, through
    `unsafeWindow`.
  - No display name, or a 401/403, means stale. The guard then sends the ping "Sony account login expired: log out
    and log in again".
  - If the account check can't run, the shop's answer stands.
- **Sony's sign-in bounce returns without `#ps5watch`.** A tab that was the guard (sessionStorage role) and is back
  on the guard page gets the hash back.
