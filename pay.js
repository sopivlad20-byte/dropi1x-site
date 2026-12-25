/* DROPI1X: оплата в модалці поповнення. Stars (XTR) і GRAM (мережа TON через TON Connect).
   Баланс змінюється лише після підтвердження від сервера, а не за відповіддю клієнта. */
(() => {
  const CFG = Object.assign({
    api: '',            // адреса server/pay.mjs, напр. 'https://pay.example.com'
    manifest: new URL('tonconnect-manifest.json', location.href).href,
    returnUrl: '',      // посилання на Mini App, напр. 'https://t.me/your_bot/app'
  }, window.DROPI_PAY);
  const TG_JS = 'https://telegram.org/js/telegram-web-app.js';
  const TC_JS = 'https://cdn.jsdelivr.net/npm/@tonconnect/ui@6.2.2/dist/tonconnect-ui.min.js';
  const TC_SRI = 'sha384-tGYH3eGsJLvV55NBjSFnMpvk3JnZSaEXXntJbG0Ir5vU2o6mojIVUQq3VsVppwt/';

  const inTg = /tgWebAppData=/.test(location.hash) || !!window.Telegram?.WebApp?.initData;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const load = (src, sri) => new Promise((ok, no) => {
    const e = document.createElement('script');
    e.src = src;
    if (sri) { e.integrity = sri; e.crossOrigin = 'anonymous'; }
    e.onload = ok;
    e.onerror = () => { e.remove(); no(Error('load ' + src)); };
    document.head.append(e);
  });
  const fail = text => Object.assign(Error(text), { text });

  let app = {}, tgP, tcP, off = () => {};
  const tg = () => tgP ??= (window.Telegram?.WebApp ? Promise.resolve() : load(TG_JS))
    .then(() => window.Telegram.WebApp)
    .catch(e => { tgP = null; throw e; });

  const call = async (path, body) => {
    const w = await tg();
    if (!w.initData) throw fail('Відкрийте гру в Telegram');
    const r = await fetch(CFG.api + '/api/pay/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'tma ' + w.initData, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    if (!r.ok) throw Error('pay ' + r.status);
    return r.json();
  };

  /* Забирає підтверджені сервером платежі. app.credit сам відсікає вже зараховані id. */
  let syncing;
  const sync = () => syncing ??= (async () => {
    const { orders } = await call('unclaimed');
    if (orders.length) {
      app.credit(orders);
      await call('ack', { ids: orders.map(o => o.id) }).catch(() => {});
    }
    return orders.map(o => o.id);
  })().finally(() => { syncing = null; });

  const settle = async (id, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(2000)) {
      await sync().catch(() => {});
      if (app.has(id)) return;
    }
    app.toast('Платіж обробляється. Зірки зʼявляться автоматично');
  };

  /* ---------- 1. Stars ---------- */
  const stars = async amount => {
    const w = await tg();
    if (!w.isVersionAtLeast('6.1')) throw fail('Оновіть Telegram');
    const { id, link } = await call('stars', { amount });
    const status = await new Promise(r => w.openInvoice(link, r));
    if (status === 'cancelled') return app.toast('Оплату скасовано');
    if (status === 'failed') throw fail('Оплата не пройшла');
    await settle(id, 60e3); // paid або pending: вирішує сервер
  };

  /* ---------- 2. GRAM ---------- */
  const tc = () => tcP ??= (async () => {
    if (!window.TON_CONNECT_UI) await load(TC_JS, TC_SRI);
    const ui = new window.TON_CONNECT_UI.TonConnectUI({
      manifestUrl: CFG.manifest,
      ...(CFG.returnUrl && { actionsConfiguration: { twaReturnUrl: CFG.returnUrl } }),
    });
    await ui.connectionRestored;
    return ui;
  })().catch(e => { tcP = null; throw e; });

  const connect = ui => new Promise(done => {
    off();
    const end = v => { off(); done(v); };
    const a = ui.onStatusChange(w => w && end(true), () => end(false));
    const b = ui.onModalStateChange(s => s.status === 'closed' && s.closeReason === 'action-cancelled' && end(false));
    off = () => { a(); b(); off = () => {}; };
    ui.openModal().catch(() => end(false));
  });

  const gram = async amount => {
    const ui = await tc();
    app.close(); // <dialog> лежить у верхньому шарі й перекрив би вікно TON Connect
    if (!ui.connected) {
      if (await connect(ui)) { app.open(); app.toast('Гаманець підключено'); }
      else app.toast('Гаманець не підключено');
      return;
    }
    const o = await call('ton', { amount });
    try {
      await ui.sendTransaction({
        validUntil: o.validUntil,
        network: o.network,
        messages: [{ address: o.address, amount: o.nano, payload: o.payload }],
      });
    } catch (e) {
      if (/reject|cancel/i.test(e?.name + ' ' + e?.message)) return app.toast('Оплату скасовано');
      throw e;
    }
    app.toast('Платіж надіслано, чекаємо підтвердження мережі');
    await settle(o.id, 180e3);
  };

  const P = window.DropiPay = {
    demo: CFG.demo ?? (!CFG.api && !inTg), // демо: віртуальні зірки, гроші не списуються
    ready: !!CFG.api,       // чи підключено сервер оплати
    rate: 0,                 // зірок за 1 GRAM
    init(a) {
      app = a;
      if (!CFG.api) return;
      const s = () => document.hidden || sync().catch(() => {});
      s();
      document.addEventListener('visibilitychange', s);
    },
    /* викликається, коли відкрито вкладку GRAM */
    async prep() {
      if (!CFG.api) return;
      tc().catch(() => {});
      try { P.rate = (await call('rate')).starsPerGram; app.refresh(); } catch {}
    },
    async go(method, amount) {
      try {
        if (!CFG.api) throw fail('Оплату ще не налаштовано');
        await (method === 'GRAM' ? gram : stars)(amount);
      } catch (e) {
        console.error(e);
        app.toast(e.text || 'Не вдалося почати оплату. Спробуйте ще раз');
      }
    },
  };
})();
