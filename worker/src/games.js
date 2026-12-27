// Ігри на головному балансі. Усе випадкове, усі суми й перевірки тільки тут: телефон лише показує результат.
import { PRICE, CASES } from './catalog.js';
import { rnd } from './fair.js';
import { passState, passTask, passClaim } from './pass.js';
import { MIN, ROAD, SHOP, RESULT, chance, mergeOf, minesX, houseX, roadX, rollCase, deck, pts, bjEnd, int, pick, shuffle, sha, numbers, reader, proof } from './fair.js';
import { nick } from './social.js';
import { raffles } from './raffles.js';
import { BALANCE, TOPUP_ON, isAdmin } from './ledger.js';

const fail = (error, status = 400) => Object.assign(Error(error), { status });
const uid = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const sec = () => Math.floor(Date.now() / 1000);
export * from './fair.js';
export const bjTest = { deck, pts, bjEnd };
export const MAX_WIN = 50000, MAX_BET = 1e6, DAY = 86400, FLY = .13;
const cap = x => Math.min(MAX_WIN, Math.floor(x + 1e-9));

/* ---------- сиди: хеш сида сервера гравець бачить до ставки, сам сид після зміни ---------- */
const seed = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
async function seeds(env, user) {
  const q = env.DB.prepare('SELECT * FROM seeds WHERE user_id=?').bind(user.id), r = await q.first(); if (r) return r;
  const a = seed(), b = seed();
  await env.DB.prepare('INSERT OR IGNORE INTO seeds(user_id,server,hash,next,next_hash,client) VALUES(?,?,?,?,?,?)').bind(user.id, a, await sha(a), b, await sha(b), seed().slice(0, 16)).run();
  return q.first();
}
// Підсумок наступної ставки. Номер ставки зростає щоразу, тому двічі той самий підсумок не вийде.
async function draw(env, user, game, p) {
  await seeds(env, user);
  const s = await env.DB.prepare('UPDATE seeds SET nonce=nonce+1 WHERE user_id=? RETURNING server, hash, client, nonce-1 AS n').bind(user.id).first();
  return { ...RESULT[game](p, reader(await numbers(s.server, s.client, s.n))), fair: { h: s.hash, c: s.client, n: s.n } };
}
const cut = ({ fair, ...r }) => r;

/* ---------- каса: кожна операція це одна транзакція ---------- */
// Доки поповнення закриті, справжні зірки у ставках участі не беруть.
const REAL = `(CASE WHEN ${TOPUP_ON} THEN max(0,${BALANCE}) ELSE 0 END)`, BONUS = '(SELECT bonus FROM purse WHERE user_id=?1)';
const mk = (env, user) => env.DB.prepare('INSERT OR IGNORE INTO purse(user_id) VALUES(?)').bind(user.id);
const purseSql = env => env.DB.prepare(`SELECT CASE WHEN ${TOPUP_ON} THEN ${BALANCE} ELSE 0 END AS real, coalesce(${BONUS},0) AS bonus`);
const view = async (env, user, res, extra) => {
  const [p, g] = res.slice(-2).map(r => r.results);
  return { ...extra, real: p[0].real, bonus: p[0].bonus, total: p[0].real + p[0].bonus, gifts: g.map(x => [x.id, x.item, x.bonus]) };
};
const tail = (env, user) => [purseSql(env).bind(user.id), env.DB.prepare('SELECT id,item,bonus FROM gifts WHERE user_id=? AND gone IS NULL ORDER BY id').bind(user.id)];
// Нарахування виграшу. Частка бонусних зірок у виграші така сама, як у ставці.
const PAYR = '(SELECT payout*real/max(1,real+bonus) FROM rounds WHERE id=?2 AND nonce=?3)', PAYT = '(SELECT payout FROM rounds WHERE id=?2 AND nonce=?3)';
const credit = (env, user, id, n) => env.DB.prepare(`UPDATE purse SET real=real+${PAYR}, bonus=bonus+${PAYT}-${PAYR} WHERE user_id=?1 AND EXISTS(SELECT 1 FROM rounds WHERE id=?2 AND nonce=?3 AND payout>0)`).bind(user.id, id, n);
const live = (env, user, items) => { const top = items.filter(i => PRICE[i] >= 100).sort((a, b) => PRICE[b] - PRICE[a])[0]; return top ? [env.DB.prepare('INSERT INTO wins(user_id,item,at) VALUES(?,?,?)').bind(user.id, top, sec())] : []; };

// Ставка. done=false: гра триває. Спершу витрачаються справжні зірки, потім бонусні.
async function place(env, user, game, bet, state, { done = true, payout = 0, items = [], fair, flight } = {}) {
  const id = uid(), n = uid(), db = env.DB;
  let r;
  try {
    r = await db.batch([mk(env, user),
      db.prepare(`INSERT INTO rounds(id,user_id,game,real,bonus,payout,status,state,nonce,at,fair,flight) SELECT ?2,?1,?3,min(?4,${REAL}),?4-min(?4,${REAL}),?5,?6,?7,?8,?9,?10,?12 WHERE ${REAL}+${BONUS}>=?4 AND ((?12 IS NOT NULL AND EXISTS(SELECT 1 FROM flights WHERE id=?12 AND starts>?13)) OR EXISTS(SELECT 1 FROM seeds WHERE user_id=?1 AND hash=?11))`)
        .bind(user.id, id, game, bet, payout, done ? 'done' : 'open', JSON.stringify(state), n, sec(), JSON.stringify(fair), fair.h, flight ?? null, Date.now()), // сид уже розкрито: ставка не приймається
      db.prepare('UPDATE purse SET real=real-(SELECT real FROM rounds WHERE id=?2), bonus=bonus-(SELECT bonus FROM rounds WHERE id=?2) WHERE user_id=?1 AND EXISTS(SELECT 1 FROM rounds WHERE id=?2)').bind(user.id, id),
      credit(env, user, id, n),
      ...items.map(i => db.prepare('INSERT INTO gifts(user_id,item,price,bonus,src,at) SELECT user_id,?2,?3,real<bonus,id,?4 FROM rounds WHERE id=?1').bind(id, i, PRICE[i], sec())),
      ...tail(env, user)]);
  } catch (e) { if (/UNIQUE/.test(e.message)) throw fail('round_open', 409); throw e; }
  if (!r[1].meta.changes) throw fail('low_balance', 409);
  if (items.length) await db.batch([...live(env, user, items), db.prepare('SELECT 1')]);
  return { id, v: await view(env, user, r) };
}
const openRound = async (env, user, game) => {
  const r = await env.DB.prepare("SELECT * FROM rounds WHERE user_id=? AND game=? AND status='open'").bind(user.id, game).first();
  if (!r) throw fail('no_round', 409);
  return { ...r, bet: r.real + r.bonus, s: JSON.parse(r.state) };
};
// Хід у грі. ver не дає двом одночасним запитам зробити хід двічі. extra: подвоєння ставки у блекджеку.
async function advance(env, user, r, state, { done = false, payout = 0, extra = 0 } = {}) {
  const n = uid(), db = env.DB, q = [];
  if (extra) q.push(db.prepare(`UPDATE rounds SET add_real=min(?5,${REAL}), add_bonus=?5-min(?5,${REAL}), nonce=?3 WHERE id=?2 AND ver=?4 AND status='open' AND ${REAL}+${BONUS}>=?5`).bind(user.id, r.id, n, r.ver, extra),
    db.prepare('UPDATE purse SET real=real-(SELECT add_real FROM rounds WHERE id=?2), bonus=bonus-(SELECT add_bonus FROM rounds WHERE id=?2) WHERE user_id=?1 AND EXISTS(SELECT 1 FROM rounds WHERE id=?2 AND nonce=?3)').bind(user.id, r.id, n));
  q.push(db.prepare(`UPDATE rounds SET state=?3, ver=ver+1, status=?4, payout=?5, real=real+add_real, bonus=bonus+add_bonus, add_real=0, add_bonus=0, nonce=?6 WHERE id=?1 AND ver=?2 AND status='open'${extra ? ' AND nonce=?6' : ''}`)
    .bind(r.id, r.ver, JSON.stringify(state), done ? 'done' : 'open', payout, n));
  const at = q.length - 1;
  const res = await db.batch([...q, credit(env, user, r.id, n), ...tail(env, user)]);
  if (!res[at].meta.changes) throw fail(extra ? 'low_balance' : 'busy', 409);
  return view(env, user, res);
}

const betOf = (b, game) => {
  if (!Number.isSafeInteger(b.bet) || b.bet < MIN[game] || b.bet > MAX_BET) throw fail('bad_bet');
  return b.bet;
};
const ids = (a, max) => { if (!Array.isArray(a) || !a.length || a.length > max || new Set(a).size !== a.length || !a.every(x => Number.isSafeInteger(x) && x > 0)) throw fail('bad_gifts'); return a; };
const own = async (env, user, list) => {
  const { results } = await env.DB.prepare('SELECT id,item,price,bonus FROM gifts WHERE user_id=?1 AND gone IS NULL AND id IN (SELECT value FROM json_each(?2))').bind(user.id, JSON.stringify(list)).all();
  if (results.length !== list.length) throw fail('no_gift', 409);
  return results;
};
const MINE = 'user_id=?1 AND gone IS NULL AND id IN (SELECT value FROM json_each(?2))';
const take = (env, user, list, n) => env.DB.prepare(`UPDATE gifts SET gone=?3 WHERE ${MINE} AND (SELECT count(*) FROM gifts WHERE ${MINE})=?4`).bind(user.id, JSON.stringify(list), n, list.length);
// Обмін подарунків на новий (апгрейд, злиття). item=null: подарунки згоріли.
async function swap(env, user, game, gifts, state, item, fair) {
  const n = uid(), id = uid(), db = env.DB, bonus = gifts.some(g => g.bonus) ? 1 : 0;
  const r = await db.batch([mk(env, user), take(env, user, gifts.map(g => g.id), n),
    db.prepare("INSERT INTO rounds(id,user_id,game,real,bonus,status,state,at,fair) SELECT ?1,?2,?3,0,0,'done',?4,?5,?7 WHERE EXISTS(SELECT 1 FROM gifts WHERE gone=?6)").bind(id, user.id, game, JSON.stringify(state), sec(), n, JSON.stringify(fair)),
    ...(item ? [db.prepare('INSERT INTO gifts(user_id,item,price,bonus,src,at) SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM rounds WHERE id=?5)').bind(user.id, item, PRICE[item], bonus, id, sec())] : []),
    ...tail(env, user)]);
  if (r[1].meta.changes !== gifts.length) throw fail('no_gift', 409);
  if (item) await db.batch([...live(env, user, [item]), db.prepare('SELECT 1')]);
  return view(env, user, r);
}

/* ---------- що гравцю можна бачити, поки гра триває ---------- */
const mult = t => Math.floor(Math.exp(t * FLY) * 100) / 100;
const show = r => {
  const s = JSON.parse(r.state), bet = r.real + r.bonus;
  return { mines: () => ({ bet, n: s.n, o: s.o }), house: () => ({ bet, r: s.r }), road: () => ({ bet, d: s.d, n: s.n }), bj: () => ({ bet, p: s.p, d: [s.d[0]] }), rocket: () => ({ bet, auto: s.auto }) }[r.game]?.();
};
const lobby = () => { const names = shuffle([...Array(30).keys()]).slice(0, 3 + int(2)); return names.map(n => ({ n, b: pick([50, 80, 100, 150, 200, 300, 450]) })); };
const setLobby = async (env, user) => { const l = lobby(); await env.DB.batch([mk(env, user), env.DB.prepare('UPDATE purse SET arena=?2 WHERE user_id=?1').bind(user.id, JSON.stringify(l))]); return l; };

/* ---------- спільна ракета: один раунд на всіх, ставлять лише справжні гравці ---------- */
export const WAIT = 7000, PAUSE = 3200;
const sleep = ms => new Promise(k => setTimeout(k, ms));
// Поточний раунд. Новий з'являється, коли його хтось просить; id не дає двом запитам створити два раунди.
async function flight(env) {
  const last = () => env.DB.prepare('SELECT * FROM flights ORDER BY id DESC LIMIT 1').first(), c = await last(), now = Date.now();
  if (c && now < c.ends + PAUSE) return c;
  const id = (c?.id || 0) + 1, server = seed(), { cr } = RESULT.rocket({}, reader(await numbers(server, 'rocket', id)));
  let ms = Math.max(0, Math.floor(Math.log(cr) / FLY * 1000)); while (mult(ms / 1000) < cr) ms++;
  await env.DB.prepare('INSERT OR IGNORE INTO flights(id,server,hash,cr,starts,ends) VALUES(?,?,?,?,?,?)').bind(id, server, await sha(server), cr, now + WAIT, now + WAIT + ms).run();
  return last();
}
// Незавершена ставка гравця. Точку вибуху беремо з раунду (у старих окремих раундах вона в state).
async function myRocket(env, user) {
  const r = await env.DB.prepare("SELECT r.*, f.cr, f.starts, f.ends FROM rounds r LEFT JOIN flights f ON f.id=r.flight WHERE r.user_id=? AND r.game='rocket' AND r.status='open'").bind(user.id).first();
  if (!r) return null;
  const s = JSON.parse(r.state);
  return { ...r, bet: r.real + r.bonus, s, cr: r.flight ? r.cr : s.cr, starts: r.flight ? r.starts : s.t0 };
}
// Розрахунок. claim: гравець забирає сам. Точку вибуху у відповідь не кладемо: раунд ще може тривати для інших.
async function rocketSettle(env, user, r, claim) {
  const { auto } = r.s, t = (Date.now() - r.starts) / 1000;
  if (t < 0) { if (claim === undefined) return null; throw fail('too_early', 409); }
  const m = mult(t), hit = auto > 1 && auto < r.cr && m >= auto, end = async x => { const payout = cap(r.bet * x); return { done: 1, id: r.flight, bet: r.bet, m: x, payout, ...await advance(env, user, r, { ...r.s, m: x }, { done: true, payout }) }; };
  if (hit || m >= r.cr) return end(hit ? auto : 0);
  return claim === undefined ? null : end(Math.min(m, claim >= 1 ? Math.floor(claim * 100 + 1e-6) / 100 : m));
}
// Те, що бачать усі: час, хеш, ставки справжніх гравців під ніками. Точка вибуху лише після вибуху.
async function flightView(env, user, c) {
  const [a, b] = await env.DB.batch([env.DB.prepare("SELECT user_id, real+bonus AS b, status, state FROM rounds WHERE flight=? ORDER BY real+bonus DESC, at LIMIT 500").bind(c.id), env.DB.prepare('SELECT cr FROM flights WHERE ends<=? ORDER BY id DESC LIMIT 10').bind(Date.now())]);
  const now = Date.now(), boom = now >= c.ends, m = now < c.starts ? 0 : mult((now - c.starts) / 1000);
  const list = a.results.map(x => { const s = JSON.parse(x.state), auto = s.auto > 1 && s.auto < c.cr && m >= s.auto; return { n: nick(x.user_id), b: x.b, o: x.status === 'done' ? s.m || 0 : auto ? s.auto : 0, ...(x.user_id === user.id && { me: 1 }) }; });
  return { id: c.id, hash: c.hash, now, starts: c.starts, ...(boom && { cr: c.cr }), n: list.length, bank: list.reduce((q, x) => q + x.b, 0), list: list.filter((x, i) => i < 50 || x.me), last: b.results.map(x => x.cr),
    sig: [c.id, boom ? 1 : 0, list.length, list.filter(x => x.o).length].join(':') };
}

const OPS = {
  async state(env, user) {
    const [, o, p, f, ...t] = await env.DB.batch([mk(env, user), env.DB.prepare("SELECT * FROM rounds WHERE user_id=? AND status='open'").bind(user.id),
      env.DB.prepare('SELECT * FROM purse WHERE user_id=?').bind(user.id), env.DB.prepare('SELECT count(*) AS n FROM referrals WHERE referrer_id=?').bind(user.id), ...tail(env, user)]);
    const me = p.results[0];
    return view(env, user, t, { rounds: Object.fromEntries(o.results.map(r => [r.game, show(r)])), dailyIn: Math.max(0, me.daily_at + DAY - sec()), friendCases: Math.max(0, f.results[0].n - me.friend_used), maxWin: MAX_WIN });
  },
  async case(env, user, b) {
    const c = Object.hasOwn(CASES, b.c) && CASES[b.c], n = c?.p ? b.n : 1;
    if (!c || !Number.isInteger(n) || n < 1 || n > 5) throw fail('bad_case');
    const f = c.p ? await draw(env, user, 'case', { c: b.c, n: b.t ? 1 : n }) : null, items = f ? f.items : [rollCase(b.c)];
    if (b.t) { // безкоштовне відкриття з паса; спершу ті, з яких подарунок можна вивести
      const k = 'k' + uid(), db = env.DB, one = 'FROM tickets WHERE used=?1';
      const r = await db.batch([mk(env, user),
        db.prepare('UPDATE tickets SET used=?3 WHERE id=(SELECT id FROM tickets WHERE user_id=?1 AND box=?2 AND used IS NULL ORDER BY bonus, id LIMIT 1)').bind(user.id, b.c, k),
        db.prepare(`INSERT INTO gifts(user_id,item,price,bonus,src,at) SELECT user_id,?2,?3,bonus,?1,?4 ${one}`).bind(k, items[0], PRICE[items[0]], sec()),
        db.prepare(`INSERT INTO rounds(id,user_id,game,real,bonus,status,state,at,fair) SELECT ?1,user_id,'case',0,0,'done',?2,?3,?4 ${one}`).bind(k, JSON.stringify({ c: b.c, items: items.slice(0, 1) }), sec(), f && JSON.stringify(f.fair)), ...tail(env, user)]);
      if (!r[1].meta.changes) throw fail('no_ticket', 409);
      await db.batch([...live(env, user, items.slice(0, 1)), db.prepare('SELECT 1')]);
      return view(env, user, r, { items: items.slice(0, 1) });
    }
    if (c.p) return { items, ...(await place(env, user, 'case', c.p * n, { c: b.c, items }, { items, fair: f.fair })).v };
    const k = uid(), day = b.c === 'day', db = env.DB; // безкоштовні: подарунок бонусний, вивести його ціну не можна
    const r = await db.batch([mk(env, user), day
      ? db.prepare('UPDATE purse SET daily_at=?2, daily_n=?3 WHERE user_id=?1 AND daily_at<=?2-86400').bind(user.id, sec(), k)
      : db.prepare('UPDATE purse SET friend_used=friend_used+1, friend_n=?2 WHERE user_id=?1 AND friend_used<(SELECT count(*) FROM referrals WHERE referrer_id=?1)').bind(user.id, k),
      db.prepare(`INSERT INTO gifts(user_id,item,price,bonus,src,at) SELECT ?1,?2,?3,1,?4,?5 FROM purse WHERE user_id=?1 AND ${day ? 'daily_n' : 'friend_n'}=?4`).bind(user.id, items[0], PRICE[items[0]], k, sec()), ...tail(env, user)]);
    if (!r[1].meta.changes) throw fail('too_early', 409);
    return view(env, user, r, { items, ...(day && { dailyIn: DAY }) });
  },
  pass: passState, pass_task: passTask, raffles,
  async pass_claim(env, user, b) { const c = await passClaim(env, user, b); return view(env, user, await env.DB.batch(tail(env, user)), { ...c, pass: await passState(env, user) }); },
  // Чесна гра: поточні хеші та останні 50 ігор. Сид сервера віддаємо лише для вже змінених сидів.
  async fair(env, user) {
    const s = await seeds(env, user), [old, rs] = (await env.DB.batch([
      env.DB.prepare('SELECT hash, server, client, n FROM seed_log WHERE user_id=? ORDER BY id DESC LIMIT 1').bind(user.id),
      env.DB.prepare("SELECT r.id, r.game, r.real+r.bonus AS bet, r.payout, r.at, r.state, r.fair, r.flight, coalesce(l.server,f.server) AS server, f.cr FROM rounds r LEFT JOIN seed_log l ON l.user_id=r.user_id AND l.hash=json_extract(r.fair,'$.h') LEFT JOIN flights f ON f.id=r.flight AND f.ends<=?2 WHERE r.user_id=?1 AND r.status='done' ORDER BY r.at DESC, r.rowid DESC LIMIT 50").bind(user.id, Date.now())])).map(x => x.results);
    return { hash: s.hash, nextHash: s.next_hash, client: s.client, nonce: s.nonce, last: old[0] || null,
      games: rs.map(({ state, fair, cr, ...g }) => { const st = { ...JSON.parse(state), ...(cr && { cr }) }, f = fair && JSON.parse(fair); return { ...g, items: st.items || (st.item ? [st.item] : st.ok && st.to ? [st.to] : []), fair: f, ...(f && (!g.flight || g.server) && proof(g.game, st, g.bet)) }; }) };
  },
  // Зміна сида: старий розкривається, діє наступний, хеш якого вже було показано. Під час незавершеної гри не можна: гравець побачив би міни.
  async fair_change(env, user, b) {
    if (!/^[\w-]{1,64}$/.test(b.client || '')) throw fail('bad_seed');
    await seeds(env, user);
    const n = seed(), free = "NOT EXISTS(SELECT 1 FROM rounds WHERE user_id=?1 AND status='open')", r = await env.DB.batch([
      env.DB.prepare(`INSERT INTO seed_log(user_id,hash,server,client,n,at) SELECT user_id,hash,server,client,nonce,?2 FROM seeds WHERE user_id=?1 AND ${free}`).bind(user.id, sec()),
      env.DB.prepare(`UPDATE seeds SET server=next, hash=next_hash, next=?2, next_hash=?3, client=?4, nonce=0 WHERE user_id=?1 AND ${free}`).bind(user.id, n, await sha(n), b.client)]);
    if (!r[1].meta.changes) throw fail('round_open', 409);
    return OPS.fair(env, user);
  },
  async sell(env, user, b) {
    const list = ids(b.ids, 1000), n = 's' + uid();
    const sum = f => `(SELECT coalesce(sum(price),0) FROM gifts WHERE gone=?2 AND bonus=${f})`;
    const r = await env.DB.batch([mk(env, user), take(env, user, list, n), env.DB.prepare(`UPDATE purse SET real=real+${sum(0)}, bonus=bonus+${sum(1)} WHERE user_id=?1`).bind(user.id, n), ...tail(env, user)]);
    if (r[1].meta.changes !== list.length) throw fail('no_gift', 409);
    return view(env, user, r);
  },
  async upgrade(env, user, b) {
    if (!SHOP.includes(b.to)) throw fail('bad_item');
    const g = b.gift == null ? null : await own(env, user, ids([b.gift], 1)), v = g ? g[0].price : betOf(b, 'up'), p = chance(v, b.to);
    if (!p) throw fail('bad_item');
    const { roll, ok, fair } = await draw(env, user, 'up', { p }), state = { v, to: b.to, p, roll, ok }, items = ok ? [b.to] : [];
    return { roll, p, ok, ...(g ? await swap(env, user, 'up', g, state, ok ? b.to : null, fair) : (await place(env, user, 'up', v, state, { items, fair })).v) };
  },
  async merge(env, user, b) {
    const g = await own(env, user, ids(b.gifts, 5)); if (g.length < 2) throw fail('bad_gifts');
    const c = mergeOf(g.map(x => x.price)), { roll, item, fair } = await draw(env, user, 'merge', c);
    return { item, ...await swap(env, user, 'merge', g, { from: g.map(x => x.item), ...c, roll, item }, item, fair) };
  },
  async plinko(env, user, b) {
    const bet = betOf(b, 'plinko'); if (![0, 1, 2].includes(b.mode)) throw fail('bad_mode');
    const f = await draw(env, user, 'plinko', { mode: b.mode }), r = cut(f), payout = cap(bet * r.x);
    return { ...r, payout, ...(await place(env, user, 'plinko', bet, { mode: b.mode, ...r }, { payout, fair: f.fair })).v };
  },
  async storm(env, user, b) { const bet = betOf(b, 'storm'), f = await draw(env, user, 'storm', {}), r = cut(f), payout = cap(bet * r.w * r.l); return { ...r, payout, ...(await place(env, user, 'storm', bet, r, { payout, fair: f.fair })).v }; },
  async flight(env, user, b) { const bet = betOf(b, 'flight'), f = await draw(env, user, 'flight', {}), r = cut(f), payout = r.ok ? cap(bet * r.m) : 0; return { ...r, payout, ...(await place(env, user, 'flight', bet, r, { payout, fair: f.fair })).v }; },
  async arena_lobby(env, user) { return { lobby: await setLobby(env, user) }; },
  async arena(env, user, b) {
    const bet = betOf(b, 'arena'), l = JSON.parse((await env.DB.prepare('SELECT arena FROM purse WHERE user_id=?').bind(user.id).first())?.arena || 'null');
    if (!l) throw fail('no_lobby', 409);
    const bank = l.reduce((a, x) => a + x.b, bet), { roll, win, fair } = await draw(env, user, 'arena', { l, bet });
    const payout = win === l.length ? cap(bank * .9) : 0, v = (await place(env, user, 'arena', bet, { l, win, roll }, { payout, fair })).v;
    return { win, bank, payout, next: await setLobby(env, user), ...v };
  },
  async mines_start(env, user, b) {
    const bet = betOf(b, 'mines'); if (![3, 5, 10, 15].includes(b.n)) throw fail('bad_mode');
    const { m, fair } = await draw(env, user, 'mines', { n: b.n });
    return (await place(env, user, 'mines', bet, { n: b.n, m, o: [] }, { done: false, fair })).v;
  },
  async mines_open(env, user, b) {
    const r = await openRound(env, user, 'mines'), { n, m, o } = r.s;
    if (!Number.isInteger(b.i) || b.i < 0 || b.i > 24 || o.includes(b.i)) throw fail('bad_cell');
    const s = { ...r.s, o: [...o, b.i] }, dead = m.includes(b.i), all = !dead && s.o.length === 25 - n, payout = all ? cap(r.bet * minesX(s.o.length, n)) : 0;
    const v = await advance(env, user, r, s, { done: dead || all, payout });
    return { ...v, dead, done: dead || all, payout, ...((dead || all) && { m }) };
  },
  async mines_out(env, user) {
    const r = await openRound(env, user, 'mines'), { n, m, o } = r.s; if (!o.length) throw fail('no_move', 409);
    const payout = cap(r.bet * minesX(o.length, n));
    return { ...await advance(env, user, r, r.s, { done: true, payout }), payout, m };
  },
  async house_start(env, user, b) { const bet = betOf(b, 'house'), { g, fair } = await draw(env, user, 'house', {}); return (await place(env, user, 'house', bet, { g, r: [] }, { done: false, fair })).v; },
  async house_open(env, user, b) {
    const r = await openRound(env, user, 'house'), k = r.s.r.length, g = r.s.g[k];
    if (![0, 1, 2].includes(b.d)) throw fail('bad_cell');
    const s = { ...r.s, r: [...r.s.r, { p: b.d, g }] }, dead = g === b.d, all = !dead && k === 5, payout = all ? cap(r.bet * houseX(6)) : 0;
    return { ...await advance(env, user, r, s, { done: dead || all, payout }), g, dead, done: dead || all, payout };
  },
  async house_out(env, user) {
    const r = await openRound(env, user, 'house'), k = r.s.r.length; if (!k) throw fail('no_move', 409);
    const payout = cap(r.bet * houseX(k)); return { ...await advance(env, user, r, r.s, { done: true, payout }), payout };
  },
  async road_start(env, user, b) { const bet = betOf(b, 'road'); if (![0, 1, 2, 3].includes(b.d)) throw fail('bad_mode'); const { go, fair } = await draw(env, user, 'road', { d: b.d }); return (await place(env, user, 'road', bet, { d: b.d, n: 0, go }, { done: false, fair })).v; },
  async road_go(env, user) {
    const r = await openRound(env, user, 'road'), n = r.s.n + 1, ok = r.s.go ? r.s.go[n - 1] : rnd() < ROAD[r.s.d], all = ok && n === 12, payout = all ? cap(r.bet * roadX(12, r.s.d)) : 0;
    return { ...await advance(env, user, r, { ...r.s, n, ok }, { done: !ok || all, payout }), ok, n, done: !ok || all, payout };
  },
  async road_out(env, user) {
    const r = await openRound(env, user, 'road'); if (!r.s.n) throw fail('no_move', 409);
    const payout = cap(r.bet * roadX(r.s.n, r.s.d)); return { ...await advance(env, user, r, r.s, { done: true, payout }), payout };
  },
  async bj_start(env, user, b) {
    const bet = betOf(b, 'bj'), { k, fair } = await draw(env, user, 'bj', {}), s = { p: [k.pop(), k.pop()], d: [k.pop(), k.pop()], k };
    if (pts(s.p) < 21) return { p: s.p, d: [s.d[0]], ...(await place(env, user, 'bj', bet, s, { done: false, fair })).v };
    const x = bjEnd(s), payout = cap(bet * x); return { p: s.p, d: s.d, x, payout, done: 1, ...(await place(env, user, 'bj', bet, s, { payout, fair })).v };
  },
  async bj_move(env, user, b) {
    const r = await openRound(env, user, 'bj'), s = r.s, a = b.a;
    if (!['hit', 'stand', 'double'].includes(a) || a === 'double' && s.p.length !== 2) throw fail('bad_move');
    if (a !== 'stand') s.p.push(s.k.pop());
    if (a === 'hit' && pts(s.p) < 21) return { p: s.p, d: [s.d[0]], ...await advance(env, user, r, s) };
    const extra = a === 'double' ? r.bet : 0, x = bjEnd(s), payout = cap((r.bet + extra) * x);
    return { p: s.p, d: s.d, x, payout, bet: r.bet + extra, done: 1, ...await advance(env, user, r, s, { done: true, payout, extra }) };
  },
  // Стан спільного раунду. Тримаємо запит до 15 секунд і відповідаємо, щойно щось змінилося: нова ставка, хтось забрав, вибух, новий раунд.
  async rocket_live(env, user, b) {
    for (const stop = Date.now() + 15000; ;) {
      const my = await myRocket(env, user), mine = my && await rocketSettle(env, user, my).catch(e => { if (e.message !== 'busy') throw e; return null; });
      const c = await flight(env), v = await flightView(env, user, c), now = Date.now();
      if (mine || v.sig !== b.sig || now >= stop) return { ...v, ...(mine ? { mine } : my && my.flight === c.id && { my: { bet: my.bet, auto: my.s.auto } }) };
      const at = my && my.s.auto > 1 && my.s.auto < c.cr ? c.starts + Math.log(my.s.auto) / FLY * 1000 + 15 : Infinity;
      await sleep(Math.max(20, Math.min(1200, ...[c.ends, c.ends + PAUSE, at].filter(x => x > now).map(x => x - now + 2))));
    }
  },
  async rocket_bet(env, user, b) {
    const bet = betOf(b, 'rocket'), auto = b.auto > 1 ? Math.floor(Math.min(500, b.auto) * 100 + 1e-6) / 100 : 0;
    const old = await myRocket(env, user); if (old) await rocketSettle(env, user, old);
    const c = await flight(env);
    if (Date.now() >= c.starts) return { late: 1 };
    const p = await place(env, user, 'rocket', bet, { auto }, { done: false, fair: { h: c.hash, c: 'rocket', n: c.id }, flight: c.id }).catch(e => { if (e.message === 'low_balance' && Date.now() >= c.starts) return null; throw e; });
    return p ? { ...p.v, id: c.id } : { late: 1 };
  },
  async rocket_out(env, user, b) { const r = await myRocket(env, user); if (!r) throw fail('no_round', 409); return rocketSettle(env, user, r, typeof b.m === 'number' ? b.m : 0); },
};
// Поки GAMES не дорівнює live, грати на справжній баланс може лише адміністратор.
export const gamesOpen = (env, user) => env.GAMES === 'live' || isAdmin(env, user);
export const play = (env, user, op, b) => {
  if (!Object.hasOwn(OPS, op)) throw fail('not_found', 404);
  if (!gamesOpen(env, user)) throw fail('games_closed', 403);
  return OPS[op](env, user, b);
};
