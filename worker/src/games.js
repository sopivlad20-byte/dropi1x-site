// Ігри на головному балансі. Усе випадкове, усі суми й перевірки тільки тут: телефон лише показує результат.
import { PRICE, CASES } from './catalog.js';
import { passState, passTask, passClaim } from './pass.js';
import { BALANCE, TOPUP_ON, isAdmin } from './ledger.js';

const fail = (error, status = 400) => Object.assign(Error(error), { status });
const uid = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const sec = () => Math.floor(Date.now() / 1000);
// Випадкове число [0;1) з 53 біт криптографічного генератора.
export const rnd = () => { const [a, b] = crypto.getRandomValues(new Uint32Array(2)); return ((a >>> 5) * 2 ** 26 + (b >>> 6)) / 2 ** 53; };
const int = n => Math.floor(rnd() * n), pick = a => a[int(a.length)];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------- правила: ті самі числа, що й у index.html ---------- */
export const MIN = { up: 1, road: 10, rocket: 10, storm: 5, flight: 10, house: 10, mines: 5, bj: 10, plinko: 10, arena: 5 };
export const MAX_WIN = 50000, MAX_BET = 1e6, DAY = 86400;
const cap = x => Math.min(MAX_WIN, Math.floor(x + 1e-9));
export const minesX = (k, n) => { let p = .88; for (let i = 0; i < k; i++) p *= (25 - i) / (25 - n - i); return p; };
export const houseX = n => .88 * 1.5 ** n;
const ROAD = [.88, .78, .64, .46];
export const roadX = (n, d) => Math.max(1.01, .89 / ROAD[d] ** n);
const PLINKO = [[5, 2, 1.3, 1, .88, .5], [20, 4.5, 1.8, 1.1, .5, .4], [100, 9, 1.8, .7, .3, .2]];
const STORM = [10.5, 5.3, 3, 1.9, 1.4, .9], STORM_W = [.13, .15, .17, .18, .185, .185];
const FLY = .13;
// Імовірності в кейсі: чим дорожчий подарунок, тим рідше, середнє дорівнює 84% ціни.
const odds = Object.fromEntries(Object.entries(CASES).map(([id, { p, it }]) => {
  const t = p ? p * .84 : id === 'day' ? 3.4 : 4.6; let lo = -1, hi = 8, w;
  for (let i = 0; i < 50; i++) { const k = (lo + hi) / 2; w = it.map(x => PRICE[x] ** -k); const S = w.reduce((a, b) => a + b), e = w.reduce((a, b, j) => a + b * PRICE[it[j]], 0) / S; e > t ? lo = k : hi = k; w = w.map(x => x / S); }
  return [id, w];
}));
export const caseOdds = odds;
export const rollCase = id => { let r = rnd(); const { it } = CASES[id], w = odds[id]; for (let i = 0; i < it.length; i++) if ((r -= w[i]) < 0) return it[i]; return it[0]; };
const SHOP = Object.keys(PRICE).filter(i => !/^x\d$/.test(i)); // x1…x5 лише у VIP-пасі
export const chance = (v, to) => v > 0 && PRICE[to] > v ? Math.min(.8, v / PRICE[to] * .84) : 0;
export const mergeOf = prices => {
  const v = prices.reduce((a, b) => a + b, 0) * .85, P = SHOP.map(i => ({ i, p: PRICE[i] })), l = P.filter(x => x.p <= v).slice(-4)[0] || P[0], h = P.filter(x => x.p > v * 1.25)[0] || P.at(-1);
  return { l: l.i, h: h.i, p: Math.max(.02, Math.min(.97, (v - l.p) / (h.p - l.p || 1))) };
};
export const stormRoll = () => {
  const g = Array.from({ length: 30 }, () => { let r = rnd(); for (let i = 0; i < 6; i++) if ((r -= STORM_W[i]) < 0) return i; return 5; });
  let w = 0; const hit = [];
  STORM.forEach((x, i) => { const n = g.filter(y => y === i).length; if (n >= 10) { hit.push(i); w += x * (n >= 14 ? 4 : n >= 12 ? 2 : 1); } });
  const u = rnd(), l = w && u < .22 ? u < .004 ? 100 : u < .02 ? 25 : u < .07 ? 8 : 3 : 1;
  return { g, hit, w, l };
};
export const flightRoll = () => {
  let m = 1; const ev = [];
  for (let i = 0; i < 7; i++) {
    const r = rnd();
    if (r < .34) { const a = pick([.2, .3, .5, 1]); m += a; ev.push(['+' + String(a).replace('.', ','), 1]); }
    else if (r < .43) { const k = r < .4 ? 2 : r < .425 ? 3 : 5; m *= k; ev.push(['×' + k, 1]); }
    else if (r < .68) { m /= 2; ev.push(['½', 0]); } else ev.push(['', 2]);
  }
  return { ev, m, ok: rnd() < .37 };
};
export const plinkoRoll = mode => { const path = Array.from({ length: 10 }, () => int(2)), k = path.reduce((a, b) => a + b, 0); return { path, k, x: PLINKO[mode][Math.min(k, 10 - k)] }; };
export const crash = () => Math.min(500, Math.max(1, Math.floor(89 / (1 - rnd())) / 100));
const pts = h => { let t = 0, a = 0; for (const c of h) t += c[0] === 'A' ? (a++, 11) : 'TJQK'.includes(c[0]) ? 10 : +c[0]; while (t > 21 && a--) t -= 10; return t; };
const deck = () => shuffle([...'♠♥♣♦'].flatMap(c => [...'A23456789TJQK'].map(r => r + c)));
const bjEnd = s => { // дилер добирає до 17, далі порівнюємо
  const p = pts(s.p), nat = p === 21 && s.p.length === 2;
  if (p <= 21 && !nat) while (pts(s.d) < 17) s.d.push(s.k.pop());
  const d = pts(s.d), dn = d === 21 && s.d.length === 2;
  return p > 21 ? 0 : nat && !dn ? 2.2 : nat ? 0 : d > 21 || p > d ? 2 : 0;
};
export const bjTest = { deck, pts, bjEnd };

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
async function place(env, user, game, bet, state, { done = true, payout = 0, items = [] } = {}) {
  const id = uid(), n = uid(), db = env.DB;
  let r;
  try {
    r = await db.batch([mk(env, user),
      db.prepare(`INSERT INTO rounds(id,user_id,game,real,bonus,payout,status,state,nonce,at) SELECT ?2,?1,?3,min(?4,${REAL}),?4-min(?4,${REAL}),?5,?6,?7,?8,?9 WHERE ${REAL}+${BONUS}>=?4`)
        .bind(user.id, id, game, bet, payout, done ? 'done' : 'open', JSON.stringify(state), n, sec()),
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
async function swap(env, user, game, gifts, state, item) {
  const n = uid(), id = uid(), db = env.DB, bonus = gifts.some(g => g.bonus) ? 1 : 0;
  const r = await db.batch([mk(env, user), take(env, user, gifts.map(g => g.id), n),
    db.prepare("INSERT INTO rounds(id,user_id,game,real,bonus,status,state,at) SELECT ?1,?2,?3,0,0,'done',?4,?5 WHERE EXISTS(SELECT 1 FROM gifts WHERE gone=?6)").bind(id, user.id, game, JSON.stringify(state), sec(), n),
    ...(item ? [db.prepare('INSERT INTO gifts(user_id,item,price,bonus,src,at) SELECT ?1,?2,?3,?4,?5,?6 WHERE EXISTS(SELECT 1 FROM rounds WHERE id=?5)').bind(user.id, item, PRICE[item], bonus, id, sec())] : []),
    ...tail(env, user)]);
  if (r[1].meta.changes !== gifts.length) throw fail('no_gift', 409);
  if (item) await db.batch([...live(env, user, [item]), db.prepare('SELECT 1')]);
  return view(env, user, r);
}

/* ---------- що гравцю можна бачити, поки гра триває ---------- */
const elapsed = s => Math.max(0, Date.now() - s.t0) / 1000, mult = t => Math.floor(Math.exp(t * FLY) * 100) / 100;
const show = r => {
  const s = JSON.parse(r.state), bet = r.real + r.bonus;
  return { mines: () => ({ bet, n: s.n, o: s.o }), house: () => ({ bet, r: s.r }), road: () => ({ bet, d: s.d, n: s.n }), bj: () => ({ bet, p: s.p, d: [s.d[0]] }), rocket: () => ({ bet, auto: s.auto, t: elapsed(s) }) }[r.game]?.();
};
const lobby = () => { const names = shuffle([...Array(30).keys()]).slice(0, 3 + int(2)); return names.map(n => ({ n, b: pick([50, 80, 100, 150, 200, 300, 450]) })); };
const setLobby = async (env, user) => { const l = lobby(); await env.DB.batch([mk(env, user), env.DB.prepare('UPDATE purse SET arena=?2 WHERE user_id=?1').bind(user.id, JSON.stringify(l))]); return l; };

// Ракета. Точку вибуху обрано до старту й збережено; гравець дізнається її лише після вибуху або після того, як забрав.
async function rocketSettle(env, user, r, claim) {
  const { cr, auto } = r.s, m = mult(elapsed(r.s)), hit = auto > 1 && auto < cr && m >= auto;
  if (hit || m >= cr) { const x = hit ? auto : 0; return { done: 1, cr, m: x, payout: cap(r.bet * x), ...await advance(env, user, r, r.s, { done: true, payout: cap(r.bet * x) }) }; }
  if (claim === undefined) return null;
  const x = Math.min(m, claim >= 1 ? Math.floor(claim * 100 + 1e-6) / 100 : m), payout = cap(r.bet * x);
  return { done: 1, cr, m: x, payout, ...await advance(env, user, r, r.s, { done: true, payout }) };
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
    const items = Array.from({ length: n }, () => rollCase(b.c));
    if (b.t) { // безкоштовне відкриття з паса; спершу ті, з яких подарунок можна вивести
      const k = 'k' + uid(), db = env.DB, one = 'FROM tickets WHERE used=?1';
      const r = await db.batch([mk(env, user),
        db.prepare('UPDATE tickets SET used=?3 WHERE id=(SELECT id FROM tickets WHERE user_id=?1 AND box=?2 AND used IS NULL ORDER BY bonus, id LIMIT 1)').bind(user.id, b.c, k),
        db.prepare(`INSERT INTO gifts(user_id,item,price,bonus,src,at) SELECT user_id,?2,?3,bonus,?1,?4 ${one}`).bind(k, items[0], PRICE[items[0]], sec()),
        db.prepare(`INSERT INTO rounds(id,user_id,game,real,bonus,status,state,at) SELECT ?1,user_id,'case',0,0,'done',?2,?3 ${one}`).bind(k, JSON.stringify({ c: b.c, items: items.slice(0, 1) }), sec()), ...tail(env, user)]);
      if (!r[1].meta.changes) throw fail('no_ticket', 409);
      await db.batch([...live(env, user, items.slice(0, 1)), db.prepare('SELECT 1')]);
      return view(env, user, r, { items: items.slice(0, 1) });
    }
    if (c.p) return { items, ...(await place(env, user, 'case', c.p * n, { c: b.c, items }, { items })).v };
    const k = uid(), day = b.c === 'day', db = env.DB; // безкоштовні: подарунок бонусний, вивести його ціну не можна
    const r = await db.batch([mk(env, user), day
      ? db.prepare('UPDATE purse SET daily_at=?2, daily_n=?3 WHERE user_id=?1 AND daily_at<=?2-86400').bind(user.id, sec(), k)
      : db.prepare('UPDATE purse SET friend_used=friend_used+1, friend_n=?2 WHERE user_id=?1 AND friend_used<(SELECT count(*) FROM referrals WHERE referrer_id=?1)').bind(user.id, k),
      db.prepare(`INSERT INTO gifts(user_id,item,price,bonus,src,at) SELECT ?1,?2,?3,1,?4,?5 FROM purse WHERE user_id=?1 AND ${day ? 'daily_n' : 'friend_n'}=?4`).bind(user.id, items[0], PRICE[items[0]], k, sec()), ...tail(env, user)]);
    if (!r[1].meta.changes) throw fail('too_early', 409);
    return view(env, user, r, { items, ...(day && { dailyIn: DAY }) });
  },
  pass: passState, pass_task: passTask,
  async pass_claim(env, user, b) { const c = await passClaim(env, user, b); return view(env, user, await env.DB.batch(tail(env, user)), { ...c, pass: await passState(env, user) }); },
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
    const roll = rnd(), ok = roll < p, state = { v, to: b.to, p, roll, ok }, items = ok ? [b.to] : [];
    return { roll, p, ok, ...(g ? await swap(env, user, 'up', g, state, ok ? b.to : null) : (await place(env, user, 'up', v, state, { items })).v) };
  },
  async merge(env, user, b) {
    const g = await own(env, user, ids(b.gifts, 5)); if (g.length < 2) throw fail('bad_gifts');
    const c = mergeOf(g.map(x => x.price)), item = rnd() < c.p ? c.h : c.l;
    return { item, ...await swap(env, user, 'merge', g, { from: g.map(x => x.item), ...c, item }, item) };
  },
  async plinko(env, user, b) {
    const bet = betOf(b, 'plinko'); if (![0, 1, 2].includes(b.mode)) throw fail('bad_mode');
    const r = plinkoRoll(b.mode), payout = cap(bet * r.x);
    return { ...r, payout, ...(await place(env, user, 'plinko', bet, { mode: b.mode, ...r }, { payout })).v };
  },
  async storm(env, user, b) { const bet = betOf(b, 'storm'), r = stormRoll(), payout = cap(bet * r.w * r.l); return { ...r, payout, ...(await place(env, user, 'storm', bet, r, { payout })).v }; },
  async flight(env, user, b) { const bet = betOf(b, 'flight'), r = flightRoll(), payout = r.ok ? cap(bet * r.m) : 0; return { ...r, payout, ...(await place(env, user, 'flight', bet, r, { payout })).v }; },
  async arena_lobby(env, user) { return { lobby: await setLobby(env, user) }; },
  async arena(env, user, b) {
    const bet = betOf(b, 'arena'), l = JSON.parse((await env.DB.prepare('SELECT arena FROM purse WHERE user_id=?').bind(user.id).first())?.arena || 'null');
    if (!l) throw fail('no_lobby', 409);
    const bank = l.reduce((a, x) => a + x.b, bet); let r = rnd() * bank, win = l.length;
    for (let i = 0; i < l.length; i++) if ((r -= l[i].b) < 0) { win = i; break; } // win === l.length: гравець
    const payout = win === l.length ? cap(bank * .9) : 0, v = (await place(env, user, 'arena', bet, { l, win }, { payout })).v;
    return { win, bank, payout, next: await setLobby(env, user), ...v };
  },
  async mines_start(env, user, b) {
    const bet = betOf(b, 'mines'); if (![3, 5, 10, 15].includes(b.n)) throw fail('bad_mode');
    return (await place(env, user, 'mines', bet, { n: b.n, m: shuffle([...Array(25).keys()]).slice(0, b.n), o: [] }, { done: false })).v;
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
  async house_start(env, user, b) { return (await place(env, user, 'house', betOf(b, 'house'), { g: Array.from({ length: 6 }, () => int(3)), r: [] }, { done: false })).v; },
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
  async road_start(env, user, b) { const bet = betOf(b, 'road'); if (![0, 1, 2, 3].includes(b.d)) throw fail('bad_mode'); return (await place(env, user, 'road', bet, { d: b.d, n: 0 }, { done: false })).v; },
  async road_go(env, user) {
    const r = await openRound(env, user, 'road'), n = r.s.n + 1, ok = rnd() < ROAD[r.s.d], all = ok && n === 12, payout = all ? cap(r.bet * roadX(12, r.s.d)) : 0;
    return { ...await advance(env, user, r, { ...r.s, n, ok }, { done: !ok || all, payout }), ok, n, done: !ok || all, payout };
  },
  async road_out(env, user) {
    const r = await openRound(env, user, 'road'); if (!r.s.n) throw fail('no_move', 409);
    const payout = cap(r.bet * roadX(r.s.n, r.s.d)); return { ...await advance(env, user, r, r.s, { done: true, payout }), payout };
  },
  async bj_start(env, user, b) {
    const bet = betOf(b, 'bj'), k = deck(), s = { p: [k.pop(), k.pop()], d: [k.pop(), k.pop()], k };
    if (pts(s.p) < 21) return { p: s.p, d: [s.d[0]], ...(await place(env, user, 'bj', bet, s, { done: false })).v };
    const x = bjEnd(s), payout = cap(bet * x); return { p: s.p, d: s.d, x, payout, done: 1, ...(await place(env, user, 'bj', bet, s, { payout })).v };
  },
  async bj_move(env, user, b) {
    const r = await openRound(env, user, 'bj'), s = r.s, a = b.a;
    if (!['hit', 'stand', 'double'].includes(a) || a === 'double' && s.p.length !== 2) throw fail('bad_move');
    if (a !== 'stand') s.p.push(s.k.pop());
    if (a === 'hit' && pts(s.p) < 21) return { p: s.p, d: [s.d[0]], ...await advance(env, user, r, s) };
    const extra = a === 'double' ? r.bet : 0, x = bjEnd(s), payout = cap((r.bet + extra) * x);
    return { p: s.p, d: s.d, x, payout, bet: r.bet + extra, done: 1, ...await advance(env, user, r, s, { done: true, payout, extra }) };
  },
  async rocket_start(env, user, b) {
    const bet = betOf(b, 'rocket'), auto = b.auto > 1 ? Math.floor(Math.min(500, b.auto) * 100 + 1e-6) / 100 : 0;
    return (await place(env, user, 'rocket', bet, { cr: crash(), auto, t0: Date.now() }, { done: false })).v;
  },
  // Чекаємо вибуху до 20 секунд і лише тоді відповідаємо.
  async rocket_watch(env, user) {
    const r = await openRound(env, user, 'rocket'), { cr, auto } = r.s, x = auto > 1 && auto < cr ? auto : cr;
    const left = (Math.log(x) / FLY - elapsed(r.s)) * 1000 + 15;
    if (left > 0) await new Promise(k => setTimeout(k, Math.min(left, 20000)));
    const now = await openRound(env, user, 'rocket').catch(() => null);
    if (!now || now.id !== r.id) return { gone: 1 };
    return await rocketSettle(env, user, now) || { flying: 1 };
  },
  async rocket_out(env, user, b) { return rocketSettle(env, user, await openRound(env, user, 'rocket'), typeof b.m === 'number' ? b.m : 0); },
};
// Поки GAMES не дорівнює live, грати на справжній баланс може лише адміністратор.
export const gamesOpen = (env, user) => env.GAMES === 'live' || isAdmin(env, user);
export const play = (env, user, op, b) => {
  if (!Object.hasOwn(OPS, op)) throw fail('not_found', 404);
  if (!gamesOpen(env, user)) throw fail('games_closed', 403);
  return OPS[op](env, user, b);
};
