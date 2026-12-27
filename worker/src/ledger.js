// Баланс, історія, заявки на вивід і дії адміністратора.
// Баланс ніде не зберігається окремо: це оплачені поповнення та 3% від поповнень запрошених,
// мінус невідхилені заявки й покупки з балансу, плюс результат ігор (purse.real). Бонусні зірки сюди не входять: вивести їх не можна. Повернення платежу саме зменшує баланс і бонус.
import { nick, refer, seen } from './social.js';
import { stats } from './stats.js';
import { passBuy } from './pass.js';
import { rawAddress, walletAddress, commentBoc, findPayment } from './ton.js';

const NANO_PER_STAR = 1e7, MAX_OPEN = 3, MIN_WITHDRAW = 1000, SIGN_TIME = 600;
const REF_PERCENT = 3;
const fail = (error, status) => Object.assign(Error(error), { status });
export const BALANCE = `((SELECT coalesce(sum(CAST(substr(item_id,7) AS INTEGER)),0) FROM orders WHERE user_id=?1 AND status='paid' AND substr(item_id,1,6)='topup_')
  + (SELECT coalesce(sum(CAST(substr(o.item_id,7) AS INTEGER)),0)*${REF_PERCENT}/100 FROM referrals r JOIN orders o ON o.user_id=r.user_id WHERE r.referrer_id=?1 AND o.status='paid' AND substr(o.item_id,1,6)='topup_')
  - (SELECT coalesce(sum(stars),0) FROM spends WHERE user_id=?1)
  - (SELECT coalesce(sum(stars),0) FROM withdrawals WHERE user_id=?1 AND status<>'rejected')
  + coalesce((SELECT real FROM purse WHERE user_id=?1),0))`;
// Перемикач адміністратора. Доки поповнення закриті, у ставках беруть участь лише безкоштовні зірки.
export const TOPUP_ON = "EXISTS(SELECT 1 FROM settings WHERE k='topup' AND v='on')";
export const topupOpen = async env => !!(await env.DB.prepare(`SELECT ${TOPUP_ON} AS n`).first()).n;
export const FREE_STARS = 1000;
// Раз на добу доводимо запас безкоштовних зірок до FREE_STARS. Вивести їх не можна.
async function freeStars(env, user) {
  const t = now(), r = await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO purse(user_id) VALUES(?)').bind(user.id),
    env.DB.prepare('SELECT bonus FROM purse WHERE user_id=?').bind(user.id),
    env.DB.prepare(`UPDATE purse SET bonus=?2, free_at=?3 WHERE user_id=?1 AND bonus<?2 AND free_at<=?3-86400 AND NOT ${TOPUP_ON}`).bind(user.id, FREE_STARS, t)]);
  return r[2].meta.changes ? FREE_STARS - r[1].results[0].bonus : 0;
}
export const balanceOf = async (db, user) => (await db.prepare(`SELECT ${BALANCE} AS n`).bind(user).first()).n;

// Вивід навмисно працює лише в тестовій мережі. Для справжніх грошей потрібні ліцензія та окрема перевірка.
const testOnly = env => {};
export const isAdmin = (env, user) => String(env.ADMIN_TG_IDS || '').split(',').map(s => s.trim()).includes(String(user.id));

const history = async (db, user, all) => (await db.prepare(`SELECT * FROM (
  SELECT id, CASE WHEN substr(item_id,1,6)='topup_' THEN 'topup' ELSE 'purchase' END AS kind, item_id AS item,
    CASE WHEN substr(item_id,1,6)='topup_' THEN CAST(substr(item_id,7) AS INTEGER) ELSE 0 END AS stars, currency, amount, status, tx_hash, NULL AS address, created_at
    FROM orders WHERE user_id=?1 AND (?2 OR status='paid' OR tx_hash IS NOT NULL)
  UNION ALL SELECT id, 'withdrawal', NULL, -stars, 'TON', nano, status, tx_hash, address, created_at FROM withdrawals WHERE user_id=?1
  UNION ALL SELECT 's'||id, 'pass', item, -stars, 'BAL', stars, 'paid', NULL, NULL, created_at FROM spends WHERE user_id=?1
  UNION ALL SELECT 'r'||o.id, 'referral', NULL, CAST(substr(o.item_id,7) AS INTEGER)*${REF_PERCENT}/100.0, 'BAL', '', 'paid', NULL, NULL, o.created_at
    FROM referrals r JOIN orders o ON o.user_id=r.user_id WHERE r.referrer_id=?1 AND o.status='paid' AND substr(o.item_id,1,6)='topup_'
) ORDER BY created_at DESC, id LIMIT 200`).bind(user, all ? 1 : 0).all()).results;

// Справжні платежі, покупки й вивід відкриті лише тестерам, доки немає ліцензії.
export const testerOnly = user => {};

export const wallet = async (env, user) => {
  await refer(env.DB, user.id, user.start);
  await seen(env.DB, user);
  const free = await freeStars(env, user), topup = await topupOpen(env);
  const [ref, pass, top, fun, bon] = await env.DB.batch([
    env.DB.prepare(`SELECT count(DISTINCT r.user_id) AS friends, coalesce(sum(CAST(substr(o.item_id,7) AS INTEGER)),0) AS stars
      FROM referrals r LEFT JOIN orders o ON o.user_id=r.user_id AND o.status='paid' AND substr(o.item_id,1,6)='topup_' WHERE r.referrer_id=?`).bind(user.id),
    env.DB.prepare('SELECT 1 FROM pass WHERE user_id=? AND vip=1 AND ends>?').bind(user.id, now()),
    env.DB.prepare("SELECT coalesce(sum(CAST(substr(item_id,7) AS INTEGER)),0) AS n FROM orders WHERE user_id=? AND status='paid' AND substr(item_id,1,6)='topup_'").bind(user.id),
    env.DB.prepare("SELECT id, game, real+bonus AS bet, payout, at, CASE WHEN game IN ('case','up','merge') THEN state END AS state FROM rounds WHERE user_id=? AND status='done' ORDER BY at DESC, rowid DESC LIMIT 50").bind(user.id),
    env.DB.prepare('SELECT bonus, free_at FROM purse WHERE user_id=?').bind(user.id),
  ]);
  const balance = await balanceOf(env.DB, user.id), bonus = bon.results[0].bonus;
  return {
    topup, free, freeStars: FREE_STARS, freeIn: Math.max(0, bon.results[0].free_at + 86400 - now()), play: topup ? balance + bonus : bonus,
    id: user.id, nick: nick(user.id), pay: true, pass: pass.results.length > 0, topped: top.results[0].n,
    ref: { friends: ref.results[0].friends, stars: ref.results[0].stars, income: ref.results[0].stars * REF_PERCENT / 100 },
    balance, bonus, history: await history(env.DB, user.id, false),
    rounds: fun.results.map(({ state, ...g }) => { const s = JSON.parse(state || '{}'); return { ...g, items: s.items || (s.item ? [s.item] : s.ok ? [s.to] : []) }; }),
    admin: isAdmin(env, user), withdraw: true, minWithdraw: MIN_WITHDRAW, tonPerStar: NANO_PER_STAR / 1e9,
  };
};

export async function buyPass(env, user) {
  testerOnly(user);
  const ok = await passBuy(env, user, BALANCE);
  const w = await wallet(env, user);
  if (!ok && !w.pass) throw fail('low_balance', 409);
  return w;
}

export async function withdraw(env, user, b) {
  testerOnly(user);
  testOnly(env);
  const address = rawAddress(b.address), { stars } = b;
  if (!Number.isSafeInteger(stars) || stars < 1 || stars > 1e6) throw fail('bad_amount', 400);
  if (!address?.startsWith('0:')) throw fail('bad_address', 400);
  if (stars < MIN_WITHDRAW) throw fail('min_withdraw', 400);
  const id = 'w1x' + [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join('');
  // Перевірка балансу й списання в одному запиті: дві заявки одночасно не витратять ті самі зірки.
  const r = await env.DB.prepare(`INSERT INTO withdrawals(id,user_id,stars,nano,address) SELECT ?2,?1,?3,?4,?5
    WHERE ${BALANCE}>=?3 AND (SELECT count(*) FROM withdrawals WHERE user_id=?1 AND status IN ('pending','approved'))<${MAX_OPEN}`)
    .bind(user.id, id, stars, String(stars * NANO_PER_STAR), address).run();
  if (!r.meta.changes) throw (await balanceOf(env.DB, user.id)) < stars ? fail('low_balance', 409) : fail('too_many_withdrawals', 429);
  return wallet(env, user);
}

/* ---------- адміністратор ---------- */
const one = async (db, id) => {
  const w = await db.prepare("SELECT *, CAST(strftime('%s',created_at) AS INTEGER) AS created FROM withdrawals WHERE id=?").bind(String(id || '')).first();
  if (!w) throw fail('not_found', 404);
  return w;
};
const now = () => Math.floor(Date.now() / 1000);
const log = (event, admin, id) => console.log(JSON.stringify({ event, admin: admin.id, id }));

// Чи є вже переказ із кодом заявки на адресу гравця. Знайдено: заявка стає paid.
async function settle(env, w) {
  let tx;
  try { tx = await findPayment(env, { id: w.id, amount: w.nano, created: w.created }, w.address); }
  catch (e) { console.error(JSON.stringify({ event: 'payout_check', error: e.message })); throw fail('ton_unavailable', 502); }
  if (!tx) return false;
  await env.DB.prepare("UPDATE withdrawals SET status='paid', tx_hash=?2 WHERE id=?1 AND status='approved'").bind(w.id, tx).run();
  return true;
}
const status = async (env, id) => ({ id, status: (await one(env.DB, id)).status });

export const admin = {
  stats: (env, user, b) => stats(env, BALANCE, b),
  // Тестові зірки адміністратору, лише собі. Вони бонусні: грати можна, вивести ні, тому облік справжніх грошей не змінюється.
  async gift(env, user, b) {
    if (!Number.isInteger(b.n) || b.n < 1 || b.n > 1e6) throw fail('bad_amount', 400);
    const r = await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO purse(user_id) VALUES(?)').bind(user.id), env.DB.prepare('UPDATE purse SET bonus=bonus+?2 WHERE user_id=?1 AND bonus+?2<=1000000000').bind(user.id, b.n), env.DB.prepare('SELECT bonus FROM purse WHERE user_id=?').bind(user.id)]);
    if (!r[1].meta.changes) throw fail('bad_amount', 400);
    log('admin_test_stars', user, b.n);
    return { added: b.n, bonus: r[2].results[0].bonus };
  },
  async topup(env, user, b) {
    if (typeof b.on !== 'boolean') throw fail('json', 400);
    await env.DB.prepare("INSERT INTO settings(k,v) VALUES('topup',?1) ON CONFLICT(k) DO UPDATE SET v=?1").bind(b.on ? 'on' : 'off').run();
    log(b.on ? 'topup_opened' : 'topup_closed', user);
    return { topup: await topupOpen(env) };
  },
  async list(env, user, b) {
    const { results } = await env.DB.prepare(`SELECT w.*, p.name FROM withdrawals w LEFT JOIN players p ON p.tg_id=w.user_id
      WHERE ?1='' OR w.status=?1 ORDER BY w.created_at DESC, w.id LIMIT 200`).bind(String(b.status || '')).all();
    return { withdrawals: results.map(w => ({ ...w, address: walletAddress(w.address, true) })) };
  },
  async user(env, user, b) {
    const id = Number(b.user_id);
    if (!Number.isSafeInteger(id)) throw fail('bad_user', 400);
    const p = await env.DB.prepare('SELECT tg_id AS id, name, created_at, seen_at FROM players WHERE tg_id=?').bind(id).first();
    if (!p) throw fail('not_found', 404);
    return { player: p, balance: await balanceOf(env.DB, id), history: await history(env.DB, id, true) };
  },
  // pending → approved. Лише один запит проходить, тому двічі отримати дані на підпис не можна.
  async approve(env, user, b) {
    testOnly(env);
    const w = await one(env.DB, b.id);
    if (await balanceOf(env.DB, w.user_id) < 0) throw fail('negative_balance', 409);
    const r = await env.DB.prepare("UPDATE withdrawals SET status='approved', admin_id=?2, decided_at=?3 WHERE id=?1 AND status='pending'").bind(w.id, user.id, now()).run();
    if (!r.meta.changes) throw fail('wrong_status', 409);
    return { id: w.id, address: walletAddress(w.address, true), amount: w.nano, payload: commentBoc(w.id), network: '-239' };
    return { id: w.id, address: walletAddress(w.address, true), amount: w.nano, payload: commentBoc(w.id), network: '-3' };
  },
  async confirm(env, user, b) {
    const w = await one(env.DB, b.id);
    if (w.status === 'approved' && await settle(env, w)) log('withdrawal_paid', user, w.id);
    return status(env, w.id);
  },
  // Повернути в очікування: підпис скасовано або минув строк дії переказу. Спершу перевіряємо мережу.
  async release(env, user, b) {
    const w = await one(env.DB, b.id);
    if (w.status !== 'approved') throw fail('wrong_status', 409);
    if (await settle(env, w)) return status(env, w.id);
    if (b.cancelled !== true && w.decided_at > now() - SIGN_TIME) throw fail('wait_signing', 409);
    await env.DB.prepare("UPDATE withdrawals SET status='pending', admin_id=NULL, decided_at=NULL WHERE id=? AND status='approved'").bind(w.id).run();
    log('withdrawal_released', user, w.id);
    return status(env, w.id);
  },
  async reject(env, user, b) {
    const r = await env.DB.prepare("UPDATE withdrawals SET status='rejected', admin_id=?2, decided_at=?3 WHERE id=?1 AND status='pending'").bind(String(b.id || ''), user.id, now()).run();
    if (!r.meta.changes) throw fail('wrong_status', 409);
    log('withdrawal_rejected', user, b.id);
    return status(env, b.id);
  },
};
