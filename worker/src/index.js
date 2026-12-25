// DROPI1X, етап 1: тестова інфраструктура. Без платежів, балансу, ставок і призів.
import { verifyInitData } from './telegram.js';
import { HTML, APP } from './page.js';

const DAY = 86400;
const HEAD = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
  'Content-Security-Policy': "default-src 'none'; script-src 'self' https://telegram.org; style-src 'unsafe-inline'; connect-src 'self'; img-src https://sopivlad20-byte.github.io; base-uri 'none'; form-action 'none'; frame-ancestors https://web.telegram.org https://*.telegram.org",
};
const json = (data, status = 200) => Response.json(data, { status, headers: { ...HEAD, 'Cache-Control': 'no-store' } });
const text = (body, type) => new Response(body, { headers: { ...HEAD, 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-cache' } });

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
  // Закритий тест: порожній список означає, що не пускаємо нікого.
  const allowed = String(env.ALLOWED_TG_IDS || '').split(',').map(s => s.trim());
  if (!allowed.includes(String(user.id))) return { error: json({ error: 'closed_test', id: user.id }, 403) };
  return { user };
}

async function profile(db, user, now) {
  const [p, inv] = await db.batch([
    db.prepare(`INSERT INTO players(tg_id,name,created_at,seen_at) VALUES(?1,?2,?3,?3)
      ON CONFLICT(tg_id) DO UPDATE SET name=excluded.name, seen_at=excluded.seen_at RETURNING tg_id AS id, name, daily_at`).bind(user.id, user.name, now),
    db.prepare('SELECT i.id, i.name, i.rarity, count(*) AS n FROM inventory v JOIN items i ON i.id=v.item_id WHERE v.tg_id=? GROUP BY i.id ORDER BY i.weight, i.id').bind(user.id),
  ]);
  const me = p.results[0];
  return { demo: true, player: { id: me.id, name: me.name }, dailyIn: Math.max(0, me.daily_at + DAY - now), inventory: inv.results };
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

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url), route = `${req.method} ${pathname}`;
    try {
      if (route === 'GET /') return text(HTML, 'text/html');
      if (route === 'GET /app.js') return text(APP, 'text/javascript');
      if (route === 'GET /health') {
        const r = await env.DB.prepare('SELECT count(*) AS n FROM items').first();
        return json({ ok: true, stage: 1, demo: true, items: r.n, bot: !!env.BOT_TOKEN });
      }
      if (route === 'POST /api/me' || route === 'POST /api/daily') {
        const { user, error } = await login(req, env);
        if (error) return error;
        const now = Math.floor(Date.now() / 1000);
        return pathname === '/api/daily' ? await daily(env.DB, user, now) : json(await profile(env.DB, user, now));
      }
      return json({ error: 'not_found' }, 404);
    } catch (e) {
      console.error(JSON.stringify({ route, error: String(e?.message || e) }));
      return json({ error: 'server' }, 500);
    }
  },
};
