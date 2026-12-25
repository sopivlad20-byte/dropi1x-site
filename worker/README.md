# DROPI1X Worker: етап 1, закритий тест

Окремо від сайту на GitHub Pages. Немає платежів, балансу, виведення, ставок і платних кейсів. Предмети демонстраційні, без цін.

- `GET /` тестова сторінка, `GET /health` стан
- `POST /api/me` профіль, `POST /api/daily` безкоштовний подарунок раз на 24 години. Обидва вимагають `Authorization: tma <initData>`

Секрети (Cloudflare → Workers → dropi1x → Settings → Variables and Secrets, тип Secret):

- `BOT_TOKEN`: без нього вхід закритий для всіх (503)
- `ALLOWED_TG_IDS`: Telegram ID через кому. Решта отримує 403

Перевірка: `npm install`, потім `npm test`.
