# Laptop browser watcher

A small Tampermonkey script. It watches **Powerbuy, Banana IT, JIB, Dotlife and Makro PRO** from real Chrome tabs on the laptop,
and one more tab guards your **Sony Store login** (see [Sony Store login guard](#sony-store-login-guard)).
Real Chrome gets past the checks that block the Python watcher. When a PS5 console comes into stock,
it pings your Discord with an `@mention`.

Your secrets are **not** in this repo (it is public). You paste them once into the script's box.
They are saved in the browser only.

## 1. Set up Healthchecks.io

Healthchecks tells you when a tab stops checking in.

1. Make a free account at [healthchecks.io](https://healthchecks.io).
2. Make five checks. Use exactly these names: `powerbuy`, `banana-it`, `jib`, `dotlife`, `makro`.
3. For each check, set **Period** to 5 minutes and **Grace** to 5 minutes.
4. **Set each check's Slug** to the same word (`powerbuy`, `banana-it`, `jib`, `dotlife`, `makro`). Renaming a check does
   not set its slug. Check it: on the Checks page click **slug** in the "Ping URL" header. Each row
   must end in `/powerbuy`, `/banana-it`, `/jib`, `/dotlife` or `/makro`, not "slug not set". If a slug is missing, the box
   shows **Healthchecks ✗**.
5. Open **Settings → Ping key** and copy the project's **ping key** (about 22 characters). Do not
   copy a full check URL or a check's 36-character ID.
   The script pings `https://hc-ping.com/<ping key>/<slug>` by itself.
6. Add the **Discord** integration (Healthchecks asks Discord for permission).
   Every message in your channel buzzes your phone, so the built-in alert is enough.

## 2. Install the script on the laptop

1. In Chrome, install the **Tampermonkey** extension.
2. Open `chrome://extensions`, click Tampermonkey **Details**, and turn on **Allow User Scripts**.
   Chrome 138 and newer need this. ([Tampermonkey FAQ](https://www.tampermonkey.net/faq.php?q=Q209))
3. Open this link: <https://raw.githubusercontent.com/palmkungkrab/ps5snipe/main/userscript/ps5watch.user.js>
   Tampermonkey offers to install the script. Click **Install**.

## 3. Open the five watcher bookmarks

Make one Chrome bookmark for each link below. Keep the `#ps5watch` at the end.
That ending is what tells the script "this tab is a watcher".

| Store | Bookmark link |
|---|---|
| Powerbuy | `https://www.powerbuy.co.th/th/search/ps5#ps5watch` |
| Banana IT | `https://www.bnn.in.th/th/p?q=playstation%205#ps5watch` |
| JIB | `https://www.jib.co.th/web/product/product_search/0?str_search=playstation%205#ps5watch` |
| Dotlife | `https://www.dotlife.store/digital-lifestyle/gaming-toy/gaming-console.html?brand%5Bfilter%5D=SONY%2C481&page=1#ps5watch` |
| Makro PRO | `https://www.makro.pro/c/search?q=ps5#ps5watch` (no `/th`: Makro drops `#ps5watch` when it removes it) |
| Sony Store login guard | `https://store.sony.co.th/collections/playstation#ps5watch` |

Open each bookmark in its own tab. Leave the five tabs open.

## 4. Paste the settings (once)

A box shows in the corner of the tab. Fill in:

1. **Discord webhook link.** It is `DISCORD_WEBHOOK_URL` in the project's local `.env` file.
2. **Your Discord user ID.** It is `DISCORD_USER_ID` in the same `.env` file.
3. **Healthchecks ping key.** From step 1.

Click **Save**, then click **Test ping**. A message that says **💻 laptop** should arrive in Discord.
All five store tabs share these settings, so you paste them only once.

If you think your Discord webhook link leaked, delete that webhook in Discord, make a new one, and paste the
new link here (and into `.env`).

## 5. Set up Chrome

1. **Settings → Performance → Always keep these sites active.** Add `powerbuy.co.th`, `bnn.in.th`,
   `jib.co.th`, `dotlife.store`, `makro.pro` and `store.sony.co.th`. ([Chrome help](https://support.google.com/chrome/answer/12929150))
2. **Settings → On startup → Continue where you left off.**
3. Make sure Chrome starts when you sign in to Windows.
   Then after a reboot and a sign-in, the watcher tabs come back by themselves.
4. Keep the laptop plugged in. Closing the lid is fine (the Windows power settings are already set).

## What to expect

- Chrome slows hidden tabs to about one wake-up a minute.
  So each tab checks every 1 to 2 minutes. This is normal.
  ([Chrome blog](https://developer.chrome.com/blog/timer-throttling-in-chrome-88))
- **Only a tab opened from its bookmark (ending `#ps5watch`) watches.**
  Other tabs of the same store never check or reload. They only show a small pill.
- If you click around inside a watcher tab, it stops watching and shows the pill.
  To start again, open the bookmark again.
- **Do not use Chrome's "Duplicate tab" on a watcher tab.** The copy keeps the same tab identity,
  so you get two watchers. Open the bookmark instead.
- **Don't shop in a watcher tab.** To buy, open the store in another tab and leave the watcher tab alone.

## Sony Store login guard

GitHub watches Sony's stock. This tab keeps you **logged in**, so you can check out the moment a drop comes.
Sony has two logins: the shop's own, and your Sony account (MySony) behind it. The account login can expire while
the shop still shows you logged in. Checkout then says **"too many redirects"** or **"Your session is expired"**
(seen 2026-11-30). Logging out of Sony Store and logging in again fixes it. The guard also asks Sony whether
the account login is alive: the box says **Sony account ✓** when it is.

- Use this tab in the Chrome you buy with, and log in to Sony Store there.
- While you're logged in, the tab reloads itself about every 10 minutes.
- If Sony logs you out, Discord gets an `@mention`: **🔑 Sony Store logged you out**, with how long the login lasted.
  Log in again in any Sony tab. The guard looks every minute and says **✅ Logged in to Sony Store again**.
- If only the account login expired, the ping says **🔑 Sony account login expired**. **Log out** of Sony Store
  (person icon at the top), then **log in again**.
- Sony's login pages send the tab back without `#ps5watch`. The guard tab puts it back by itself and keeps guarding.
- Those "logged in for …" times tell us whether reloading keeps you logged in. If logouts still come at the same
  times, Sony has a fixed login limit and the ping is the useful part.

## Sony auto-checkout (main PC)

On a Sony drop, consoles are gone in under 30 seconds. With this switch on, the Sony guard tab checks Sony's stock
about every 20 seconds. When a PS5 console is in stock, it opens the console's page in a new tab and presses Sony's
own **Buy Now** there, which takes you to checkout. Discord gets a ping. Disc Edition goes first, then Digital, then Pro.
(A shortcut checkout link doesn't work on Sony: it says "Your session is expired". Only Sony's Buy Now does.)

- Turn it on **only on the main PC** (the one you buy with): in the guard tab, **Settings**, tick
  **Open Sony checkout by itself on a drop (this computer)**, then **Save**. Leave it off on the laptop.
  It starts within about 20 seconds, no reload needed.
- It only presses Buy Now. It never pays or fills anything in. The console is **not reserved** until you pay, so be
  quick. If the Buy Now button doesn't show up within 15 seconds, the tab tells you to reload it or press Buy Now
  yourself.
- It opens checkout once per drop. It won't open a second tab for the same stock.
- **Test checkout** (button in the guard box) opens a game's page and presses Buy Now, to see that it works. The
  button shows once the switch is on and the first stock check has run (about 20 seconds after Save). Checkout
  should open **without** "Your session is expired". Close that tab and **don't pay**. Then open
  https://store.sony.co.th/cart and remove anything test-related, so it can't end up in a real console checkout.
- If Sony's stock check keeps failing, Discord says it is **paused**. When checks work again, Discord says
  **working again**.
- `(slow timer)` means the fast background timer couldn't start. While this tab is hidden Chrome then checks only
  about once a minute, which is too slow for a Sony drop. Keep the Sony tab visible (its own window, not minimised)
  and tell Claude.

### On a second PC (guard only)

If you might buy from another PC (for example the main PC), its Chrome has its own Sony login. Guard it too:

1. Install Tampermonkey and this script there (section 2).
2. Open **only** the Sony Store login guard bookmark there. Don't open the five store watcher bookmarks:
   the laptop already watches those, and two copies would ping twice.
3. Paste the same settings (section 4), and set **This computer's name** to something like `main PC`.
   That PC's pings then say **💻 main PC** instead of 💻 laptop.
4. Log in to Sony Store in that Chrome, and add `store.sony.co.th` to **Always keep these sites active**.

## Makro PRO note

Makro lists in-stock items first and shows only 20 per page. Sold-out consoles fall off that page,
so the Makro box usually lists **no consoles**. That is normal. When a console comes back in stock it moves
to the top and the tab pings. Consoles from marketplace sellers on Makro count too; the ping says who sells it.

## Pings

Every ping says where it came from: **💻 laptop** or **☁️ GitHub**.
JIB is watched by both on purpose, so a JIB restock pings you twice.

## What the messages mean

**"Needs you"**
The tab reloaded once and is still stuck, so that store is not being watched. The message says why.
- **"asking whether you're human"**:
  1. Open that tab.
  2. Pass the check.
  3. Watching restarts by itself. A "watching again" message follows.
- **"NOT being watched: …"** (for example `HTTP 404`, `not the normal search page` or
  `Powerbuy product fields changed`): open that tab. If it looks normal, reload it once.
  If the message keeps coming back, the store changed its page and the script needs an update.

**A red Healthchecks check**
That tab stopped checking in. Common causes:
- Chrome is closed.
- The laptop is asleep.
- The Wi-Fi is down.
- The tab is frozen.
- The tab went to another page.

Fix it: check the laptop and Wi-Fi, then open the store's bookmark again.

## Updating

Tampermonkey gets new versions from the `main` branch by itself. It only updates when the
`@version` number at the top of `ps5watch.user.js` goes up.

To update right away: open the Tampermonkey dashboard, open the script and check for updates
(or use the dashboard's update-check button), then reload the five watcher tabs.
