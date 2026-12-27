// DROPI1X: вхід, гаманець та ігри на одному балансі. Ігри відкриті всім лише з GAMES=live, інакше тільки адміністратору.
import { tick } from './raffles.js';
import { verifyInitData } from './telegram.js';
import { HTML, APP } from './page.js';
import CLIENT from './payments.client.txt';
import { ADMIN_HTML, ADMIN_APP } from './admin.js';
import { balanceOf, wallet, withdraw, buyPass, admin, isAdmin, testerOnly } from './ledger.js';
import { feed } from './social.js';
import { play } from './games.js';
import { PRODUCTS, createInvoice, createTon, verifyTon, orderStatus, webhook, live } from './payments.js';

const DAY = 86400, SITE = 'https://sopivlad20-byte.github.io';
const HEAD = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
  'Content-Security-Policy': "default-src 'none'; script-src 'self' https://telegram.org https://cdn.jsdelivr.net; style-src 'unsafe-inline'; connect-src 'self' https:; img-src https: data:; font-src https: data:; base-uri 'none'; form-action 'none'; frame-ancestors https://web.telegram.org https://*.telegram.org",
};
const json = (data, status = 200) => Response.json(data, { status, headers: { ...HEAD, 'Cache-Control': 'no-store' } });
const text = (body, type) => new Response(body, { headers: { ...HEAD, 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-cache' } });

const cors = (req, res) => {
  if (req.headers.get('Origin') !== SITE) return res;
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries({ 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600' })) r.headers.set(k, v);
  r.headers.append('Vary', 'Origin');
  return r;
};
const PAY = {
  '/api/payments/stars/create-invoice': (env, user, b) => createInvoice(env, user, b),
'/api/payments/ton/create-order': (env, user, b) => createTon(env, user, b),
  '/api/payments/ton/verify': verifyTon, '/api/payments/status': orderStatus,
  '/api/wallet': wallet, '/api/withdraw': withdraw, '/api/pass': buyPass, '/api/live': feed,
};
const ADMIN = '/api/admin/';

// Випадковий предмет із вагами, рахує лише сервер.
const pick = items => {
  const sum = items.reduce((a, i) => a + i.weight, 0);
  let r = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * sum;
  for (const i of items) if ((r -= i.weight) < 0) return i;
  return items.at(-1);
};

async function login(req, env) {
  if (!env.BOT_TOKEN) return { error: json({ error: 'not_configured' }, 503) };
  const h = req.headers.get('Authorization') || '';
  const user = h.startsWith('tma ') ? await verifyInitData(h.slice(4), env.BOT_TOKEN) : null;
  if (!user) return { error: json({ error: 'unauthorized' }, 401) };
  // Грати можуть усі. ALLOWED_TG_IDS тепер визначає тестерів справжньої оплати; порожній список = нікого.
  user.tester = true;
  return { user };
}

async function profile(db, user, now) {
  const [p, inv, own] = await db.batch([
    db.prepare(`INSERT INTO players(tg_id,name,created_at,seen_at) VALUES(?1,?2,?3,?3)
      ON CONFLICT(tg_id) DO UPDATE SET name=excluded.name, seen_at=excluded.seen_at RETURNING tg_id AS id, name, daily_at`).bind(user.id, user.name, now),
    db.prepare('SELECT i.id, i.name, i.rarity, count(*) AS n FROM inventory v JOIN items i ON i.id=v.item_id WHERE v.tg_id=? GROUP BY i.id ORDER BY i.weight, i.id').bind(user.id),
    db.prepare("SELECT DISTINCT item_id FROM orders WHERE user_id=? AND status='paid'").bind(user.id),
  ]);
  const me = p.results[0], has = new Set(own.results.map(o => o.item_id));
    return { demo: false, player: { id: me.id, name: me.name }, dailyIn: Math.max(0, me.daily_at + DAY - now), inventory: inv.results,
    balance: await balanceOf(db, user.id),
    products: Object.entries(PRODUCTS).filter(([, x]) => !x.credit).map(([id, x]) => ({ id, title: x.title, stars: x.stars, ton: Number(x.nano) / 1e9, owned: has.has(id) })) };
}

// Безкоштовний подарунок дня. Обидва запити в одній транзакції: двічі забрати не можна.
async function daily(db, user, now) {
  const { results } = await db.prepare('SELECT id,name,rarity,weight FROM items').all();
  const win = pick(results);
  const [, , upd] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO players(tg_id,name,created_at,seen_at) VALUES(?1,?2,?3,?3)').bind(user.id, user.name, now),
    db.prepare('INSERT INTO inventory(tg_id,item_id,created_at) SELECT tg_id,?2,?3 FROM players WHERE tg_id=?1 AND daily_at<=?4').bind(user.id, win.id, now, now - DAY),
    db.prepare('UPDATE players SET daily_at=?2 WHERE tg_id=?1 AND daily_at<=?3').bind(user.id, now, now - DAY),
  ]);
  const me = await profile(db, user, now);
  return upd.meta.changes ? json({ ...me, win: { id: win.id, name: win.name, rarity: win.rarity } }) : json({ ...me, error: 'too_early' }, 409);
}

async function route(req, env, { origin, pathname }) {
  const r = `${req.method} ${pathname}`;
  // «/» віддає основну гру зі статичних файлів (build.mjs); тестова сторінка лишилася на /test
  if (r === 'GET /' || r === 'GET /test') return text(HTML, 'text/html');
  if (r === 'GET /admin') return text(ADMIN_HTML, 'text/html');
  if (r === 'GET /admin.js') return text(ADMIN_APP, 'text/javascript');
  if (r === 'GET /app.js') return text(APP, 'text/javascript');
  if (r === 'GET /payments.js') return text(CLIENT, 'text/javascript');
  if (r === 'GET /tonconnect-manifest.json') {
    const res = json({ url: origin, name: 'DROPI1X', iconUrl: SITE + '/dropi1x-site/logo.png' });
    res.headers.set('Access-Control-Allow-Origin', '*');
    return res;
  }
  if (r === 'GET /api/health') {
    await env.DB.prepare('SELECT count(*) FROM orders').first();
    return json({ ok: true, payments: live(env) ? 'live' : 'demo' });
  }
  if (r === 'GET /api/products') return json({ live: live(env), items: Object.entries(PRODUCTS).map(([id, x]) => ({ id, title: x.title, stars: x.stars, ton: Number(x.nano) / 1e9, credit: x.credit || 0 })) });
  if (req.method === 'OPTIONS' && pathname.startsWith('/api/')) return new Response(null, { status: 204, headers: HEAD });
  if (req.method !== 'POST') return json({ error: 'not_found' }, 404);
  if (Number(req.headers.get('Content-Length')) > 65536) return json({ error: 'too_large' }, 413);
  if (pathname === '/api/telegram/webhook') return json(await webhook(req, env, origin));
  const adm = pathname.startsWith(ADMIN) && Object.hasOwn(admin, pathname.slice(ADMIN.length)) && admin[pathname.slice(ADMIN.length)];
  const pay = adm || Object.hasOwn(PAY, pathname) && PAY[pathname];
  const game = pathname.startsWith('/api/play/') && pathname.slice(10);
  if (!pay && !game && pathname !== '/api/me' && pathname !== '/api/daily') return json({ error: 'not_found' }, 404);
  const { user, error } = await login(req, env);
  if (error) return error;
  if (adm && !isAdmin(env, user)) return json({ error: 'forbidden' }, 403);
  if (pay || game) {
    const b = await req.json().catch(() => null);
    return b && typeof b === 'object' ? json(game ? await play(env, user, game, b) : await pay(env, user, b)) : json({ error: 'json' }, 400);
  }
  const now = Math.floor(Date.now() / 1000);
  return pathname === '/api/daily' ? daily(env.DB, user, now) : json(await profile(env.DB, user, now));
}

export default {
  // Щогодини: закрити минулі розіграші й видати призи.
  async scheduled(event, env, ctx) { ctx.waitUntil(tick(env).catch(e => console.error(JSON.stringify({ event: 'raffles', error: String(e?.message || e) })))); },
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      return cors(req, await route(req, env, url));
    } catch (e) {
      if (!e.status) console.error(JSON.stringify({ path: url.pathname, error: String(e?.message || e) }));
      return cors(req, json({ ok: false, error: e.status ? e.message : 'server' }, e.status || 500));
    }
  },
};
