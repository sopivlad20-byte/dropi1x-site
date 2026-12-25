export const HTML = `<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><title>DROPI1X · тест</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0 auto;max-width:480px;padding:20px 16px;background:#0f111a;color:#f7f7ff;font:500 16px/1.45 system-ui,sans-serif}
h1{font-size:24px;margin:0}h2{font-size:18px;margin:28px 0 12px}p{margin:8px 0}.mut{color:#9aa1bf}
button{width:100%;min-height:52px;margin-top:16px;border:0;border-radius:14px;background:#4f63f0;color:#fff;font:600 17px system-ui;cursor:pointer}
button:disabled{background:#1f2333;color:#9aa1bf}button:focus-visible{outline:2px solid #aab4ff;outline-offset:2px}
#inv{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}#inv div{background:#171a27;border-radius:14px;padding:10px;text-align:center;font-size:14px}
#inv img{width:100%;aspect-ratio:1;object-fit:contain}[hidden]{display:none}
dialog{width:min(420px,calc(100% - 32px));border:1px solid #2a2f44;border-radius:18px;background:#171a27;color:inherit;padding:20px}dialog::backdrop{background:#05060cc9}.alt{background:#1f2333;margin-top:8px}
</style></head><body>
<h1>DROPI1X</h1><p class="mut">Тестова версія. Предмети демонстраційні й нічого не коштують.</p>
<p id="msg" role="status">Завантаження…</p>
<main id="app" hidden><button id="day">Відкрити подарунок дня</button><h2>Колекція</h2><div id="inv"></div></main>
<section><h2>Магазин</h2><p class="mut" id="note">Демонстрація оплати. Зірки не списуються, товар не видається.</p><div id="shop"></div></section>
<script src="https://telegram.org/js/telegram-web-app.js"></script><script src="/payments.js"></script><script src="/app.js"></script>
</body></html>`;

export const APP = `const $ = id => document.getElementById(id), tg = window.Telegram && Telegram.WebApp;
const IMG = 'https://sopivlad20-byte.github.io/dropi1x-site/i/';
let left = 0, real = false;
const say = t => { $('msg').textContent = t; };
const tick = () => {
  const b = $('day'), z = n => String(n).padStart(2, '0');
  b.disabled = left > 0;
  b.textContent = left > 0 ? 'Наступний через ' + z(left / 3600 | 0) + ':' + z((left / 60 | 0) % 60) + ':' + z(left % 60) : 'Відкрити подарунок дня';
};
const show = d => {
  left = d.dailyIn; tick(); $('app').hidden = false;
  $('inv').replaceChildren(...d.inventory.map(i => {
    const e = document.createElement('div'), m = new Image();
    m.src = IMG + i.id + '.webp'; m.alt = '';
    e.append(m, i.name + (i.n > 1 ? ' ×' + i.n : ''));
    return e;
  }));
  real = true; $('note').textContent = 'Закритий тест. Зірки списуються справжні, TON іде в тестовій мережі.';
  $('shop').replaceChildren(...d.products.flatMap(p => {
    const t = document.createElement('p'); t.textContent = p.title + (p.owned ? ' · куплено' : '');
    const b = (name, how) => { const e = document.createElement('button'); e.textContent = name; e.onclick = () => buy(how, p.id); return e; };
    return p.owned ? [t] : [t, b(p.stars + ' ⭐ Telegram Stars', 'stars'), b(p.ton + ' TON', 'ton')];
  }));
  if (!d.inventory.length) $('inv').textContent = 'Поки порожньо';
};
const ERR = { not_configured: 'Сервер працює, але бота ще не підключено.', unauthorized: 'Telegram не підтвердив вхід. Закрийте й відкрийте гру знову.', server: 'Помилка сервера. Спробуйте пізніше.' };
const call = async path => {
  const r = await fetch(path, { method: 'POST', headers: { Authorization: 'tma ' + tg.initData } }), d = await r.json();
  if (d.player) show(d);
  if (d.win) say('Ви отримали: ' + d.win.name);
  else if (d.error === 'closed_test') say('Це закритий тест. Ваш Telegram ID: ' + d.id);
  else if (d.error && d.error !== 'too_early') say(ERR[d.error] || ERR.server);
  else say('Вітаємо, ' + d.player.name + '!');
};
const run = path => call(path).catch(() => say('Немає звʼязку з сервером.'));
const PAID = { paid: 'Оплату підтверджено.', pending: 'Платіж обробляється. Перевіримо ще раз, коли відкриєте гру.', cancelled: 'Оплату скасовано.', failed: 'Оплата не пройшла.' };
const buy = async (how, id) => {
  const all = [...document.querySelectorAll('#shop button')];
  all.forEach(e => { e.disabled = true; }); say('Очікуємо оплату…');
  let t;
  try { t = PAID[await DropiPayments[how](id)]; } catch (e) { t = e.text || 'Не вдалося оплатити. Спробуйте ще раз.'; }
  await run('/api/me'); all.forEach(e => { e.disabled = false; }); say(t);
};
const demo = async () => {
  const { products } = await (await fetch('/api/products')).json();
  if (!real) $('shop').replaceChildren(...products.map(p => {
    const e = document.createElement('button');
    e.textContent = p.title + ' · ' + p.stars + ' ⭐ (демо)';
    e.onclick = async () => say(await DropiPayments.demo(p) === 'demo' ? 'Демо-оплату завершено. Зірки не списано.' : 'Демо-оплату скасовано.');
    return e;
  }));
};
demo().catch(() => {});
$('day').onclick = () => { $('day').disabled = true; run('/api/daily').finally(tick); };
setInterval(() => { if (left > 0) { left--; tick(); } }, 1000);
if (tg && tg.initData) { tg.ready(); tg.expand(); DropiPayments.resume().catch(() => {}).then(() => run('/api/me')); } else say('Відкрийте гру через Telegram.');
`;
