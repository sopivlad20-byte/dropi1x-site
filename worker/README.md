# DROPI1X Worker: закритий тест

https://dropi1x.sopivlad20.workers.dev, окремо від сайту на GitHub Pages. Оплата в режимі демо: вікно показується, зірки не списуються. Поповнення балансу, виведення, ставок і платних кейсів немає.

| Запит | Що робить |
|---|---|
| `GET /api/health` | перевіряє Worker і D1 |
| `GET /api/products` | товари для демо |
| `POST /api/me`, `/api/daily` | профіль, подарунок дня |
| `POST /api/payments/stars/create-invoice` | `{item_id}` → `{order_id, link}` |
| `POST /api/payments/status` | `{order_id}` → `{status}` |
| `POST /api/telegram/webhook` | події Telegram, із секретним заголовком |

Усі `POST`, крім webhook, вимагають `Authorization: tma <initData>`.

Секрети (лише в Cloudflare): `BOT_TOKEN`, `ALLOWED_TG_IDS` (Telegram ID через кому, решта отримує 403), `WEBHOOK_SECRET` (лише для справжньої оплати).

`PAYMENTS` у `wrangler.jsonc`: `demo`. Рахунки й webhook працюють лише за значення `live`.

Перевірка: `npm install`, `npm test`. Схема замовлень: `schema.sql`, та сама міграція `migrations/0003_orders.sql`.
