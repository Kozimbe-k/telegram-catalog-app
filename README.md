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
├── scripts/             build-pilot.js: one-file demo page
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

## 3. Prepare the catalog in MoySklad

Nothing is required: by default every non-archived product is shown, grouped by its
product folder. These optional conventions make it look better:

| What | How in MoySklad |
|---|---|
| **Show only part of your goods** | Put the catalog under one folder, e.g. `Каталог`, and set `CATALOG_ROOT_FOLDER=Каталог`. Its sub-folders become the top categories. Spare parts and services outside that folder are not shown. |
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

Telegram only opens mini-apps over **HTTPS**, so the server needs a public address with
a certificate, e.g. a small VPS behind Caddy or nginx, or Render / Railway / Fly.io.

```bash
cp .env.example .env      # fill in BOT_TOKEN, WEBAPP_URL, MOYSKLAD_TOKEN, …
npm start
```

or with Docker:

```bash
docker build -t equipment-catalog .
docker run -d --restart=always --env-file .env -p 3000:3000 -v catalog-data:/data equipment-catalog
```

On a VPS, Caddy gives you HTTPS with one line in its config:

```
catalog.yourcompany.uz {
    reverse_proxy localhost:3000
}
```

Set `WEBAPP_URL=https://catalog.yourcompany.uz`, restart, and send `/start` to your bot.

**Run only one copy of the server**: the bot uses long polling, and two copies with the
same token conflict.

### Try it locally without Telegram

```bash
npm start            # with an empty .env: demo products, bot off
open http://localhost:3000
```

In a browser, "Send" shows a preview of the message instead of sending it.

### Pilot page (no server)

`node scripts/build-pilot.js` builds `dist/pilot.html`: the mini-app with the demo
products in one file, which you can open in any browser to show the idea.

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
