/* DROPI1X: реальний баланс, поповнення, заявки на вивід та історія. Дані веде Worker (D1).
   Вмикається window.DROPI.wallet у config.js; без нього файл нічого не робить.
   Ігри користуються цим самим балансом; результат кожної гри рахує сервер (worker/src/games.js). */
(() => {
  if (!window.DROPI?.wallet) return;
  const load = src => new Promise((ok, no) => { const e = document.createElement('script'); e.src = src; e.onload = ok; e.onerror = no; document.head.append(e); });
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`), short = a => a.slice(0, 6) + '…' + a.slice(-6);
  const KIND = { topup: 'Поповнення', purchase: 'Покупка', withdrawal: 'Вивід', pass: 'VIP-пас', referral: 'Реферальний бонус' };
  const GAME = { case: 'Кейси', up: 'Апгрейд', road: 'Бегемот', rocket: 'Ракета', storm: 'Шторм', flight: 'Рейс', house: 'Особняк', mines: 'Міни', bj: 'Блекджек', plinko: 'Plinko', merge: 'Злиття', arena: 'Арена' };
  const STATE = { paid: 'Виконано', pending: 'Очікує підтвердження', approved: 'Виплачується', rejected: 'Відхилено, зірки повернуто', failed: 'Повернуто' };
  const DONE = { paid: 'Оплату підтверджено', pending: 'Платіж обробляється. Баланс оновиться автоматично', cancelled: 'Оплату скасовано', failed: 'Оплата не пройшла' };
  let ui, P, d = null, err = '', tab = 'in', how = 'stars', amt = '10', wal = '', watching, sum = '', to = '', busy = false, isOpen = false, ask = false;

  const draw = () => {
    const w = document.getElementById('wb');
    if (w) w.textContent = d ? w.textContent : '0';
    if (isOpen && document.getElementById('dlg').open) sheet();
  };
  const refresh = async () => {
    try { d = await P.api('wallet'); err = ''; ui.sync(d); if (d.free) ui.toast('+' + ui.f(d.free) + ' безкоштовних зірок'); } catch (e) { err = e.text || 'Немає звʼязку з сервером.'; }
    draw();
  };
  // Сума поповнення: будь-яке ціле число. Остаточно перевіряє сервер.
  const MIN = () => how === 'ton' ? 100 : 10, MAX = 1e6, okAmt = () => /^\d+$/.test(amt) && +amt >= MIN() && +amt <= MAX;
  const payText = () => okAmt() ? 'Оплатити ' + (how === 'ton' ? +(amt * d.tonPerStar).toFixed(2) + ' TON' : ui.f(+amt) + ' ⭐') : +amt > MAX ? 'Найбільше 1 000 000 ⭐' : `Найменше ${MIN()} ⭐`;
  const seg = (l, cur, a) => `<div class="seg">${l.map(([k, n]) => `<button class="${k === cur ? 'on' : ''}" data-a="${a}" data-v="${k}" aria-pressed="${k === cur}">${n}</button>`).join('')}</div>`;
  const connect = () => `<button class="btn alt w" style="margin-top:12px" data-a="wcon">${wal ? 'Відключити гаманець' : 'Підключити гаманець'}</button>${wal ? `<p class="mut num" translate="no" style="font-size:14px;text-align:center;margin-top:8px">${esc(short(wal))}</p>` : ''}`;
  const closed = () => '<p style="text-align:center;font-size:17px;margin:20px 0 6px">Поповнення й вивід ще не відкрито.</p>';
  const VIEW = {
    in() {
      if (!d.pay) return closed();
      if (!d.topup) return `<p style="text-align:center;font-size:18px;font-weight:700;margin:20px 0 8px">Поповнення ще закрито</p><p class="mut" style="text-align:center">Грайте безкоштовно: щодня даємо до 1 000 зірок</p>${d.freeIn ? `<p class="num" style="text-align:center;margin-top:12px">Наступні зірки: ${new Date(Date.now() + d.freeIn * 1e3).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>` : ''}`;
      return seg([['stars', 'Telegram Stars'], ['ton', 'TON Connect']], how, 'whow')
        + `<label class="mut" for="wamt" style="display:block;margin:14px 0 8px">Скільки зірок поповнити</label><input type="number" id="wamt" min="${MIN()}" max="${MAX}" step="1" inputmode="numeric" value="${esc(amt)}">`
        + `<div class="row" style="margin-top:10px;gap:8px">${(how === 'ton' ? [100, 500, 1000, 5000] : [10, 50, 100, 500, 1000]).map(n => `<button class="chip num" style="flex:1;padding:0" data-a="wpk" data-v="${n}">${ui.f(n)}</button>`).join('')}</div>`
        + (how === 'ton' ? connect() : '')
        + `<button class="btn big w" style="margin-top:12px" id="wpb" data-a="wpay" ${busy || !okAmt() ? 'disabled' : ''}>${payText()}</button>`
        + `<p class="mut" style="font-size:14px;text-align:center;margin-top:12px">${how === 'ton' ? 'Справжня мережа TON, спишуться реальні гроші' : 'Спишуться справжні зірки Telegram'}</p><p class="mut" style="font-size:14px;text-align:center;margin-top:4px">Мінімальне поповнення: ${MIN()} ⭐</p>`;
    },
    out() {
      if (!d.pay) return closed();
      if (!d.withdraw) return '<p class="mut">Вивід зараз недоступний.</p>';
      return `<label class="mut" for="wsum" style="display:block;margin-bottom:8px">Скільки зірок вивести</label><input type="number" id="wsum" min="${d.minWithdraw}" max="${d.balance}" inputmode="numeric" value="${esc(sum)}">
        <p class="mut num" style="font-size:14px;margin-top:8px">Мінімальний вивід: ${ui.f(d.minWithdraw)} ⭐</p>
        <p class="num" id="wget" style="margin:8px 0 14px"></p><label class="mut" for="wto" style="display:block;margin-bottom:8px">Адреса гаманця TON</label><input type="text" id="wto" translate="no" autocomplete="off" spellcheck="false" style="font-size:15px" value="${esc(to || wal)}">
        ${connect()}<button class="btn big w" style="margin-top:12px" data-a="wreq" ${busy || d.balance < d.minWithdraw ? 'disabled' : ''}>Створити заявку</button>
        <p class="mut" style="font-size:14px;text-align:center;margin-top:12px">Зірки спишуться одразу. Заявку перевіряє адміністратор, виплата приходить у TON.</p>`;
    },
    log() {
      return d.history.map(h => `<div class="pl num" style="gap:10px"><span style="flex:1;min-width:0"><b>${KIND[h.kind]}</b><br><span class="mut" style="font-size:14px">${STATE[h.status]} · ${new Date(h.created_at.replace(' ', 'T') + 'Z').toLocaleDateString()}</span></span><b>${h.stars ? (h.stars > 0 ? '+' : '') + h.stars + ' ⭐' : esc(h.amount) + ' ⭐'}</b></div>`).join('') 
        + (d.rounds.length ? '<h3 style="margin:18px 0 8px">Ігри</h3>' + d.rounds.map(g => { const w = g.items.length ? '🎁' : g.payout ? '+' + ui.f(g.payout) + ' ⭐' : '0 ⭐'; return `<div class="pl num" style="gap:10px"><span style="flex:1;min-width:0"><b>${GAME[g.game]}</b><br><span class="mut" style="font-size:14px">${g.bet ? 'Ставка ' + ui.f(g.bet) + ' ⭐ · ' : ''}${new Date(g.at * 1e3).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></span><b style="color:${g.payout > g.bet || g.items.length ? 'var(--ok)' : 'var(--mut)'}">${w}</b></div>`; }).join('') : '')
        || '<p class="mut" style="text-align:center;padding:20px 0">Операцій ще немає</p>';
    },
  };
  const got = () => { const e = document.getElementById('wget'), n = Math.floor(+sum); if (e) e.textContent = n > 0 ? 'Отримаєте ' + +(n * d.tonPerStar).toFixed(2) + ' TON' : ''; };
  const sheet = () => {
    isOpen = true;
    if (!d) return ui.sheet('Гаманець', `<p class="mut">${err || 'Завантаження…'}</p>`);
    ui.sheet('Гаманець', `<p class="num" style="font:800 34px var(--h);text-align:center;margin:0 0 16px">${ui.f(d.play)} ⭐</p>${d.bonus ? `<p class="mut num" style="text-align:center;margin:-10px 0 16px;font-size:14px">Вивести можна ${ui.f(d.balance)} ⭐<br>Бонусні зірки: ними можна грати, вивести не можна</p>` : ''}${seg([['in', 'Поповнити'], ['out', 'Вивести'], ['log', 'Історія']], tab, 'wtab')}<div style="margin-top:16px">${VIEW[tab]()}</div><p class="mut" style="font-size:14px;text-align:center;margin-top:14px">Ваш нік у LIVE: <b translate="no">${esc(d.nick)}</b></p>${d.admin ? `<div style="margin-top:16px;padding:14px;border:1px solid var(--line,#2a2f45);border-radius:16px"><p style="text-align:center;margin-bottom:10px"><b>${d.topup ? 'Поповнення відкрито для всіх' : 'Поповнення закрито для всіх'}</b><br><span class="mut" style="font-size:14px">Цей блок бачите лише ви</span></p><button class="btn w ${d.topup ? 'alt' : ''}" data-a="wtop" ${busy ? 'disabled' : ''}>${ask ? 'Так, підтверджую' : d.topup ? 'Закрити поповнення' : 'Відкрити поповнення'}</button></div><button class="btn alt w" style="margin-top:12px" data-a="wadm">Адмін-панель</button>` : ''}`);
    got();
  };
  const watch = () => watching ??= P.wallet(a => { wal = a; draw(); }).then(a => { wal = a; draw(); }).catch(e => { console.error(e); watching = null; ui.toast('TON Connect не завантажився'); });
  const run = async fn => {
    if (busy) return;
    busy = true;
    try { await fn(); } catch (e) { console.error(e); ui.toast(e.text || 'Не вийшло. Спробуйте ще раз'); }
    busy = false; await refresh();
  };

  const link = () => d ? 'https://t.me/Dropi1x_bot?start=ref_' + d.id : 'https://t.me/Dropi1x_bot';
  const live = async () => {
    if (document.hidden) return;
    try { const l = await P.api('live'); ui.online(l.online); ui.live(l.wins, d?.nick); } catch (e) { console.warn(e); }
  };

  const actions = {
    // Перше натискання питає, друге виконує.
    wtop: () => ask ? run(async () => { ask = false; const r = await P.api('admin/topup', { on: !d.topup }); ui.toast(r.topup ? 'Поповнення відкрито для всіх' : 'Поповнення закрито для всіх'); }) : (ask = true, sheet()),
    wtab: v => { ask = false; tab = v; sheet(); if (v === 'out') watch(); },
    whow: v => { how = v; if (+amt < MIN()) amt = String(MIN()); sheet(); if (v === 'ton') watch(); },
    wpk: v => { amt = v; sheet(); },
    // Вікно гри закриваємо: воно лежить у верхньому шарі й перекрило б TON Connect.
    wcon: async () => {
      if (wal) return P.disconnectWallet();
      ui.close();
      try { if (await P.connectWallet()) { ui.toast('Гаманець підключено'); sheet(); } } catch (e) { ui.toast(e.text || 'Не вдалося підключити гаманець'); }
    },
    wpay: () => okAmt() && run(async () => { ui.close(); ui.toast('Очікуємо оплату…'); ui.toast(DONE[await P[how]('topup_' + +amt)]); }),
    wreq: () => run(async () => {
      const stars = Number(sum), address = (to || wal).trim();
      if (!Number.isInteger(stars) || stars < 1) return ui.toast('Вкажіть цілу кількість зірок');
      if (stars < d.minWithdraw) return ui.toast('Найменша сума виводу 1 000 зірок');
      if (stars > d.balance) return ui.toast('Недостатньо зірок на балансі');
      if (!address) return ui.toast('Вкажіть адресу гаманця');
      d = await P.api('withdraw', { stars, address }); sum = ''; tab = 'log'; ui.toast('Заявку створено');
    }),
    wshr: () => { window.Telegram.WebApp.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(link()) + '&text=DROPI1X'); },
    wadm: () => { location.href = '/admin' + location.hash; },
  };
  document.addEventListener('input', e => {
    if (e.target.id === 'wamt') { amt = e.target.value.trim(); const b = document.getElementById('wpb'); if (b) { b.textContent = payText(); b.disabled = busy || !okAmt(); } }
    if (e.target.id === 'wsum') { sum = e.target.value; got(); }
    if (e.target.id === 'wto') to = e.target.value;
  });

  window.DropiWallet = {
    actions, link, data: () => d,
    win() {}, // виграші у LIVE тепер записує сервер
    pass: () => run(async () => { if (!d) return ui.toast('Відкрийте гру через Telegram'); d = await P.api('pass'); ui.close(); ui.toast('VIP-пас активовано'); }),
    play: (op, b) => { if (!P) throw Object.assign(Error('offline'), { text: 'Немає звʼязку з сервером.' }); return P.api('play/' + op, b); },
    top(n) { if (n > 0) amt = String(Math.max(MIN(), n)); this.open('in'); },
    open(t) { if (t) tab = t; sheet(); if (d) refresh(); },
    async init(x) {
      ui = x;
      document.getElementById('dlg').addEventListener('close', () => { isOpen = ask = false; });
      try {
        await load('https://telegram.org/js/telegram-web-app.js'); await load('/payments.js'); P = window.DropiPayments;
        const tg = window.Telegram.WebApp; tg.ready(); tg.expand();
      } catch { err = 'Немає звʼязку з сервером.'; return draw(); }
      await refresh();
      if (!d) return;
      live(); setInterval(live, 60e3);
      await P.resume().catch(() => {}); refresh();
      document.addEventListener('visibilitychange', () => document.hidden || busy || !d || tab === 'out' && isOpen || refresh());
    },
  };
})();
