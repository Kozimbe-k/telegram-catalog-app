# Equipment catalog: Telegram bot + mini-app

Clients open the bot and tap **Каталог / Katalog**. They browse categories
(Cardio → Treadmills, Bikes, Stairs …), add equipment with quantities, and tap
**Отправить список в чат**. The bot sends them a numbered list grouped by
category, with article numbers. The client forwards that message to your manager,
who uses it to make the proposal.

- The catalog is read live from **MoySklad**: folders become categories, and
  product photos, descriptions and article numbers are shown. It is re-read every 15 minutes.
- **Russian and Uzbek (Latin)**. The language is picked from the client's
  Telegram settings, and the client can switch it with RU/UZ.
- No prices are shown.
- Includes search by name or article, a comment field (hall size, city, deadlines…),
  and the list is saved if the client closes the app midway.
- No dependencies: plain Node.js 20.12+ (22 recommended).

```
equipment-catalog-bot/
├── src/
│   ├── server.js        web server: mini-app, /api/catalog, /api/img, /api/order
│   ├── catalog.js       builds categories from MoySklad folders, caching
│   ├── moysklad.js      MoySklad API client
│   ├── telegram.js      bot (/start, menu button), initData check
│   ├── order.js         formats and sends the list to the client
│   ├── i18n.js          bot texts (RU / UZ)
│   └── demo-catalog.js  sample products used when no MoySklad token is set
├── public/              the mini-app (index.html, app.js, styles.css)
├── scripts/             local.js: run on your computer · build-pilot.js: one-file demo page
└── test/                npm test
```

## 1. Create the bot

1. In Telegram open **@BotFather** → `/newbot` → choose a name and username.
2. Copy the token into `BOT_TOKEN`.
3. Optional: `/setuserpic`, `/setdescription` ("Каталог тренажёров…").

You don't need to configure the menu button or commands in BotFather: the server
sets them itself on start.

## 2. Get a MoySklad token

It's best to create a separate MoySklad user for the bot with **read-only** access
to products. Then either:

- create a token in the MoySklad web interface (in the security / access-token
  settings; the menu name differs between MoySklad versions), **or**
- get one through the API, using that user's login and password:

  ```bash
  curl -X POST --compressed -u 'bot@yourcompany:password' \
       -H 'Accept-Encoding: gzip' \
       https://api.moysklad.ru/api/remap/1.2/security/token
  ```

Put it into `MOYSKLAD_TOKEN`. Without a token the app runs with demo products.

## MoySklad orders (optional)

Set `MOYSKLAD_ORDERS=on` and every list a client sends also becomes one
**customer order** in MoySklad:

- the exact products and quantities, with the product's first sale price
  (prices are never shown to clients), no stock reserve, default status;
- sales channel `MOYSKLAD_SALES_CHANNEL` (default `Telegram catalog`) and an order
  comment that starts with `MOYSKLAD_ORDER_NOTE` (default `Из Telegram-каталога`),
  the client's name, @username and Telegram ID, then the client's own comment;
- the counterparty is found by the Telegram ID field (`MOYSKLAD_TELEGRAM_ID_ATTR`)
  or created as "First Last (@username)" with the `telegram-catalog` tag;
- the MoySklad order number becomes the list number the client sees, and the list
  no longer asks the client to forward it to a manager.

Before switching it on, in MoySklad: give the bot user rights to create customer
orders and counterparties, create the sales channel, and create a text field
`Telegram ID` on counterparties. If MoySklad is down, the client still gets the list
with a temporary number and the order is retried every 2 minutes for about an hour
(see `DATA_DIR/pending-orders.json`).

## amoCRM leads and the client's phone (optional)

Set `AMO_DOMAIN`, `AMO_TOKEN` and `AMO_STATUS_NEW` (see `.env.example`) and:

- phone first: until a client shares their phone, `/start` (and any other message)
  only shows Telegram's own **Share phone** button. Once they share it, the bot
  thanks them and sends the greeting with the catalog button. It also asks again
  after each list sent without a phone. Telegram never gives a bot the number
  without that tap. A contact of someone else is ignored;
- the catalog itself is closed until then: opened from the menu button, the mini-app
  shows only a **Share phone** button (Telegram's own popup, Telegram 6.9 or newer;
  older apps are told to share it in the chat). The catalog opens as soon as the bot
  has the number. The server checks it too: `/api/catalog` and `/api/product` answer
  only a Telegram user who shared a phone (photos stay public by product id).
  Sharing in the mini-app sends the same contact message to the bot, so it is
  handled exactly like the chat button;
- every list becomes an amoCRM lead with its contact, the tag `Telegram catalog`,
  the MoySklad order total as the budget, and a note with the products, the
  client's comment and a link to the MoySklad order;
- with a phone, the lead goes to `AMO_STATUS_NEW`, the stage Charos calls. Without
  one, it goes to `AMO_STATUS_NO_PHONE` and moves to `AMO_STATUS_NEW` as soon as the
  client shares the number, which is also added to their amoCRM contact and
  MoySklad counterparty;
- if amoCRM is down, the lead is retried (see `DATA_DIR/pending-leads.json`).

What the bot remembers about each client (phone, counterparty, amoCRM contact) is
in `DATA_DIR/clients.json`, so keep `DATA_DIR` on a volume.

## Ad form leads from a Google Sheet (optional)

For ad leads that Meta writes into a Google Sheet (columns `id`, `created_time`,
`full_name`, `phone_number`, `platform`, `campaign_name`, ...). With amoCRM set up as
above, set `SHEET_LEADS=on` and `SHEET_LEADS_URL` (the sheet's link, or several links separated
by spaces or commas; each must be open to anyone with the link). Every
`SHEET_LEADS_MINUTES` (5) the bot reads every sheet and, for
each row it has not handled yet:

- skips rows created before `SHEET_LEADS_SINCE` and numbers that don't start with
  `SHEET_LEADS_PHONE_PREFIX` (`+998`);
- finds the amoCRM contact by phone (last 9 digits) or creates it;
- if that contact has an open lead in `AMO_PIPELINE_ID`, adds a note "Повторная заявка"
  to it; otherwise creates a lead in `AMO_STATUS_NEW` with the tag `SHEET_LEADS_TAG`
  (`Ad form`) and a note: name, phone, time in Tashkent, Instagram/Facebook, campaign,
  ad, form, and the answers to any extra form questions.

If amoCRM is down, the row is tried again at the next look. Handled rows are in
`DATA_DIR/sheet-leads.json`. `SHEET_LEADS=off` stops it.

## 3. Prepare the catalog in MoySklad

Nothing is required: by default every non-archived product is shown, grouped by its
product folder. These optional conventions make it look better:

| What | How in MoySklad |
|---|---|
| **Show only part of your goods** | Put the catalog under one folder, e.g. `Каталог`, and set `CATALOG_ROOT_FOLDER=Каталог`. Its sub-folders become the top categories. Spare parts and services outside that folder are not shown. |
| **Show only chosen folders (no MoySklad changes)** | Set `CATALOG_FOLDERS=Кардио, Силовой тренажер`. Only these folders and their sub-folders appear, as top categories in this order. If a name exists twice, write its path: `Matrix equipment gym/Беговые дорожки`. The server log lists every folder with its product count. |
| **Choose a category's photo** | Set `CATALOG_COVERS=Selectorized=XMH-002A`. That category tile (and a parent tile that borrows its photo) shows the photo of product XMH-002A, found by article, code or exact name. Several: `Selectorized=XMH-002A; Кардио=T50`. If a folder name exists twice, write its path: `INSIGHT/Selectorized`. Without it, a tile shows the first product in the folder that has a photo. |
| **Hide single products** | Create a yes/no custom field on products, e.g. `В боте`, and set `MOYSKLAD_SHOW_ATTR=В боте`. Only ticked products appear. |
| **Category order** | Start folder names with a number: `01. Кардио`, `02. Свободные веса`. The number is hidden. |
| **Uzbek category names** | Write both names separated by ` \| `: `01. Кардио \| Kardio`. |
| **Uzbek product names / descriptions** | Create text custom fields `Название UZ` and `Описание UZ` on products. If they are empty, the Russian text is shown. |
| **Photos** | The product's first image is used. |
| **Article** | Shown in the app and in the list, so managers can find the item in MoySklad. If it is empty, the product code is used. |

Example folder tree:

```
Каталог
├── 01. Кардио | Kardio
│   ├── 1. Беговые дорожки | Yugurish yo'lakchalari
│   ├── 2. Велотренажёры | Velotrenajyorlar
│   └── 3. Лестницы и степперы | Zinapoya va stepperlar
├── 02. Свободные веса | Erkin og'irliklar
└── 03. Силовые блочные | Blokli trenajyorlar
```

Empty folders are hidden automatically. Changes in MoySklad appear in the app
within `CATALOG_REFRESH_MINUTES` (default 15), or immediately after a restart.

## 4. Run it

Telegram opens the mini-app on the client's phone, so it needs a public **HTTPS**
address. Choose one:

| | Your computer (pilot) | Railway (permanent) |
|---|---|---|
| Cost | free | free plan: $5 of usage a month included, the bot uses about $1 |
| Works when | your computer is on and the window is open | always |
| Address | new random `…trycloudflare.com` address every start | fixed `….up.railway.app` address (your own domain needs a paid plan) |
| Good for | testing with your team and a few clients | real clients |

**Run only one copy at a time.** The bot uses long polling, and two copies with the
same token (for example your computer and Railway) conflict. Stop one before starting
the other.

### A. On your own computer (Windows)

One-time setup:

1. Install **Node.js 22**: https://nodejs.org (the LTS button), and **Git**:
   https://git-scm.com/download/win
2. Install **cloudflared**, which makes the public address. Open *Terminal* or *PowerShell*:
   ```
   winget install --id Cloudflare.cloudflared
   ```
   Then close the terminal and open a new one.
3. Get the project:
   ```
   cd /d D:\Claude
   git clone https://github.com/Kozimbe-k/telegram-catalog-app.git
   cd telegram-catalog-app
   copy .env.example .env
   notepad .env
   ```
   In Notepad fill in `BOT_TOKEN`, `MOYSKLAD_TOKEN` and optionally `MANAGER_USERNAME`,
   `CATALOG_ROOT_FOLDER`. Leave `WEBAPP_URL` as it is: it is filled in automatically.

Every time you want the bot running:

```
cd /d D:\Claude\telegram-catalog-app
npm run local
```

It prints `Mini-app address: https://….trycloudflare.com` and sets that address on the
bot's menu button by itself. Send `/start` to your bot in Telegram. Keep the window open:
closing it, or the computer going to sleep, stops the bot.

The address changes on every start. Clients just tap the menu button or `/start` again.
An old "Открыть каталог" button in the chat history stops working.

To get updates later: `git pull` in the project folder, then `npm run local` again.

### B. On Railway

Railway builds the project straight from GitHub using the `Dockerfile`, so you don't
need your computer for this.

**The Free plan is enough** (checked against Railway's pricing on 2026-12-10):

- It includes $5 of usage a month with no credit card. The bot needs about 50–100 MB of RAM
  and almost no CPU, roughly **$1 a month**. Check the real figure on Railway's
  **Usage** page after a few days.
- Free services "sleep" after 5–10 minutes **without outgoing traffic**. This bot asks
  Telegram for new messages every ~50 seconds, so it never sleeps and always answers.
- If the $5 ever runs out, the bot stops until the next month (or until you upgrade).
- One 0.5 GB volume is included. The bot keeps only the tiny list counter there, and
  caches photos on the temporary disk.
- Not on the Free plan: your own domain (the `….up.railway.app` address is fine for
  Telegram) and choosing the region.

Steps:

1. Sign up at https://railway.com **with your GitHub account**. Accounts that Railway
   can't verify get a "Limited Trial" with restricted outgoing network, and then the
   bot can't reach Telegram or MoySklad.
2. **New Project → Deploy from GitHub repo →** `telegram-catalog-app`.
3. Open the service → **Variables**, and add `BOT_TOKEN`, `MOYSKLAD_TOKEN`, and
   optionally `MANAGER_USERNAME`, `COMPANY_NAME`, `CATALOG_ROOT_FOLDER`, `MOYSKLAD_SHOW_ATTR`.
   Don't set `PORT`: Railway sets it.
4. **Settings → Networking → Generate Domain**. Copy the address, e.g.
   `https://telegram-catalog-app-production.up.railway.app`.
5. Back in **Variables**, add `WEBAPP_URL` with that address. Railway redeploys.
6. Right-click the service → **Attach Volume**, with mount path `/data`, and add the variable
   `RAILWAY_RUN_UID=0` (Railway mounts volumes as root). That keeps the list counter (№27…)
   across deploys. Without it, numbering restarts from 1 after each deploy.
7. Keep the service at **1 replica**.

Send `/start` to the bot. Each push to the `main` branch on GitHub redeploys automatically.

`railway.json` holds the build and run settings (Dockerfile build, `/health` check,
restart on crash, no overlap between old and new deploy so two bots never poll at once).
Changes to `README.md` or `test/` don't trigger a redeploy.

**After 30 days:** new accounts start on a 30-day trial. When it ends, Railway stops the
services. Open Railway's **Plans** page, choose **Free** (or Hobby), and redeploy the
service. Put a reminder in your calendar.

### C. Your own server (VPS)

```bash
cp .env.example .env      # fill in BOT_TOKEN, WEBAPP_URL, MOYSKLAD_TOKEN, …
docker build -t equipment-catalog .
docker run -d --restart=always --env-file .env -p 3000:3000 -v catalog-data:/data equipment-catalog
```

Put it behind Caddy for HTTPS (`catalog.yourcompany.uz { reverse_proxy localhost:3000 }`),
and set `WEBAPP_URL=https://catalog.yourcompany.uz`.

### Try it without Telegram

```
npm start
```

Open http://localhost:3000. With an empty `.env` you see demo products, and the bot is off.
In a browser, "Send" shows a preview of the message instead of sending it.

`npm run pilot` builds `dist/pilot.html`: the mini-app with demo products in one file,
which you can open in any browser to show the idea.

## What the client receives

```
🏋️ Список оборудования №27
07.12.2026 · Ali Valiyev (@ali)

Кардио → Беговые дорожки
1. Беговая дорожка T-700 Pro — 2 шт. · арт. DM-1001
2. Беговая дорожка T-500 — 1 шт. · арт. DM-1002

Свободные веса → Гантели
3. Гантельный ряд 2–20 кг (10 пар) — 1 шт. · арт. DM-1011

Позиций: 3, всего единиц: 4

💬 Комментарий: Зал 250 м², Ташкент

👉 Перешлите это сообщение нашему менеджеру @manager — мы подготовим коммерческое предложение.
[✉️ Написать менеджеру]
```

The number (№27) increases with every list. It is stored in `DATA_DIR/state.json`,
so keep that folder (the Docker volume) between restarts.

## Security notes

- Each list request is signed by Telegram (`initData`) and checked with the bot token
  on the server, so nobody can send messages through your bot from outside.
- Product names and article numbers in the list are taken from the server's catalog,
  never from the client.
- The MoySklad token stays on the server. Photos are passed through `/api/img`.
