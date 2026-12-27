// Адмін-панель. Сторінка сама нічого не знає: усі дані й дії перевіряє сервер за ADMIN_TG_IDS.
export const ADMIN_HTML = `<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><title>DROPI1X · Адмін-панель</title>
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
#nav{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;background:#171a27;border-radius:16px;padding:6px;margin-top:14px}#nav button{background:none;color:#9aa1bf}#nav [aria-pressed=true]{background:linear-gradient(135deg,#5a6bff,#8a4bff);color:#fff}
[hidden]{display:none!important}.pick{display:flex;gap:8px;overflow-x:auto;margin:14px 0 0;scrollbar-width:none}.pick button{flex:1 0 auto;min-height:44px}.pick [aria-pressed=true]{background:#2c3677;box-shadow:inset 0 0 0 2px #7f8dff}
.kpi{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}.kpi div{background:#171a27;border-radius:16px;padding:14px}.kpi b{display:block;font-size:24px;font-variant-numeric:tabular-nums;margin:2px 0}.kpi span,.lead span{color:#9aa1bf;font-size:14px}.kpi .hot{background:linear-gradient(135deg,#29307a,#4a2a8c)}.kpi .hot span{color:#cfd4ff}
section h2{margin:24px 0 10px}.lead{display:flex;align-items:center;gap:12px;background:#171a27;border-radius:16px;padding:10px 14px 10px 10px;margin-top:8px}.lead img{width:50px;height:50px;border-radius:13px;object-fit:cover}.lead b{display:block;font-size:17px}.lead em{margin-left:auto;font:700 17px system-ui;font-variant-numeric:tabular-nums;white-space:nowrap}
.gm{background:#171a27;border-radius:16px;padding:12px;margin-top:10px}.gm .hd{display:flex;align-items:center;gap:12px}.gm img{width:46px;height:46px;border-radius:12px;object-fit:cover}.gm .hd b{font-size:17px}.gm .hd em{margin-left:auto;font:700 17px system-ui;font-variant-numeric:tabular-nums}.bar{height:9px;border-radius:9px;background:#5b2438;overflow:hidden;margin:12px 0 5px}.bar i{display:block;height:100%;background:#3fcf86}.ln{display:flex;justify-content:space-between;gap:8px;font-size:14px;font-variant-numeric:tabular-nums}.g{color:#4fe08e}.r{color:#ff8c9b}
.ch{display:flex;align-items:flex-end;gap:5px;height:120px;background:#171a27;border-radius:16px;padding:22px 12px 8px}.ch div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;font-size:11px;color:#9aa1bf;font-variant-numeric:tabular-nums}.ch i{display:block;width:100%;min-height:3px;border-radius:5px 5px 2px 2px;background:linear-gradient(#8a6bff,#5a6bff);margin:3px 0 5px}
.ck{display:flex;align-items:center;gap:10px;min-height:44px;margin-top:8px;color:#c9cee6}.ck input{width:20px;height:20px;accent-color:#7a6bff}#sum{width:100%;height:56px;border-radius:14px;border:1px solid #2f3550;background:#0b0d15;color:#fff;font:700 22px system-ui;padding:0 16px;margin-top:8px}.big{width:100%;min-height:54px;margin-top:12px;font-size:17px;background:linear-gradient(135deg,#5a6bff,#8a4bff)}
</style></head><body>
<header><h1>Адмін-панель</h1><button id="back">До гри</button></header>
<div id="nav"><button data-s="an">Аналітика</button><button data-s="ts">Тест</button><button data-s="wd">Виводи</button></div>
<section id="an"><p class="mut">Завантаження…</p></section>
<section id="ts" hidden><h2>Поповнити собі баланс</h2><p class="mut">Безкоштовні зірки для перевірки ігор. Отримує лише твій акаунт. Грати ними можна, вивести не можна.</p>
<div class="pick" id="qk"></div><label for="sum" class="mut" style="display:block;margin-top:14px">Своя сума</label><input id="sum" type="number" inputmode="numeric" min="1" max="1000000" value="1000"><button class="big" id="add">Додати 1 000 ⭐</button><p id="tsm" role="status"></p></section>
<section id="wd" hidden>
<p id="msg" role="status">Завантаження…</p><p class="mut sm" id="wal"></p>
<div id="tabs"></div><div id="list"></div></section><dialog id="dlg"></dialog>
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

/* Аналітика */
const GN = { case: ['Кейси', 'cs'], up: ['Апгрейд', 'up'], road: ['Бегемот', 'road'], rocket: ['Ракета', 'rocket'], storm: ['Шторм', 'storm'], flight: ['Рейс', 'flight'], house: ['Особняк', 'house'], mines: ['Міни', 'mines'], bj: ['Блекджек', 'bj'], plinko: ['Plinko', 'plinko'], merge: ['Злиття', 'merge'], arena: ['Арена', 'arena'] };
const num = n => Math.round(n || 0).toLocaleString('uk-UA'), pct = x => (x * 100).toFixed(0) + ' %', FEW = 10;
let days = 7, me = false, sort = 'n', D = null;
const pics = (l, cur, set) => { const p = el('div', null, 'pick'); p.append(...l.map(([k, t]) => { const b = btn(t, () => set(k)); b.setAttribute('aria-pressed', k === cur); return b; })); return p; };
const pic = g => { const i = el('img'); i.src = '/g/' + GN[g][1] + '.webp'; i.alt = ''; return i; };
const kpi = (t, v, s, hot) => { const d = el('div', null, hot ? 'hot' : ''); d.append(el('span', t), el('b', v), el('span', s)); return d; };
const lead = (t, x, v, cls) => { const d = el('div', null, 'lead'), m = el('div'); m.append(el('span', t), el('b', GN[x.game][0])); d.append(pic(x.game), m, el('em', v, cls)); return d; };
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + num(Math.abs(n));
const drawStats = () => {
  const s = $('an'), G = D.games.map(x => ({ ...x, win: x.wins / x.n, rtp: x.back / x.bet, own: x.bet - x.back })), T = D.topups, o = D.out, P = D.players, per = { 1: 'за сьогодні', 7: 'за 7 днів', 30: 'за 30 днів', 0: 'за весь час' }[days];
  const all = G.reduce((a, x) => ({ n: a.n + x.n, bet: a.bet + x.bet, back: a.back + x.back }), { n: 0, bet: 0, back: 0 }), by = f => [...G].sort((a, b) => f(b) - f(a)), en = G.filter(x => x.n >= FEW), pickBy = f => [...en].sort((a, b) => f(b) - f(a))[0];
  const k = el('div', null, 'kpi');
  k.append(kpi('Гравців ' + per, num(P.active), 'нових ' + num(P.fresh) + ', усього ' + num(P.total), 1), kpi('Зараз у грі', num(P.online), 'VIP-пасів активно: ' + num(D.vip), 1),
    kpi('Поповнили', num(T.stars) + ' ⭐', num(T.n) + ' разів. Stars ' + num(T.xtr) + ', TON ' + num(T.ton)), kpi('Вивели', num(o.paid?.stars) + ' ⭐', 'чекають: ' + num((o.pending?.stars || 0) + (o.approved?.stars || 0)) + ' ⭐'),
    kpi('Зіграно ігор', num(all.n), 'поставлено ' + num(all.bet) + ' ⭐'), kpi('Повернулось гравцям', all.bet ? pct(all.back / all.bet) : '—', 'ігри лишили собі ' + signed(all.bet - all.back) + ' ⭐'),
    kpi('Можуть вивести зараз', num(D.owed.stars) + ' ⭐', '≈ ' + num(D.owed.stars / 100) + ' TON'), kpi('Подарунки на вивід', num(D.owed.gifts) + ' ⭐', 'якщо їх продадуть'));
  const l = [el('h2', 'Головне')];
  if (G.length) {
    const a = by(x => x.n); l.push(lead('Найбільше грають', a[0], num(a[0].n) + ' ігор')); if (a.length > 1) l.push(lead('Найменше грають', a.at(-1), num(a.at(-1).n) + ' ігор'));
    const none = Object.keys(GN).filter(g => !G.some(x => x.game === g)); if (none.length) l.push(el('p', 'Ще не грали: ' + none.map(g => GN[g][0]).join(', '), 'mut sm'));
    if (en.length) { const w = pickBy(x => x.win), z = pickBy(x => -x.win), p = pickBy(x => x.own), q = pickBy(x => -x.own); l.push(lead('Найчастіше виграють', w, pct(w.win), 'g')); if (z !== w) l.push(lead('Найчастіше програють', z, pct(1 - z.win), 'r')); l.push(lead(p.own >= 0 ? 'Найбільше заробляє' : 'Найменше втрачає', p, signed(p.own) + ' ⭐', p.own >= 0 ? 'g' : 'r')); if (q.own < 0 && q !== p) l.push(lead('Найбільше віддає гравцям', q, signed(q.own) + ' ⭐', 'r')); }
    else l.push(el('p', 'Щоб порівняти, де виграють частіше, треба хоча б ' + FEW + ' ігор в одному режимі.', 'mut sm'));
  } else l.push(el('p', 'Ігор ' + per + ' ще не було.', 'mut'));
  const mx = Math.max(1, ...D.byDay.map(x => x.n)), ch = el('div', null, 'ch');
  ch.append(...D.byDay.map(x => { const d = el('div'), b = el('i'); b.style.height = x.n / mx * 70 + '%'; d.title = x.n + ' ігор, гравців ' + x.users; d.append(el('span', x.n || ''), b, el('span', new Date(x.d * 864e5).getUTCDate())); return d; }));
  const f = { n: x => x.n, win: x => x.win, lose: x => -x.win, own: x => x.own }[sort], rows = by(f).map(x => {
    const c = el('div', null, 'gm'), h = el('div', null, 'hd'), t = el('div'), b = el('div', null, 'bar'), i = el('i'), a = el('div', null, 'ln'), z = el('div', null, 'ln mut');
    t.append(el('b', GN[x.game][0]), el('div', num(x.n) + ' ігор · гравців ' + num(x.users), 'mut sm')); h.append(pic(x.game), t, el('em', signed(x.own) + ' ⭐', x.own >= 0 ? 'g' : 'r'));
    i.style.width = x.win * 100 + '%'; b.append(i); a.append(el('span', 'Виграли ' + num(x.wins) + ' · ' + pct(x.win), 'g'), el('span', 'Програли ' + num(x.n - x.wins) + ' · ' + pct(1 - x.win), 'r'));
    z.append(el('span', 'Ставки ' + num(x.bet) + ' ⭐, назад ' + pct(x.rtp)), el('span', 'Макс. ' + num(x.best) + ' ⭐')); c.append(h, b, a, z); return c; });
  const tp = D.top.map(x => { const c = el('button', null, 'lead'), m = el('div'); c.style.cssText = 'width:100%;text-align:left;padding-left:14px'; m.append(el('b', x.name || 'Гравець'), el('span', num(x.n) + ' ігор · ставки ' + num(x.bet) + ' ⭐')); c.append(m, el('em', signed(x.back - x.bet) + ' ⭐', x.back >= x.bet ? 'g' : 'r')); c.onclick = () => person(x.id); return c; });
  const ck = el('label', null, 'ck'), cb = el('input'); cb.type = 'checkbox'; cb.checked = me; cb.onchange = () => { me = cb.checked; loadStats(); }; ck.append(cb, 'Рахувати й мої тестові ігри');
  s.replaceChildren(pics([[1, 'Сьогодні'], [7, '7 днів'], [30, '30 днів'], [0, 'Увесь час']], days, v => { days = v; loadStats(); }), ck, k, ...l, el('h2', 'Ігри за 14 днів'), ch,
    ...(G.length ? [el('h2', 'Усі режими'), pics([['n', 'Популярні'], ['win', 'Де виграють'], ['lose', 'Де програють'], ['own', 'Заробіток']], sort, v => { sort = v; drawStats(); }), el('p', 'Число праворуч: скільки гра лишила собі (+) або віддала гравцям (−). Безкоштовні кейси сюди не входять, бонусні зірки входять.', 'mut sm'), ...rows, el('h2', 'Хто грає найбільше'), ...tp] : []));
};
const loadStats = async () => { try { D = await P.api('admin/stats', { days, me }); drawStats(); } catch (e) { $('an').replaceChildren(el('p', e.text || 'Немає звʼязку з сервером.')); } };

/* Тестові зірки */
const sumOk = () => { const n = Number($('sum').value); return Number.isInteger(n) && n >= 1 && n <= 1e6 ? n : 0; }, paint = () => { const n = sumOk(); $('add').textContent = n ? 'Додати ' + num(n) + ' ⭐' : 'Від 1 до 1 000 000'; $('add').disabled = !n; };
$('qk').append(...[100, 1000, 10000, 100000].map(n => btn(num(n), () => { $('sum').value = n; paint(); }))); $('sum').oninput = paint; paint();
$('add').onclick = async () => { const n = sumOk(); if (!n) return; $('add').disabled = true; try { const d = await P.api('admin/gift', { n }); $('tsm').textContent = 'Додано ' + num(d.added) + ' ⭐. Тестових зірок зараз: ' + num(d.bonus) + '.'; } catch (e) { $('tsm').textContent = e.text || 'Не вийшло. Спробуйте ще раз.'; } paint(); };

let wdOn = false;
const openWd = () => { if (wdOn) return; wdOn = true; load().then(() => {
  say('Перекази йдуть у тестовій мережі.');
  const w = a => { $('wal').textContent = a ? 'Ваш гаманець: ' + a : 'Гаманець підключиться під час виплати.'; };
  P.wallet(w).then(w).catch(() => {});
}).catch(e => { wdOn = false; fail(e); }); };
const show = v => { for (const b of $('nav').children) { b.setAttribute('aria-pressed', b.dataset.s === v); $(b.dataset.s).hidden = b.dataset.s !== v; } if (v === 'an') loadStats(); if (v === 'wd') openWd(); };
for (const b of $('nav').children) b.onclick = () => show(b.dataset.s);
show('an');
`;
