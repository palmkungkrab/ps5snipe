# ps5snipe 🎮

Watches Thai online stores for **PS5 console** restocks and pings you on **Discord** (with an `@mention`) the moment one can be bought.

| Store | How it's checked | Status |
|---|---|---|
| [Sony Store TH](https://store.sony.co.th/collections/playstation) | Shopify JSON feed on GitHub Actions, every ~15s; the laptop guards the login | ✅ works on GitHub Actions; scripts from home get HTTP 429 (bot protection), real Chrome is fine |
| [JIB](https://www.jib.co.th/) | the laptop browser (userscript) | ✅ real Chrome gets through; GitHub was blocked in runs of 6-7 checks |
| [Powerbuy](https://www.powerbuy.co.th/th/category/game/game-console/playstation) | real Chrome tab on the laptop (userscript) | ✅ real Chrome gets through; headless Chromium is blocked |
| [Banana IT](https://www.bnn.in.th/th/p/gaming-gear/console/playstation-0) | real Chrome tab on the laptop (userscript) | ✅ real Chrome gets through; blocks GitHub |
| [dotlife](https://www.dotlife.store/) | real Chrome tab on the laptop (userscript, iStudio's product feed) | ✅ real Chrome gets through; headless Chromium is blocked |
| Lazada | headless Chromium | 🧪 disabled by default (captcha-heavy) |

Powerbuy, Banana and dotlife are the official PS5 retailers listed on
[playstation.com/th-th/ps5/buy-now](https://www.playstation.com/th-th/ps5/buy-now/). They block cloud/datacenter IPs
and automated browsers. The laptop watches dotlife.

**Who watches what:** GitHub Actions = Sony Store TH. The laptop browser = Powerbuy + Banana IT + JIB + Dotlife + Makro PRO,
plus a Sony Store **login guard** tab (it keeps you logged in and pings when Sony logs you out).
On the main PC, an optional switch opens Sony checkout by itself when a console is in stock (see userscript/README.md, Sony auto-checkout).
Every ping is labelled 💻 laptop or ☁️ GitHub.
The old Python laptop runner is retired. (`config.yaml` keeps every site `enabled: false`; GitHub picks its
sites with `--site`, which ignores `enabled`.)

Only **consoles** trigger alerts. Games, controllers, covers, stands, disc drives, VR2 and Portal are ignored
(see `ps5snipe/matching.py`).

## Setup

Requires Python 3.10+.

```bash
git clone <this repo> && cd ps5snipe
python -m venv .venv
# Windows: .venv\Scripts\activate      macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python -m playwright install chromium
```

### Discord

1. In your server: **Channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL**
2. Get your user ID: **User Settings → Advanced → Developer Mode ON**, then right-click your name → **Copy User ID**
3. Copy `.env.example` to `.env` and fill both values in:

```
DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/...
DISCORD_USER_ID=123456789012345678
```

4. Check it works: `python -m ps5snipe --test-notify` (you should get a ping).

> **Retired:** the laptop now runs the browser userscript instead (see [Laptop browser watcher](#laptop-browser-watcher)).
> The Run, 24/7 and Windows-task sections below describe the old Python laptop runner. They are kept for reference;
> every site in `config.yaml` is now `enabled: false`, so a bare `python -m ps5snipe` has nothing to check.

## Run

```bash
python -m ps5snipe --once          # one pass over every site, prints what it sees
python -m ps5snipe                 # run forever (Ctrl+C to stop)
python -m ps5snipe --site Powerbuy --once -v --debug-dir debug   # troubleshoot one site
```

What you get:
- 🟢 an `@you` ping with the product link and price when a console **comes into stock**,
  and again every `renotify_minutes` (default 15) while it stays in stock.
- ⚠️ a message (no ping) if a site keeps blocking or failing (`warn_after_failures`, or `--warn-after N` for one run), so you know it's not being watched.
- 👀 a startup message, so you know it's running.

### If Powerbuy / Banana show "BLOCKED"

1. Run once with a visible browser: `python -m ps5snipe --site Powerbuy --once --headful`.
   If Cloudflare asks for a click, do it. The cookie is saved in `browser-profile/` and reused.
2. Use real Google Chrome instead of bundled Chromium: set `channel: chrome` under `browser:` in `config.yaml`.
3. Make sure you're not on a VPN or cloud server.

### Keep it running 24/7

- **Windows:** from an **Administrator** PowerShell run `powershell -ExecutionPolicy Bypass -File setup-windows-task.ps1` once.
  It creates the task `ps5snipe`: it starts `run-windows.cmd` a minute after boot (no need to log in), never times out,
  keeps running on battery, and restarts ps5snipe a minute after any exit. Output goes to `logs\ps5snipe.log`.
  Only one copy can run at a time (they share `browser-profile/`), so `Stop-ScheduledTask -TaskName ps5snipe` before
  running ps5snipe by hand, and `Start-ScheduledTask -TaskName ps5snipe` afterwards.
- **Linux / Raspberry Pi:** a systemd service, or simply `tmux` / `screen`:

```ini
# /etc/systemd/system/ps5snipe.service
[Service]
WorkingDirectory=/home/pi/ps5snipe
ExecStart=/home/pi/ps5snipe/.venv/bin/python -m ps5snipe
Restart=always
[Install]
WantedBy=multi-user.target
```

## GitHub Actions: Sony Store TH

`.github/workflows/watch.yml` runs every 5 minutes on GitHub and keeps checking **Sony Store TH**
for 6 minutes per run (~every 15s). Runs overlap on purpose: the next one is already
checking before the previous one stops, so there is no blind gap between runs (a drop during the overlap may
ping twice). Powerbuy/Banana/dotlife/JIB block GitHub's servers, so the laptop browser watcher covers them.

Sony drops are short: on 2026-11-30 each one was gone within ~30s, and a sold-out console is removed from the
store, so its link shows **Page Not Found**. Open the ping's product link the moment it arrives and press Sony's
own **Buy Now**. Don't use a `/cart/<id>:1` shortcut link: Sony's checkout answers it with "Your session is expired"
(tested 2026-11-30). If checkout says "too many redirects", log out of Sony Store and log in again.

The workflow passes `--warn-after 10`; Sony gets ~24 checks per run, so one fully blocked Sony run is enough to
warn. If "Sony Store TH: BLOCKED" starts showing in the run logs, raise `interval_seconds` in `config.yaml` again.

1. Repo **Settings → Secrets and variables → Actions → New repository secret**: add `DISCORD_WEBHOOK_URL`
   and `DISCORD_USER_ID`.
2. The workflow must be on the repo's **default branch**.
3. **Actions** tab → *PS5 stock watch* → **Run workflow** to test it once.
4. GitHub's own `schedule` trigger almost never fires, so the workflow doesn't use it. Instead a free
   [cron-job.org](https://cron-job.org) job starts it every 5 minutes:
   - URL: `https://api.github.com/repos/<owner>/ps5snipe/actions/workflows/watch.yml/dispatches`, method POST
   - Headers: `Authorization: Bearer <GitHub token>` (a classic token needs the `repo` scope) and
     `Accept: application/vnd.github+json`
   - Body: `{"ref":"main"}`
   - Schedule: Custom, crontab `4,9,14,19,24,29,34,39,44,49,54,59 * * * *`. Every 5 minutes, but started
     a minute early, so the moment two runs overlap lands on the :00/:05/:10 marks.

Public repos get unlimited Actions minutes. On a private repo this schedule would use up the free allowance in days.
To pause it: disable the cron-job.org job (or Actions → PS5 stock watch → ⋯ → Disable workflow).

## Laptop browser watcher

Powerbuy, Banana IT and Dotlife block bots, but not a real Chrome tab. A small Tampermonkey script
(`userscript/ps5watch.user.js`) watches Powerbuy, Banana IT, JIB, Dotlife and Makro PRO from Chrome tabs on the laptop,
and a sixth tab guards the Sony Store login.
It pings Discord, and Healthchecks.io warns you if a tab stops checking in.
Setup steps and what the messages mean: [`userscript/README.md`](userscript/README.md).

## Adding another store

Most shops need no code. Add an entry to `config.yaml`:

```yaml
  - name: My Shop
    type: browser            # or "shopify" for Shopify stores
    urls:                    # category or search pages that list PS5 consoles
      - https://example.co.th/search?q=playstation%205
    product_urls:            # optional: product pages to always watch
      - https://example.co.th/p/ps5-slim-digital
```

Then run `python -m ps5snipe --site "My Shop" --once -v --debug-dir debug`.
For each product page the checker reads stock in this order:

1. `in_stock_selector` / `out_of_stock_selector` CSS selectors, if you set them for the site
2. schema.org `availability` (JSON-LD or microdata), which most shops include
3. "สินค้าหมด / Out of stock" labels and "เพิ่มลงรถเข็น / Add to cart" buttons near the product title

If a site comes out `unknown`, open the HTML and screenshot saved in `debug/`, find the element that shows
stock, and set `in_stock_selector` / `out_of_stock_selector`.

## Config reference (`config.yaml`)

| key | default | meaning |
|---|---|---|
| `interval_seconds` | 60 | seconds between checks per site (±15% jitter). Override per site. |
| `renotify_minutes` | 15 | re-ping while still in stock (0 = once) |
| `notify_sold_out` | false | post when an item sells out again |
| `warn_after_failures` | 5 | warn on Discord after N consecutive failures (`--warn-after N` overrides it) |
| `browser.headless` | true | `false` = visible window (same as `--headful`) |
| `browser.channel` | – | `chrome` / `msedge` to use an installed browser |
| `match.extra_exclude` | – | extra regexes to ignore, e.g. `["\\bpro\\b"]` to skip PS5 Pro |

Please be polite: don't set intervals much below 30s, especially for browser-checked sites.

## Tests

```bash
pip install pytest && python -m pytest -q
```
