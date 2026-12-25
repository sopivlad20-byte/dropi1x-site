/* DROPI1X: збереження гравця на сервері й зміни з адмінки. Без сервера не робить нічого. */
(() => {
  const on = !!window.DROPI?.server;
  const h = new URLSearchParams(location.hash.slice(1)), tma = h.get('tgWebAppData');
  const ref = new URLSearchParams(location.search).get('r') || (tma && new URLSearchParams(tma).get('start_param')) || '';
  let g, timer, busy, again;
  let token;
  try { token = localStorage.dropi1x_t; } catch {}
  if (!/^[0-9a-f]{32}$/.test(token || '')) {
    token = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
    try { localStorage.dropi1x_t = token; } catch {}
  }
  const call = async (path, body) => {
    const r = await fetch('/api/play/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(tma && { Authorization: 'tma ' + tma }) },
      body: JSON.stringify({ token, ...body }),
    });
    if (!r.ok) throw Error('play ' + r.status);
    return r.json();
  };
  const sync = async () => {
    if (busy) { again = 1; return; }
    busy = 1; again = 0; clearTimeout(timer); timer = 0;
    try {
      const a = await call('sync', { state: g.state(), ref });
      if (a.restore) return g.restore(a.restore);
      g.pid(a.pid);
      g.online(a.online);
      if (a.ops.length) { g.apply(a.ops); again = 1; }
    } catch (e) { console.warn(e); }
    busy = 0;
    if (again) dirty(300);
  };
  const dirty = (ms = 1500) => { if (on && g && !timer) timer = setTimeout(sync, ms); };
  window.DropiNet = {
    on, dirty: () => dirty(),
    init(x) {
      if (!on) return;
      g = x; sync();
      setInterval(() => document.hidden || sync(), 10e3);
      document.addEventListener('visibilitychange', sync);
      if (tma) { const e = document.createElement('script'); e.src = 'https://telegram.org/js/telegram-web-app.js'; e.onload = () => { Telegram.WebApp.ready(); Telegram.WebApp.expand(); }; document.head.append(e); }
    },
    promo: async code => { const { r } = await call('promo', { code }); if (r === 'ok') sync(); return r; },
  };
})();
