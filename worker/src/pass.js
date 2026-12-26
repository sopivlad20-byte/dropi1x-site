// Пас: рівні, завдання дня, нагороди й VIP. Усе рахує сервер, телефон лише показує.
import { PRICE, PASS } from './catalog.js';

export const SEASON = 30 * 86400, PASS_PRICE = 500, STEP = 5;
// Нагороди VIP-доріжки можна вивести (рішення власника). Безкоштовна доріжка бонусна: інакше гроші роздавав би кожен новий акаунт.
const VIP_BONUS = 0;
const sec = () => Math.floor(Date.now() / 1000), SHIFT = 7200; // доба завдань починається опівночі за Києвом (UTC+2)
const dayOf = t => Math.floor((t + SHIFT) / 86400);
const uid = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const fail = (error, status = 409) => Object.assign(Error(error), { status });

// Рядок паса; коли сезон минув, починається новий.
export const ensurePass = (env, user, t = sec()) => [
  env.DB.prepare('INSERT OR IGNORE INTO pass(user_id,ends) VALUES(?1,?2)').bind(user.id, t + SEASON),
  env.DB.prepare('UPDATE pass SET season=season+1, xp=0, vip=0, ends=?2 WHERE user_id=?1 AND ends<=?3').bind(user.id, t + SEASON, t),
];
// Завдання дня: подарунок дня і три з переліку, ті самі для всіх.
export const tasksOf = day => {
  const d = new Date(day * 864e5), l = [];
  for (let j = 0; j < 3; j++) { const k = (d.getUTCDate() - 1) * 3 + j, n = (k + d.getUTCMonth() * 5) % PASS.tasks.length; l.push({ n, b: PASS.tasks[n][1][Math.floor(k / PASS.tasks.length)] }); }
  return l;
};
const GAME = { 'Кейси': 'case', 'Ракета': 'rocket', 'Апгрейд': 'up', 'Міни': 'mines', 'Дорога': 'road', Plinko: 'plinko', 'Шторм': 'storm', 'Блекджек': 'bj', 'Особняк': 'house', 'Рейс': 'flight', 'Злиття': 'merge', 'Арена': 'arena' };

export async function passState(env, user) {
  const t = sec(), day = dayOf(t), from = day * 86400 - SHIFT, r = await env.DB.batch([...ensurePass(env, user, t),
    env.DB.prepare('SELECT * FROM pass WHERE user_id=?').bind(user.id),
    env.DB.prepare('SELECT i FROM pass_tasks WHERE user_id=? AND day=?').bind(user.id, day),
    env.DB.prepare('SELECT c.k, c.i FROM pass_claims c JOIN pass p ON p.user_id=c.user_id AND p.season=c.season WHERE c.user_id=?').bind(user.id),
    env.DB.prepare(`SELECT game, count(*) AS n, sum(payout>real+bonus OR (game='up' AND json_extract(state,'$.ok'))) AS w FROM rounds WHERE user_id=?1 AND at>=?2 AND status='done' GROUP BY game`).bind(user.id, from),
    env.DB.prepare('SELECT daily_at FROM purse WHERE user_id=?').bind(user.id),
    env.DB.prepare('SELECT box, count(*) AS n FROM tickets WHERE user_id=? AND used IS NULL GROUP BY box').bind(user.id)]);
  const [p, done, claims, games, purse, tk] = r.slice(2).map(x => x.results), ok = new Set(done.map(x => x.i)), me = p[0];
  const count = k => k === '*g' ? games.reduce((a, g) => a + g.n, 0) : k === '*w' ? games.reduce((a, g) => a + (g.w || 0), 0) : games.find(g => g.game === GAME[k])?.n || 0;
  const tasks = [{ n: -1, b: 1, a: +((purse[0]?.daily_at || 0) >= from) }, ...tasksOf(day).map(x => ({ ...x, a: count(PASS.tasks[x.n][0]) }))].map((x, i) => ({ ...x, done: ok.has(i) }));
  return { day, season: me.season, xp: me.xp, vip: me.vip, endsIn: me.ends - t, dayIn: (day + 1) * 86400 - SHIFT - t, got: ok.size * STEP, tasks, claims: claims.map(c => c.k + c.i), tickets: Object.fromEntries(tk.map(x => [x.box, x.n])) };
}

export async function passTask(env, user, b) {
  const s = await passState(env, user), t = Number.isInteger(b.i) && s.tasks[b.i];
  if (!t || t.a < t.b) throw fail('task_open');
  if (s.xp >= 500) throw fail('pass_done');
  const n = uid(), r = await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO pass_tasks(user_id,day,i,nonce) VALUES(?,?,?,?)').bind(user.id, s.day, b.i, n),
    env.DB.prepare(`UPDATE pass SET xp=min(500,xp+${STEP}) WHERE user_id=?1 AND EXISTS(SELECT 1 FROM pass_tasks WHERE user_id=?1 AND day=?2 AND i=?3 AND nonce=?4)`).bind(user.id, s.day, b.i, n)]);
  if (!r[0].meta.changes) throw fail('taken');
  return passState(env, user);
}

// Нагороди: одна ('v12') або всі доступні. Видаються лише ті, що справді записались у pass_claims цим запитом.
export async function passClaim(env, user, b) {
  const all = b.r === 'all', m = /^([fv])([1-9]|[1-4]\d|50)$/.exec(b.r || '');
  if (!all && !m) throw fail('bad_reward', 400);
  const list = [];
  for (const k of ['f', 'v']) PASS[k].forEach((w, j) => { if (all || (m[1] === k && +m[2] === j + 1)) list.push({ k, i: j + 1, box: w[0] === 'c' ? w.slice(2) : null, item: w[0] === 'i' ? w.slice(2) : null, price: PRICE[w.slice(2)] || 0, bonus: k === 'v' ? VIP_BONUS : 1 }); });
  const n = 'p' + uid(), js = JSON.stringify(list), t = sec(), J = "json_each(?2) j ON json_extract(j.value,'$.k')=c.k AND json_extract(j.value,'$.i')=c.i", v = f => `json_extract(j.value,'$.${f}')`;
  const r = await env.DB.batch([...ensurePass(env, user, t),
    env.DB.prepare(`INSERT OR IGNORE INTO pass_claims(user_id,season,k,i,nonce) SELECT p.user_id,p.season,${v('k')},${v('i')},?3 FROM pass p, json_each(?2) j WHERE p.user_id=?1 AND ${v('i')}*10<=p.xp AND (${v('k')}='f' OR p.vip=1)`).bind(user.id, js, n),
    env.DB.prepare(`INSERT INTO gifts(user_id,item,price,bonus,src,at) SELECT c.user_id,${v('item')},${v('price')},${v('bonus')},?1,?3 FROM pass_claims c JOIN ${J} WHERE c.nonce=?1 AND ${v('item')} IS NOT NULL ORDER BY c.k,c.i`).bind(n, js, t),
    env.DB.prepare(`INSERT INTO tickets(user_id,box,bonus) SELECT c.user_id,${v('box')},${v('bonus')} FROM pass_claims c JOIN ${J} WHERE c.nonce=?1 AND ${v('box')} IS NOT NULL`).bind(n, js)]);
  if (!r[2].meta.changes) throw fail('no_reward');
  return { n: r[2].meta.changes };
}

// Покупка VIP. Списання й увімкнення в одній транзакції: двічі не спишеться.
export async function passBuy(env, user, BALANCE) {
  const t = sec(), item = 'pass_' + uid();
  const r = await env.DB.batch([...ensurePass(env, user, t),
    env.DB.prepare(`INSERT INTO spends(user_id,item,stars) SELECT ?1,?2,?3 WHERE ${BALANCE}>=?3 AND EXISTS(SELECT 1 FROM pass WHERE user_id=?1 AND vip=0)`).bind(user.id, item, PASS_PRICE),
    env.DB.prepare('UPDATE pass SET vip=1, ends=?3 WHERE user_id=?1 AND EXISTS(SELECT 1 FROM spends WHERE user_id=?1 AND item=?2)').bind(user.id, item, t + SEASON)]);
  return r[2].meta.changes > 0;
}
