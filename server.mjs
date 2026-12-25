// DROPI1X: сайт, збереження гравців, адмінка. Без сторонніх бібліотек (вони потрібні лише для оплати).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { bad, same, tgUser, readBody } from './tg.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url)), PUB = path.join(ROOT, 'public');
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch {}
const E = process.env;
E.DATA_DIR ||= path.join(ROOT, 'data');
fs.mkdirSync(E.DATA_DIR, { recursive: true });
const PAY = E.PAYMENTS === 'on' ? await import('./pay.mjs') : null;
if (process.argv[2] === 'webhook') {
  if (!PAY) { console.error('Спершу увімкніть PAYMENTS=on'); process.exit(1); }
  await PAY.setWebhook(); console.log('Webhook встановлено'); process.exit(0);
}
const now = () => Math.floor(Date.now() / 1000), sha = x => crypto.createHash('sha256').update(x).digest('hex');

/* ---------- пароль адмінки ---------- */
let PASS = E.ADMIN_PASSWORD;
if (PASS && PASS.length < 10) { console.error('ADMIN_PASSWORD має бути не коротшим за 10 символів'); process.exit(1); }
if (!PASS) {
  const f = path.join(E.DATA_DIR, 'admin-password.txt');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(9).toString('base64url'), { mode: 0o600 });
  PASS = fs.readFileSync(f, 'utf8').trim();
  console.log('Пароль адмінки (/admin):', PASS);
}

/* ---------- база ---------- */
const db = new DatabaseSync(path.join(E.DATA_DIR, 'game.db'));
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS players(id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, tg INTEGER, name TEXT NOT NULL DEFAULT '',
  ref TEXT NOT NULL DEFAULT '', bal INTEGER NOT NULL DEFAULT 0, spent INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0,
  state TEXT, created INTEGER NOT NULL, seen INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS p_ref ON players(ref);
CREATE TABLE IF NOT EXISTS ops(id INTEGER PRIMARY KEY AUTOINCREMENT, player INTEGER NOT NULL, t TEXT NOT NULL, v TEXT, done INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS o_p ON ops(player, done);
CREATE TABLE IF NOT EXISTS promos(code TEXT PRIMARY KEY, stars INTEGER NOT NULL, max INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS promo_uses(code TEXT NOT NULL, player INTEGER NOT NULL, PRIMARY KEY(code, player));
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(h TEXT PRIMARY KEY, until INTEGER NOT NULL);`);
const one = (s, ...a) => db.prepare(s).get(...a), all = (s, ...a) => db.prepare(s).all(...a), run = (s, ...a) => db.prepare(s).run(...a);
if (!one("SELECT v FROM settings WHERE k='start'")) {
  run("INSERT INTO settings VALUES('start','10000')");
  run("INSERT OR IGNORE INTO promos(code,stars) VALUES('DROPI1X',5000)");
}
const start = () => +one("SELECT v FROM settings WHERE k='start'").v;
const tx = f => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
const op = (player, t, v = null) => run('INSERT INTO ops(player,t,v,at) VALUES(?,?,?,?)', player, t, v == null ? null : String(v), now());
const CAT = JSON.parse(fs.readFileSync(path.join(PUB, 'items.json'), 'utf8'));
const IDS = new Set(CAT.items.map(i => i.id)), CASES = new Set(CAT.cases.map(c => c.id));
const int = (v, lo, hi) => { v = Number(v); if (!Number.isSafeInteger(v) || v < lo || v > hi) throw bad(400, 'Неправильне число'); return v; };

/* ---------- ліміти ---------- */
const hits = new Map();
setInterval(() => hits.clear(), 600e3).unref();
const ip = req => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
const limit = (k, n) => { const c = (hits.get(k) || 0) + 1; hits.set(k, c); if (c > n) throw bad(429, 'Забагато спроб. Зачекайте 10 хвилин'); };

/* ---------- гравець ---------- */
const who = (req, b) => {
  const h = req.headers.authorization;
  if (h?.startsWith('tma ') && E.BOT_TOKEN) {
    const u = tgUser(h, E.BOT_TOKEN);
    return { key: 'tg:' + u.id, tg: u.id, name: String(u.first_name || '').slice(0, 18) };
  }
  if (!/^[0-9a-f]{32}$/.test(b.token || '')) throw bad(401, 'token');
  return { key: 'w:' + sha(b.token), tg: null, name: '' };
};
const num = v => Number.isFinite(+v) ? Math.max(0, Math.min(1e15, Math.floor(+v))) : 0;
const play = {
  sync: (req, b) => {
    const w = who(req, b), s = b.state;
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw bad(400, 'state');
    let p = one('SELECT * FROM players WHERE key=?', w.key), restore = null;
    if (!p) {
      limit('new' + ip(req), 40);
      run('INSERT INTO players(key,tg,name,created,seen) VALUES(?,?,?,?,?)', w.key, w.tg, w.name, now(), now());
      p = one('SELECT * FROM players WHERE key=?', w.key);
      delete s.adj;
      const inv = /^[A-Z0-9]{4,8}$/.test(b.ref || '') && b.ref !== s.ref && one('SELECT id FROM players WHERE ref=? AND id<>?', b.ref, p.id);
      if (inv) op(inv.id, 'friend', w.name || '№' + p.id);
    } else if (s.pid !== p.id && p.state) restore = JSON.parse(p.state);
    if (restore) return { pid: p.id, restore: { ...restore, pid: p.id } };
    const adj = num(s.adj);
    run('UPDATE ops SET done=1 WHERE player=? AND id<=? AND done=0', p.id, adj);
    s.pid = p.id;
    run('UPDATE players SET name=?,ref=?,bal=?,spent=?,games=?,state=?,seen=? WHERE id=?',
      String(s.nm || w.name || '').slice(0, 18), /^[A-Z0-9]{4,8}$/.test(s.ref) ? s.ref : '', num(s.bal), num(s.spent), num(s.games), JSON.stringify(s), now(), p.id);
    return { pid: p.id, ops: all('SELECT id,t,v FROM ops WHERE player=? AND done=0 ORDER BY id', p.id), online: one('SELECT count(*) n FROM players WHERE seen>?', now() - 60).n };
  },
  promo: (req, b) => {
    limit('promo' + ip(req), 30);
    const p = one('SELECT id FROM players WHERE key=?', who(req, b).key);
    if (!p) throw bad(404, 'player');
    return tx(() => {
      const c = one('SELECT * FROM promos WHERE code=?', String(b.code || '').trim().toUpperCase());
      if (!c || (c.max && c.used >= c.max)) return { r: 'none' };
      if (!run('INSERT OR IGNORE INTO promo_uses VALUES(?,?)', c.code, p.id).changes) return { r: 'used' };
      run('UPDATE promos SET used=used+1 WHERE code=?', c.code);
      op(p.id, 'add', c.stars);
      return { r: 'ok' };
    });
  },
};

/* ---------- адмінка ---------- */
const cookie = req => /(?:^|; )d1x_admin=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
const isAdmin = req => { const c = cookie(req); return !!c && !!one('SELECT 1 FROM sessions WHERE h=? AND until>?', sha(c), now()); };
const OPS = {
  set: v => int(v, 0, 1e12), add: v => int(v, -1e12, 1e12), vip: () => null, reset: () => null,
  gift: v => { if (!IDS.has(v)) throw bad(400, 'Немає такого подарунка'); return v; },
  case: v => { if (!CASES.has(v)) throw bad(400, 'Немає такого кейса'); return v; },
};
const view = p => { // баланс з урахуванням змін, які гра ще не забрала
  let bal = p.bal;
  const w = all('SELECT t,v FROM ops WHERE player=? AND done=0 ORDER BY id', p.id);
  for (const o of w) bal = o.t === 'set' ? +o.v : o.t === 'add' ? Math.max(0, bal + +o.v) : o.t === 'reset' ? start() : bal;
  return { id: p.id, name: p.name, tg: p.tg, bal, spent: p.spent, games: p.games, seen: p.seen, created: p.created, wait: w.length };
};
const admin = {
  'GET players': (b, u) => {
    const s = (u.searchParams.get('q') || '').trim(), by = { bal: 'bal', spent: 'spent', new: 'id' }[u.searchParams.get('by')] || 'seen';
    const l = s ? all(`SELECT * FROM players WHERE instr(lower(name),lower(?)) OR id=? OR tg=? ORDER BY ${by} DESC LIMIT 200`, s, +s || -1, +s || -1) : all(`SELECT * FROM players ORDER BY ${by} DESC LIMIT 200`);
    return { players: l.map(view), total: one('SELECT count(*) n FROM players').n, online: one('SELECT count(*) n FROM players WHERE seen>?', now() - 60).n,
      day: one('SELECT count(*) n FROM players WHERE seen>?', now() - 86400).n, stars: one('SELECT coalesce(sum(bal),0) n FROM players').n };
  },
  'GET player': (b, u) => {
    const p = one('SELECT * FROM players WHERE id=?', +u.searchParams.get('id') || 0);
    if (!p) throw bad(404, 'Гравця не знайдено');
    const inv = JSON.parse(p.state || '{}').inv;
    return { ...view(p), inv: Array.isArray(inv) ? inv.filter(i => IDS.has(i)) : [], log: all('SELECT t,v,done,at FROM ops WHERE player=? ORDER BY id DESC LIMIT 20', p.id) };
  },
  'POST op': b => {
    if (!Object.hasOwn(OPS, b.t)) throw bad(400, 'Невідома дія');
    const v = OPS[b.t](b.v);
    if (b.id === 'all') {
      if (b.t === 'reset' || b.t === 'set') throw bad(400, 'Для всіх можна лише додавати');
      return tx(() => { const l = all('SELECT id FROM players'); for (const p of l) op(p.id, b.t, v); return { n: l.length }; });
    }
    if (!one('SELECT 1 FROM players WHERE id=?', +b.id || 0)) throw bad(404, 'Гравця не знайдено');
    op(+b.id, b.t, v);
    return { n: 1 };
  },
  'GET settings': () => ({ start: start(), payments: !!PAY, promos: all('SELECT * FROM promos ORDER BY rowid DESC') }),
  'POST start': b => { run("UPDATE settings SET v=? WHERE k='start'", String(int(b.v, 0, 1e9))); return { ok: 1 }; },
  'POST promo': b => {
    const code = String(b.code || '').trim().toUpperCase();
    if (!/^[\p{L}\d_-]{3,24}$/u.test(code)) throw bad(400, 'Код: від 3 до 24 літер або цифр');
    if (!run('INSERT OR IGNORE INTO promos(code,stars,max) VALUES(?,?,?)', code, int(b.stars, 1, 1e9), int(b.max || 0, 0, 1e9)).changes) throw bad(400, 'Такий код уже є');
    return { ok: 1 };
  },
  'POST promodel': b => { run('DELETE FROM promos WHERE code=?', String(b.code)); return { ok: 1 }; },
};

/* ---------- файли сайту ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png' };
const files = new Map();
const file = (req, res, p) => {
  if (p === '/') p = '/index.html';
  if (p === '/admin' || p === '/admin/') p = '/admin.html';
  let f;
  try { f = path.join(PUB, decodeURIComponent(p)); } catch { throw bad(400, 'адреса'); }
  if (!f.startsWith(PUB + path.sep) || !MIME[path.extname(f)]) throw bad(404, 'Не знайдено');
  let c = files.get(f);
  if (!c) {
    if (!fs.existsSync(f)) throw bad(404, 'Не знайдено');
    const raw = fs.readFileSync(f), img = /\.(webp|png)$/.test(f);
    files.set(f, c = { raw, gz: img ? null : zlib.gzipSync(raw), tag: '"' + sha(raw).slice(0, 16) + '"', img });
  }
  const h = { 'Content-Type': MIME[path.extname(f)], ETag: c.tag, 'Cache-Control': c.img ? 'public, max-age=86400' : 'no-cache', Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff' };
  if (f.endsWith('admin.html')) Object.assign(h, { 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex' });
  if (req.headers['if-none-match'] === c.tag) return res.writeHead(304, h).end();
  const gz = c.gz && /gzip/.test(req.headers['accept-encoding'] || '');
  if (gz) h['Content-Encoding'] = 'gzip';
  res.writeHead(200, h).end(req.method === 'HEAD' ? undefined : gz ? c.gz : c.raw);
};

http.createServer(async (req, res) => {
  const send = (code, j, h = {}) => res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...h }).end(JSON.stringify(j));
  try {
    const u = new URL(req.url, 'http://x'), p = u.pathname, post = req.method === 'POST';
    if (p === '/config.js') return res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store' })
      .end(`window.DROPI={server:true,start:${start()}};window.DROPI_PAY=${PAY ? '{api:location.origin,demo:false}' : '{demo:true}'};`);
    if (p === '/tonconnect-manifest.json' && E.PUBLIC_URL) return send(200, { url: E.PUBLIC_URL, name: 'DROPI1X', iconUrl: E.PUBLIC_URL + '/logo.png' }, { 'Access-Control-Allow-Origin': '*' });
    if (p === '/health') return send(200, { ok: true });
    if (PAY && (p === '/tg' || p.startsWith('/api/pay/'))) return send(200, await PAY.payRoute(req, p));
    if (p.startsWith('/api/')) {
      if (post && !/^application\/json/.test(req.headers['content-type'] || '')) throw bad(415, 'json');
      const b = post ? await readBody(req, 3e5) : null;
      if (post && (!b || typeof b !== 'object')) throw bad(400, 'json');
      const name = p.slice(p.indexOf('/', 5) + 1);
      if (p.startsWith('/api/play/') && post && Object.hasOwn(play, name)) return send(200, play[name](req, b));
      if (p === '/api/admin/login' && post) {
        limit('login' + ip(req), 10);
        if (!same(b.password, PASS)) { await new Promise(r => setTimeout(r, 600)); throw bad(401, 'Неправильний пароль'); }
        const c = crypto.randomBytes(24).toString('base64url');
        run('DELETE FROM sessions WHERE until<?', now());
        run('INSERT INTO sessions VALUES(?,?)', sha(c), now() + 7 * 86400);
        const sec = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
        return send(200, { ok: 1 }, { 'Set-Cookie': `d1x_admin=${c}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=604800${sec}` });
      }
      if (p.startsWith('/api/admin/')) {
        if (!isAdmin(req)) throw bad(401, 'Увійдіть');
        if (name === 'logout' && post) { run('DELETE FROM sessions WHERE h=?', sha(cookie(req))); return send(200, { ok: 1 }); }
        const k = req.method + ' ' + name;
        if (Object.hasOwn(admin, k)) return send(200, admin[k](b, u));
      }
      throw bad(404, 'Не знайдено');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw bad(405, 'метод');
    file(req, res, p);
  } catch (e) {
    if (!e.http) console.error(e);
    if (!res.headersSent) send(e.http || 500, { error: e.http ? e.message : 'Помилка сервера' });
  }
}).listen(E.PORT || 8080, () => console.log(`DROPI1X працює: порт ${E.PORT || 8080}. Оплата: ${PAY ? 'увімкнена' : 'вимкнена, зірки віртуальні'}`));
