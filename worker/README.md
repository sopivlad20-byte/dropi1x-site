# DROPI1X Worker: вхід для всіх, оплата для тестерів

https://dropi1x.sopivlad20.workers.dev, окремо від сайту на GitHub Pages. Поповнення тестового балансу й один товар. Баланс рахується з оплачених замовлень. Ігри йдуть на окремих демо-зірках і реального балансу не торкаються. Вивід: заявки з ручною виплатою, лише testnet.

| Запит | Що робить |
|---|---|
| `GET /api/health` | перевіряє Worker і D1 |
| `POST /api/me`, `/api/daily` | профіль, подарунок дня |
| `POST /api/payments/stars/create-invoice` | `{item_id}` → `{order_id, link}` |
| `POST /api/payments/ton/create-order` | `{item_id}` → дані переказу |
| `POST /api/payments/ton/verify` | `{order_id}` → `{status}` |
| `POST /api/payments/status` | `{order_id}` → `{status}` |
| `POST /api/wallet`, `/api/withdraw` | баланс та історія; заявка `{stars, address}` |
| `POST /api/admin/list`, `user`, `approve`, `confirm`, `release`, `reject` | лише для `ADMIN_TG_IDS`; сторінка `/admin` |
| `POST /api/telegram/webhook` | події Telegram, із секретним заголовком |

Усі `POST`, крім webhook, вимагають `Authorization: tma <initData>`.

Секрети (лише в Cloudflare): `BOT_TOKEN`, `ALLOWED_TG_IDS` (тестери справжньої оплати й виводу, через кому; грати можуть усі), `ADMIN_TG_IDS` (хто бачить адмінку), `WEBHOOK_SECRET`, `RECEIVER_WALLET`, `TON_API_KEY` (необовʼязковий).

`PAYMENTS` у `wrangler.jsonc`: `live` або `demo` (рахунки й webhook вимкнені).

`TON_NETWORK` у `wrangler.jsonc`: `testnet` або `mainnet`.

Перевірка: `npm install`, `npm test`.

Деплой: `npx wrangler login`, `npm run deploy` (міграції D1 і Worker; секрети зберігаються). Схема замовлень: `schema.sql`, ті самі міграції `0003`–`0006`.
