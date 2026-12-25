export const HTML = `<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><title>DROPI1X · тест</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0 auto;max-width:480px;padding:16px;background:#0f111a;color:#f7f7ff;font:500 16px/1.45 system-ui,sans-serif}
header{display:flex;align-items:center;gap:10px}h1{font-size:22px;margin:0;flex:1}h2{font-size:18px;margin:28px 0 12px}p{margin:8px 0}.mut{color:#9aa1bf}
button{width:100%;min-height:52px;margin-top:12px;border:0;border-radius:14px;background:#4f63f0;color:#fff;font:600 17px system-ui;cursor:pointer}
header button{width:auto;min-height:44px;margin:0;padding:0 16px;font-size:16px}#bal{font-weight:700;white-space:nowrap}
button:disabled{background:#1f2333;color:#9aa1bf}button:focus-visible{outline:2px solid #aab4ff;outline-offset:2px}
#inv{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}#inv div{background:#171a27;border-radius:14px;padding:10px;text-align:center;font-size:14px}
#inv img{width:100%;aspect-ratio:1;object-fit:contain}[hidden]{display:none!important}
dialog{width:min(420px,calc(100% - 32px));border:1px solid #2a2f44;border-radius:18px;background:#171a27;color:inherit;padding:20px}dialog::backdrop{background:#05060cc9}dialog h2{margin-top:0}
.alt{background:#1f2333}.row{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px}.row button{background:#1f2333;padding:0 4px}.row button[aria-pressed=true]{background:#2c3677;box-shadow:inset 0 0 0 2px #7f8dff}
#addr{overflow-wrap:anywhere;font-size:14px}
</style></head><body>
<header><h1>DROPI1X</h1><span id="bal">0 ⭐</span><button id="open">Поповнити</button></header>
<p id="msg" role="status">Завантаження…</p><p class="mut" id="note"></p>
<main id="app" hidden><button id="day">Відкрити подарунок дня</button><h2>Колекція</h2><div id="inv"></div></main>
<section><h2>Магазин</h2><div id="shop"></div></section>
<dialog id="top"><h2>Поповнити баланс</h2>
<div class="row" id="how"><button data-v="stars" aria-pressed="true">Telegram Stars</button><button data-v="ton" aria-pressed="false">TON Connect</button></div>
<div class="row" id="packs"></div>
<div id="ton" hidden><p class="mut" id="addr"></p><button class="alt" id="wal">Підключити гаманець</button></div>
<button id="pay"></button><button class="alt" id="shut">Закрити</button></dialog>
<script src="https://telegram.org/js/telegram-web-app.js"></script><script src="/payments.js"></script><script src="/app.js"></script>
</body></html>`;

export const APP = `const $ = id => document.getElementById(id), tg = window.Telegram && Telegram.WebApp, inTg = !!(tg && tg.initData);
const IMG = 'https://sopivlad20-byte.github.io/dropi1x-site/i/';
let left = 0, items = [], real = false, how = 'stars', pack = 'topup_1', wallet = '';
const say = t => { $('msg').textContent = t; };
const button = (text, onclick) => Object.assign(document.createElement('button'), { textContent: text, onclick });
const price = (p, m) => m === 'ton' ? p.ton + ' TON' : p.stars + ' ⭐';
const tick = () => {
  const b = $('day'), z = n => String(n).padStart(2, '0');
  b.disabled = left > 0;
  b.textContent = left > 0 ? 'Наступний через ' + z(left / 3600 | 0) + ':' + z((left / 60 | 0) % 60) + ':' + z(left % 60) : 'Відкрити подарунок дня';
};
const show = d => {
  left = d.dailyIn; tick(); $('app').hidden = false;
  $('bal').textContent = d.balance + ' ⭐';
  $('inv').replaceChildren(...d.inventory.map(i => {
    const e = document.createElement('div'), m = new Image();
    m.src = IMG + i.id + '.webp'; m.alt = '';
    e.append(m, i.name + (i.n > 1 ? ' ×' + i.n : ''));
    return e;
  }));
  if (!d.inventory.length) $('inv').textContent = 'Поки порожньо';
  shop(new Set(d.products.filter(p => p.owned).map(p => p.id)));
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

/* ---------- оплата ---------- */
const PAID = { paid: 'Оплату підтверджено.', pending: 'Платіж обробляється. Перевіримо ще раз, коли відкриєте гру.', cancelled: 'Оплату скасовано.', failed: 'Оплата не пройшла.' };
let busy = false;
const buy = async (method, p) => {
  if (busy) return;
  busy = true; $('top').close();
  let t;
  try {
    if (!real) t = await DropiPayments.demo(p) === 'demo' ? 'Демо-оплату завершено. Зірки не списано.' : 'Демо-оплату скасовано.';
    else { say('Очікуємо оплату…'); t = PAID[await DropiPayments[method](p.id)]; }
  } catch (e) { console.error(e); t = e.text || 'Не вдалося оплатити. Спробуйте ще раз.'; }
  if (real) await run('/api/me');
  busy = false; say(t);
};
const shop = owned => $('shop').replaceChildren(...items.filter(p => !p.credit).flatMap(p => {
  const t = document.createElement('p'); t.textContent = p.title + (owned.has(p.id) ? ' · куплено' : '');
  return owned.has(p.id) ? [t] : [t, button(price(p, 'stars') + ' Telegram Stars', () => buy('stars', p))];
}));
const sheet = () => {
  document.querySelectorAll('#how button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === how));
  const packs = items.filter(p => p.credit), p = packs.find(p => p.id === pack);
  $('packs').replaceChildren(...packs.map(x => {
    const b = button(x.credit + ' ⭐', () => { pack = x.id; sheet(); });
    b.setAttribute('aria-pressed', x.id === pack); return b;
  }));
  $('ton').hidden = how !== 'ton';
  $('addr').textContent = wallet ? 'Гаманець: ' + wallet : 'Тестова мережа. Увімкніть Testnet у Tonkeeper або Telegram Wallet.';
  $('wal').textContent = wallet ? 'Відключити гаманець' : 'Підключити гаманець';
  $('pay').textContent = p ? 'Оплатити ' + price(p, how) : 'Оплатити'; $('pay').disabled = !p;
};
let watching;
const watch = () => watching ??= DropiPayments.wallet(a => { wallet = a; sheet(); }).then(a => { wallet = a; sheet(); })
  .catch(() => { watching = null; $('addr').textContent = 'TON Connect не завантажився. Спробуйте ще раз.'; });
$('open').onclick = () => { sheet(); $('top').showModal(); };
$('shut').onclick = () => $('top').close();
$('how').onclick = e => { if (!e.target.dataset.v) return; how = e.target.dataset.v; sheet(); if (how === 'ton') watch(); };
$('pay').onclick = () => buy(how, items.find(p => p.id === pack));
$('wal').onclick = async () => {
  if (wallet) return DropiPayments.disconnectWallet();
  $('top').close(); // вікно TON Connect інакше опиниться під цим
  try { if (await DropiPayments.connectWallet()) { say('Гаманець підключено.'); sheet(); $('top').showModal(); } }
  catch (e) { console.error(e); say(e.text || 'Не вдалося підключити гаманець.'); }
};

/* ---------- старт ---------- */
$('day').onclick = () => { $('day').disabled = true; run('/api/daily').finally(tick); };
setInterval(() => { if (left > 0) { left--; tick(); } }, 1000);
(async () => {
  if (inTg) { tg.ready(); tg.expand(); } else say('Відкрийте гру через Telegram.');
  try {
    const d = await (await fetch('/api/products')).json();
    items = d.items; real = d.live && inTg;
  } catch { return say('Немає звʼязку з сервером.'); }
  $('note').textContent = real ? 'Закритий тест. Зірки списуються справжні, TON іде в тестовій мережі.' : 'Демонстрація. Зірки не списуються.';
  shop(new Set()); sheet();
  if (!inTg) return;
  await run('/api/me');
  if (real) { await DropiPayments.resume().catch(() => {}); run('/api/me'); }
})();
`;
