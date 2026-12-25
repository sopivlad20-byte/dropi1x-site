# DROPI1X Worker: закритий тест

https://dropi1x.sopivlad20.workers.dev, окремо від сайту на GitHub Pages. Продається лише товар із фіксованим вмістом. Поповнення балансу, виведення, ставок і платних кейсів немає.

| Запит | Що робить |
|---|---|
| `GET /api/health` | перевіряє Worker і D1 |
| `POST /api/me`, `/api/daily` | профіль, подарунок дня |
| `POST /api/payments/stars/create-invoice` | `{item_id}` → `{order_id, link}` |
| `POST /api/payments/ton/create-order` | `{item_id}` → дані переказу |
| `POST /api/payments/ton/verify` | `{order_id}` → `{status}` |
| `POST /api/payments/status` | `{order_id}` → `{status}` |
| `POST /api/telegram/webhook` | події Telegram, із секретним заголовком |

Усі `POST`, крім webhook, вимагають `Authorization: tma <initData>`.

Секрети (лише в Cloudflare): `BOT_TOKEN`, `ALLOWED_TG_IDS` (Telegram ID через кому, решта отримує 403), `WEBHOOK_SECRET`, `RECEIVER_WALLET`, `TON_API_KEY` (необовʼязковий).

`PAYMENTS` у `wrangler.jsonc`: `live` або `demo` (рахунки й webhook вимкнені).

`TON_NETWORK` у `wrangler.jsonc`: `testnet` або `mainnet`.

Перевірка: `npm install`, `npm test`. Схема замовлень: `schema.sql`, ті самі міграції `0003` і `0004`.
