/* DROPI1X: реальний баланс, поповнення, заявки на вивід та історія. Дані веде Worker (D1).
   Вмикається window.DROPI.wallet у config.js; без нього файл нічого не робить.
   Ігри цим балансом не користуються: вони йдуть на окремих демо-зірках. */
(() => {
  if (!window.DROPI?.wallet) return;
  const load = src => new Promise((ok, no) => { const e = document.createElement('script'); e.src = src; e.onload = ok; e.onerror = no; document.head.append(e); });
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`), short = a => a.slice(0, 6) + '…' + a.slice(-6);
  const KIND = { topup: 'Поповнення', purchase: 'Покупка', withdrawal: 'Вивід', pass: 'VIP-пас', referral: 'Реферальний бонус' };
  const STATE = { paid: 'Виконано', pending: 'Очікує підтвердження', approved: 'Виплачується', rejected: 'Відхилено, зірки повернуто', failed: 'Повернуто' };
  const DONE = { paid: 'Оплату підтверджено', pending: 'Платіж обробляється. Баланс оновиться автоматично', cancelled: 'Оплату скасовано', failed: 'Оплата не пройшла' };
  let ui, P, d = null, items = [], err = '', tab = 'in', how = 'stars', pack = 'topup_10', wal = '', watching, sum = '', to = '', busy = false, isOpen = false;

  const draw = () => {
    const w = document.getElementById('wb');
    if (w) w.textContent = d ? ui.f(d.balance) : '0';
    if (isOpen && document.getElementById('dlg').open) sheet();
  };
  const refresh = async () => {
    try { d = await P.api('wallet'); err = ''; ui.sync(d); } catch (e) { err = e.text || 'Немає звʼязку з сервером.'; }
    draw();
  };
  const seg = (l, cur, a) => `<div class="seg">${l.map(([k, n]) => `<button class="${k === cur ? 'on' : ''}" data-a="${a}" data-v="${k}" aria-pressed="${k === cur}">${n}</button>`).join('')}</div>`;
  const connect = () => `<button class="btn alt w" style="margin-top:12px" data-a="wcon">${wal ? 'Відключити гаманець' : 'Підключити гаманець'}</button>${wal ? `<p class="mut num" translate="no" style="font-size:14px;text-align:center;margin-top:8px">${esc(short(wal))}</p>` : ''}`;
  const closed = () => '<p style="text-align:center;font-size:17px;margin:20px 0 6px">Поповнення й вивід ще не відкрито.</p><p class="mut" style="text-align:center;margin-bottom:12px">Грайте на демо-зірках безкоштовно.</p>';
  const VIEW = {
    in() {
      if (!d.pay) return closed();
      const p = items.find(p => p.id === pack);
      return seg([['stars', 'Telegram Stars'], ['ton', 'TON Connect']], how, 'whow')
        + `<div class="row" style="margin-top:12px;gap:8px">${items.filter(p => p.credit).map(p => `<button class="chip num" style="flex:1;padding:0;${p.id === pack ? 'border-color:#7f8dff;background:#2c3677;color:#fff' : ''}" data-a="wpk" data-v="${p.id}" aria-pressed="${p.id === pack}">${p.credit} ⭐</button>`).join('')}</div>`
        + (how === 'ton' ? connect() : '')
        + `<button class="btn big w" style="margin-top:12px" data-a="wpay" ${busy || !p ? 'disabled' : ''}>Оплатити ${p ? how === 'ton' ? p.ton + ' TON' : p.stars + ' ⭐' : ''}</button>`
        + `<p class="mut" style="font-size:14px;text-align:center;margin-top:12px">${how === 'ton' ? 'Тестова мережа TON, монети нічого не коштують' : 'Спишуться справжні зірки Telegram'}</p>`;
    },
    out() {
      if (!d.pay) return closed();
      if (!d.withdraw) return '<p class="mut">Вивід зараз недоступний.</p>';
      return `<label class="mut" for="wsum" style="display:block;margin-bottom:8px">Скільки зірок вивести</label><input type="number" id="wsum" min="1" max="${d.balance}" inputmode="numeric" value="${esc(sum)}">
        <p class="num" id="wget" style="margin:8px 0 14px"></p><label class="mut" for="wto" style="display:block;margin-bottom:8px">Адреса гаманця TON</label><input type="text" id="wto" translate="no" autocomplete="off" spellcheck="false" style="font-size:15px" value="${esc(to || wal)}">
        ${connect()}<button class="btn big w" style="margin-top:12px" data-a="wreq" ${busy ? 'disabled' : ''}>Створити заявку</button>
        <p class="mut" style="font-size:14px;text-align:center;margin-top:12px">Зірки спишуться одразу. Заявку перевіряє адміністратор, виплата йде в тестовій мережі.</p>`;
    },
    log() {
      return d.history.map(h => `<div class="pl num" style="gap:10px"><span style="flex:1;min-width:0"><b>${KIND[h.kind]}</b><br><span class="mut" style="font-size:14px">${STATE[h.status]} · ${new Date(h.created_at.replace(' ', 'T') + 'Z').toLocaleDateString()}</span></span><b>${h.stars ? (h.stars > 0 ? '+' : '') + h.stars + ' ⭐' : esc(h.amount) + ' ⭐'}</b></div>`).join('') || '<p class="mut" style="text-align:center;padding:20px 0">Операцій ще немає</p>';
    },
  };
  const got = () => { const e = document.getElementById('wget'), n = Math.floor(+sum); if (e) e.textContent = n > 0 ? 'Отримаєте ' + +(n * d.tonPerStar).toFixed(2) + ' TON' : ''; };
  const sheet = () => {
    isOpen = true;
    if (!d) return ui.sheet('Гаманець', `<p class="mut">${err || 'Завантаження…'}</p>`);
    ui.sheet('Гаманець', `<p class="num" style="font:800 34px var(--h);text-align:center;margin:0 0 16px">${ui.f(d.balance)} ⭐</p>${seg([['in', 'Поповнити'], ['out', 'Вивести'], ['log', 'Історія']], tab, 'wtab')}<div style="margin-top:16px">${VIEW[tab]()}</div><p class="mut" style="font-size:14px;text-align:center;margin-top:14px">Ваш нік у LIVE: <b translate="no">${esc(d.nick)}</b></p>${d.admin ? '<button class="btn alt w" style="margin-top:16px" data-a="wadm">Адмін-панель</button>' : ''}`);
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
    wtab: v => { tab = v; sheet(); if (v === 'out') watch(); },
    whow: v => { how = v; sheet(); if (v === 'ton') watch(); },
    wpk: v => { pack = v; sheet(); },
    // Вікно гри закриваємо: воно лежить у верхньому шарі й перекрило б TON Connect.
    wcon: async () => {
      if (wal) return P.disconnectWallet();
      ui.close();
      try { if (await P.connectWallet()) { ui.toast('Гаманець підключено'); sheet(); } } catch (e) { ui.toast(e.text || 'Не вдалося підключити гаманець'); }
    },
    wpay: () => run(async () => { ui.close(); ui.toast('Очікуємо оплату…'); ui.toast(DONE[await P[how](pack)]); }),
    wreq: () => run(async () => {
      const stars = Number(sum), address = (to || wal).trim();
      if (!Number.isInteger(stars) || stars < 1) return ui.toast('Вкажіть цілу кількість зірок');
      if (stars > d.balance) return ui.toast('Недостатньо зірок на балансі');
      if (!address) return ui.toast('Вкажіть адресу гаманця');
      d = await P.api('withdraw', { stars, address }); sum = ''; tab = 'log'; ui.toast('Заявку створено');
    }),
    wshr: () => { window.Telegram.WebApp.openTelegramLink('https://t.me/share/url?url=' + encodeURIComponent(link()) + '&text=DROPI1X'); },
    wadm: () => { location.href = '/admin' + location.hash; },
  };
  document.addEventListener('input', e => {
    if (e.target.id === 'wsum') { sum = e.target.value; got(); }
    if (e.target.id === 'wto') to = e.target.value;
  });

  window.DropiWallet = {
    actions, link, data: () => d,
    win: item => { if (d) P.api('win', { item }).then(live, console.warn); },
    pass: () => run(async () => { if (!d) return ui.toast('Відкрийте гру через Telegram'); d = await P.api('pass'); ui.close(); ui.toast('VIP-пас активовано'); }),
    open() { sheet(); if (d) refresh(); },
    async init(x) {
      ui = x;
      document.getElementById('dlg').addEventListener('close', () => { isOpen = false; });
      try {
        await load('https://telegram.org/js/telegram-web-app.js'); await load('/payments.js'); P = window.DropiPayments;
        const tg = window.Telegram.WebApp; tg.ready(); tg.expand();
        items = (await (await fetch('/api/products')).json()).items;
      } catch { err = 'Немає звʼязку з сервером.'; return draw(); }
      await refresh();
      if (!d) return;
      live(); setInterval(live, 60e3);
      await P.resume().catch(() => {}); refresh();
      document.addEventListener('visibilitychange', () => document.hidden || busy || !d || tab === 'out' && isOpen || refresh());
    },
  };
})();
