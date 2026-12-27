// Аналітика для адміністратора. Рахуємо з історії ігор і платежів; самі нічого не змінюємо.
import { PRICE } from './catalog.js';

const sec = () => Math.floor(Date.now() / 1000), SHIFT = 7200; // доба за Києвом (UTC+2)
export const adminIds = env => String(env.ADMIN_TG_IDS || '').split(',').map(s => s.trim()).filter(s => /^\d{1,16}$/.test(s)).map(Number);
// Скільки поставлено й повернуто в зірках. Подарунок рахуємо за ціною: і поставлений (апгрейд, злиття), і виграний.
const PLAYS = `SELECT r.user_id, r.game, r.at, CASE WHEN r.real+r.bonus>0 THEN r.real+r.bonus WHEN r.game='up' THEN coalesce(json_extract(r.state,'$.v'),0)
    WHEN r.game='merge' THEN (SELECT coalesce(sum(p.value),0) FROM json_each(r.state,'$.from') f JOIN json_each(?3) p ON p.key=f.value) ELSE 0 END AS bet,
  r.payout+(SELECT coalesce(sum(g.price),0) FROM gifts g WHERE g.src=r.id) AS back
  FROM rounds r WHERE r.status='done' AND r.at>=?1 AND r.user_id NOT IN (SELECT value FROM json_each(?2))`;

export async function stats(env, BALANCE, { days, me }) {
  const t = sec(), d = [1, 7, 30].includes(days) ? days : 0, from = d ? Math.floor((t + SHIFT) / 86400) * 86400 - SHIFT - (d - 1) * 86400 : 0;
  const skip = JSON.stringify(me ? [] : adminIds(env)), P = JSON.stringify(PRICE), NO = 'NOT IN (SELECT value FROM json_each(?2))', PAID = "coalesce(paid_at, CAST(strftime('%s',created_at) AS INTEGER))";
  const q = (s, ...a) => env.DB.prepare(s).bind(...a), TOP = "o.status='paid' AND substr(o.item_id,1,6)='topup_'";
  const r = (await env.DB.batch([
    q(`SELECT game, count(*) AS n, count(DISTINCT user_id) AS users, sum(back>bet) AS wins, sum(bet) AS bet, sum(back) AS back, max(back) AS best FROM (${PLAYS}) WHERE bet>0 GROUP BY game`, from, skip, P),
    q(`SELECT (at+${SHIFT})/86400 AS d, count(*) AS n, count(DISTINCT user_id) AS users FROM (${PLAYS}) WHERE bet>0 AND at>=?4 GROUP BY 1`, from, skip, P, t - 14 * 86400),
    q(`SELECT x.user_id AS id, p.name, count(*) AS n, sum(bet) AS bet, sum(back) AS back FROM (${PLAYS}) x LEFT JOIN players p ON p.tg_id=x.user_id WHERE bet>0 GROUP BY x.user_id ORDER BY sum(bet) DESC LIMIT 5`, from, skip, P),
    q(`SELECT count(*) AS total, sum(created_at>=?1) AS fresh, sum(seen_at>=?1) AS active, sum(seen_at>?3-150) AS online FROM players WHERE tg_id ${NO}`, from, skip, t),
    q(`SELECT o.currency, count(*) AS n, count(DISTINCT o.user_id) AS users, sum(CAST(substr(o.item_id,7) AS INTEGER)) AS stars FROM orders o WHERE ${TOP} AND ${PAID}>=?1 AND o.user_id ${NO} GROUP BY 1`, from, skip),
    q(`SELECT status, count(*) AS n, sum(stars) AS stars FROM withdrawals WHERE CAST(strftime('%s',created_at) AS INTEGER)>=?1 AND user_id ${NO} GROUP BY 1`, from, skip),
    q(`SELECT count(*) AS n FROM pass WHERE vip=1 AND ends>?1 AND user_id ${NO}`, t, skip),
    q(`SELECT coalesce(sum(max(0,b)),0) AS stars, coalesce(sum(g),0) AS gifts FROM (SELECT ${BALANCE.replaceAll('?1', 'p.tg_id')} AS b, (SELECT coalesce(sum(price),0) FROM gifts WHERE user_id=p.tg_id AND bonus=0 AND gone IS NULL) AS g FROM players p WHERE p.tg_id ${NO.replace('?2', '?1')})`, skip),
  ])).map(x => x.results);
  const day = Math.floor((t + SHIFT) / 86400), sum = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0);
  return { days: d, games: r[0], byDay: Array.from({ length: 14 }, (_, i) => { const x = r[1].find(y => y.d === day - 13 + i); return { d: day - 13 + i, n: x?.n || 0, users: x?.users || 0 }; }),
    top: r[2], players: r[3][0], topups: { n: sum(r[4], x => x.n), stars: sum(r[4], x => x.stars), xtr: r[4].find(x => x.currency === 'XTR')?.stars || 0, ton: (r[4].find(x => x.currency === 'TON')?.stars || 0) },
    out: Object.fromEntries(r[5].map(x => [x.status, { n: x.n, stars: x.stars }])), vip: r[6][0].n, owed: r[7][0] };
}
