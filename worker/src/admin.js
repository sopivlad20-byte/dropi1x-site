// Адмін-панель. Сторінка сама нічого не знає: усі дані й дії перевіряє сервер за ADMIN_TG_IDS.
export const ADMIN_HTML = `<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><title>DROPI1X · Адмінка</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0 auto;max-width:640px;padding:16px;background:#0f111a;color:#f7f7ff;font:500 16px/1.45 system-ui,sans-serif}
header{display:flex;align-items:center;gap:10px}h1{font-size:21px;margin:0;flex:1}h2{font-size:18px;margin:0 0 4px}p{margin:6px 0}.mut{color:#9aa1bf}.sm{font-size:14px;overflow-wrap:anywhere}
button{min-height:46px;padding:0 14px;border:0;border-radius:12px;background:#1f2333;color:inherit;font:600 15px system-ui;cursor:pointer}button:disabled{opacity:.5}button:focus-visible{outline:2px solid #aab4ff;outline-offset:2px}
.main{background:#4f63f0}.bad{background:#3a1c2c;color:#ffb3c0}.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.row button{flex:1 1 auto}
#tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0}#tabs [aria-pressed=true]{background:#2c3677;box-shadow:inset 0 0 0 2px #7f8dff}
.card{background:#171a27;border-radius:14px;padding:14px;margin-top:10px}.top{display:flex;justify-content:space-between;gap:10px;font-weight:700}
.pending{color:#f2c14e}.approved{color:#8fa0ff}.paid{color:#4fe08e}.rejected,.failed{color:#ff8c9b}a{color:#aab4ff}
dialog{width:min(560px,calc(100% - 20px));max-height:88dvh;border:1px solid #2a2f44;border-radius:18px;background:#0f111a;color:inherit;padding:16px}dialog::backdrop{background:#05060cc9}
</style></head><body>
<header><h1>Заявки на вивід</h1><button id="back">До гри</button></header>
<p id="msg" role="status">Завантаження…</p><p class="mut sm" id="wal"></p>
<div id="tabs"></div><div id="list"></div><dialog id="dlg"></dialog>
<script src="https://telegram.org/js/telegram-web-app.js"></script><script src="/payments.js"></script><script src="/admin.js"></script>
</body></html>`;

export const ADMIN_APP = `const $ = id => document.getElementById(id), P = window.DropiPayments, tg = window.Telegram && Telegram.WebApp;
const NAME = { '': 'Усі', pending: 'Очікують', approved: 'На підписі', paid: 'Виплачені', rejected: 'Відхилені', failed: 'Не пройшло' };
const STATE = { pending: 'Очікує', approved: 'На підписі', paid: 'Виплачено', rejected: 'Відхилено' };
const KIND = { topup: 'Поповнення', purchase: 'Покупка', withdrawal: 'Вивід', pass: 'VIP-пас', referral: 'Реферальний бонус' };
let tab = 'pending', busy = false;
const say = t => { $('msg').textContent = t; };
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const btn = (text, fn, cls) => { const e = el('button', text, cls); e.onclick = fn; return e; };
const when = s => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' });
const ton = n => Number(n) / 1e9 + ' TON';
const txLink = h => {
  const a = el('a', 'Транзакція в мережі');
  a.href = 'https://testnet.tonviewer.com/transaction/' + [...atob(h)].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  a.target = '_blank'; a.rel = 'noopener'; return a;
};
const ask = t => tg?.isVersionAtLeast?.('6.2') ? new Promise(r => tg.showConfirm(t, r)) : confirm(t);
const guard = fn => async () => {
  if (busy) return;
  busy = true; document.querySelectorAll('#list button').forEach(b => { b.disabled = true; });
  try { await fn(); } catch (e) { console.error(e); say(e.text || 'Не вийшло. Спробуйте ще раз.'); }
  busy = false; await load().catch(() => {});
};
const confirmPaid = async id => {
  for (const end = Date.now() + 180e3; Date.now() < end; await new Promise(r => setTimeout(r, 5000))) {
    const s = await P.api('admin/confirm', { id }).then(d => d.status, () => 'approved');
    if (s === 'paid') return say('Виплату підтверджено в мережі.');
  }
  say('Переказ ще не знайдено. Пізніше натисніть «Перевірити виплату».');
};
const payOut = w => guard(async () => {
  if (!await ask('Виплатити ' + ton(w.nano) + ' гравцю ' + (w.name || w.user_id) + '?')) return;
  if (!(await P.ready())) return say('Підключіть гаманець у тестовій мережі (Testnet).');
  const o = await P.api('admin/approve', { id: w.id });
  say('Підпишіть переказ у гаманці…');
  if (!(await P.send(o))) { await P.api('admin/release', { id: w.id, cancelled: true }); return say('Підпис скасовано, заявка знову очікує.'); }
  say('Переказ надіслано, чекаємо підтвердження мережі…');
  await confirmPaid(w.id);
});
const check = w => guard(async () => { const d = await P.api('admin/confirm', { id: w.id }); say(d.status === 'paid' ? 'Виплату підтверджено в мережі.' : 'Переказ ще не знайдено.'); });
const release = w => guard(async () => { const d = await P.api('admin/release', { id: w.id }); say(d.status === 'paid' ? 'Переказ уже пройшов: заявку виплачено.' : 'Заявка знову очікує рішення.'); });
const reject = w => guard(async () => { if (!await ask('Відхилити заявку й повернути ' + w.stars + ' зірок?')) return; await P.api('admin/reject', { id: w.id }); say('Заявку відхилено, зірки повернуто.'); });

const person = async id => {
  const d = $('dlg'); d.replaceChildren(el('p', 'Завантаження…')); d.showModal();
  try {
    const u = await P.api('admin/user', { user_id: id });
    d.replaceChildren(el('h2', u.player.name || 'Гравець'), el('p', 'ID ' + u.player.id + ' · баланс ' + u.balance + ' ⭐', 'mut'),
      ...u.history.map(h => {
        const c = el('div', null, 'card'), t = el('div', null, 'top');
        t.append(el('span', KIND[h.kind] + (h.item === 'frame_gold' ? ': золота рамка' : '')), el('span', h.stars ? (h.stars > 0 ? '+' : '') + h.stars + ' ⭐' : ''));
        const s = el('p', null, 'sm'); s.append(el('span', h.kind === 'withdrawal' || h.status !== 'pending' ? { paid: 'Виконано', failed: 'Повернуто або не пройшло' }[h.status] || STATE[h.status] : 'Не оплачено', h.status), ' · ' + when(h.created_at) + ' · ' + (h.currency === 'TON' ? ton(h.amount) : h.currency === 'BAL' ? 'з балансом' : h.amount + ' Stars'));
        c.append(t, s); if (h.tx_hash) c.append(h.currency === 'TON' ? txLink(h.tx_hash) : el('p', 'ID платежу: ' + h.tx_hash, 'mut sm'));
        return c;
      }), ...(u.history.length ? [] : [el('p', 'Операцій ще немає.', 'mut')]));
  } catch (e) { d.replaceChildren(el('p', e.text || 'Не вдалося завантажити.')); }
  const r = el('div', null, 'row'); r.append(btn('Закрити', () => d.close())); d.append(r);
};
const card = w => {
  const c = el('div', null, 'card'), t = el('div', null, 'top'), r = el('div', null, 'row');
  t.append(el('span', w.stars + ' ⭐ → ' + ton(w.nano)), el('span', STATE[w.status], w.status));
  c.append(t, el('p', (w.name || 'Гравець') + ' · ID ' + w.user_id + ' · ' + when(w.created_at), 'sm'), el('p', w.address, 'mut sm'));
  if (w.tx_hash) c.append(txLink(w.tx_hash));
  if (w.status === 'pending') r.append(btn('Підтвердити і виплатити', payOut(w), 'main'), btn('Відхилити', reject(w), 'bad'));
  if (w.status === 'approved') r.append(btn('Перевірити виплату', check(w), 'main'), btn('Повернути в очікування', release(w)));
  r.append(btn('Історія гравця', () => person(w.user_id))); c.append(r); return c;
};
const load = async () => {
  const d = await P.api('admin/list', { status: tab });
  $('tabs').replaceChildren(...['pending', 'approved', 'paid', 'rejected', ''].map(k => { const b = btn(NAME[k], () => { tab = k; load().catch(fail); }); b.setAttribute('aria-pressed', k === tab); return b; }));
  $('list').replaceChildren(...d.withdrawals.map(card), ...(d.withdrawals.length ? [] : [el('p', 'Заявок немає.', 'mut')]));
};
const fail = e => { $('list').replaceChildren(); say(e.text || 'Немає звʼязку з сервером.'); };
$('back').onclick = () => { location.href = '/' + location.hash; };
if (tg) { tg.ready(); tg.expand(); }
load().then(() => {
  say('Перекази йдуть у тестовій мережі.');
  const w = a => { $('wal').textContent = a ? 'Ваш гаманець: ' + a : 'Гаманець підключиться під час виплати.'; };
  P.wallet(w).then(w).catch(() => {});
}).catch(fail);
`;
