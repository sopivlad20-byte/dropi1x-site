// Розіграші: щогодини, щодня, щотижня. Бере участь кожен, хто за цей час поповнив баланс на потрібну суму. Переможця обирає сервер.
import { PRICE } from './catalog.js';
import { numbers, sha } from './fair.js';
import { nick } from './social.js';

// Приз не можна вивести: поповнені зірки лишаються в гравця, тож інакше один учасник щодня забирав би тисячі зірок за власні ж гроші.
const PRIZE_BONUS = 1;
export const RAFFLES = { h: { need: 50, item: 'alm' }, d: { need: 150, item: 'kub2' }, w: { need: 500, item: 'krz' } };
const SHIFT = 7200, DAY = 86400, sec = () => Math.floor(Date.now() / 1000); // доба й тиждень за Києвом (UTC+2), тиждень з понеділка
const uid = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
export const period = (k, t) => {
  const len = { h: 3600, d: DAY, w: 7 * DAY }[k], off = { h: 0, d: SHIFT, w: SHIFT + 3 * DAY }[k], s = Math.floor((t + off) / len) * len - off;
  return [s, s + len];
};
// Учасники: сума поповнень, зарахованих у цей час.
const ENTER = "SELECT user_id FROM orders WHERE status='paid' AND paid_at>=?1 AND paid_at<?2 AND substr(item_id,1,6)='topup_' GROUP BY user_id HAVING sum(CAST(substr(item_id,7) AS INTEGER))>=?3";

async function draw(env, r) {
  const { results } = await env.DB.prepare(ENTER + ' ORDER BY user_id').bind(r.starts, r.ends, RAFFLES[r.k].need).all(), n = results.length;
  const place = n ? Math.floor((await numbers(r.seed, 'raffle-' + r.k, r.starts))[0] * n) : null, winner = n ? results[place].user_id : null, id = uid();
  // Одна транзакція: приз отримує лише той запит, який справді закрив розіграш.
  await env.DB.batch([env.DB.prepare('UPDATE raffles SET drawn=?3, n=?4, place=?5, winner=?6 WHERE k=?1 AND starts=?2 AND drawn IS NULL').bind(r.k, r.starts, id, n, place, winner),
    env.DB.prepare('INSERT INTO gifts(user_id,item,price,bonus,src,at) SELECT winner,item,?2,?3,drawn,?4 FROM raffles WHERE drawn=?1 AND winner IS NOT NULL').bind(id, PRICE[r.item], PRIZE_BONUS, sec()),
    env.DB.prepare('INSERT INTO wins(user_id,item,at) SELECT winner,item,?2 FROM raffles WHERE drawn=?1 AND winner IS NOT NULL').bind(id, sec())]);
}
// Запускає cron щогодини і кожен перегляд сторінки: закриває минулі розіграші, відкриває поточні.
export async function tick(env, t = sec()) {
  const { results } = await env.DB.prepare('SELECT * FROM raffles WHERE drawn IS NULL AND ends<=? ORDER BY ends LIMIT 20').bind(t).all();
  for (const r of results) await draw(env, r);
  const q = [];
  for (const k in RAFFLES) { const [s, e] = period(k, t), seed = uid(); q.push(env.DB.prepare('INSERT OR IGNORE INTO raffles(k,starts,ends,item,seed,hash) VALUES(?,?,?,?,?,?)').bind(k, s, e, RAFFLES[k].item, seed, await sha(seed))); }
  await env.DB.batch(q);
}
export async function raffles(env, user) {
  const t = sec(); await tick(env, t);
  const out = {};
  for (const k in RAFFLES) {
    const [s, e] = period(k, t), { need, item } = RAFFLES[k], [cur, sum, n, last] = (await env.DB.batch([
      env.DB.prepare('SELECT hash FROM raffles WHERE k=? AND starts=?').bind(k, s),
      env.DB.prepare("SELECT coalesce(sum(CAST(substr(item_id,7) AS INTEGER)),0) AS n FROM orders WHERE user_id=? AND status='paid' AND paid_at>=? AND paid_at<? AND substr(item_id,1,6)='topup_'").bind(user.id, s, e),
      env.DB.prepare(`SELECT count(*) AS n FROM (${ENTER})`).bind(s, e, need),
      env.DB.prepare('SELECT * FROM raffles WHERE k=? AND drawn IS NOT NULL AND winner IS NOT NULL ORDER BY starts DESC LIMIT 1').bind(k)])).map(x => x.results[0]);
    out[k] = { need, item, left: e - t, sum: sum.n, in: sum.n >= need, n: n.n, hash: cur.hash, bonus: PRIZE_BONUS,
      last: last ? { nick: nick(last.winner), me: last.winner === user.id, n: last.n, place: last.place + 1, seed: last.seed, hash: last.hash, starts: last.starts, item: last.item } : null };
  }
  return out;
}
