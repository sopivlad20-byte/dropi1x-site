import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sign, make, TOKEN } from './helpers.mjs';
import { text } from '../catalog.mjs';
import * as G from '../src/games.js';
import { PRICE, CASES } from '../src/catalog.js';

const env = { BOT_TOKEN: TOKEN, ADMIN_TG_IDS: '9', PAYMENTS: 'live', TON_NETWORK: 'testnet', GAMES: 'live' };
const setup = async (t, extra = {}) => {
  const x = await make({ ...env, ...extra }); t.after(() => x.mf.dispose());
  const post = async (op, id = 1, b = {}) => { const r = await x.call('/api/' + (/^(wallet|withdraw|payments|admin|live)\b/.test(op) ? op : 'play/' + op), sign({ id, first_name: 'П' + id }), b); return [r.status, await r.json()]; };
  let n = 0; const fund = (u, stars) => x.db.prepare("INSERT INTO orders(id,user_id,item_id,amount,currency,status,tx_hash) VALUES(?1,?2,?3,'1','XTR','paid',?1)").bind('t' + ++n, u, 'topup_' + stars).run();
  // Незалежна перевірка: каса мусить дорівнювати сумі всіх раундів і продажів.
  const audit = async u => {
    const p = await x.db.prepare('SELECT real+bonus AS n FROM purse WHERE user_id=?').bind(u).first();
    const r = await x.db.prepare('SELECT coalesce(sum(payout-real-bonus),0) AS n FROM rounds WHERE user_id=?').bind(u).first();
    const s = await x.db.prepare("SELECT coalesce(sum(price),0) AS n FROM gifts WHERE user_id=? AND gone LIKE 's%' AND length(gone)=25").bind(u).first();
    assert.equal(p.n, r.n + s.n, 'каса розійшлася з історією');
  };
  return { ...x, post, fund, audit };
};

test('каталог сервера збігається з index.html', () => assert.equal(fs.readFileSync(new URL('../src/catalog.js', import.meta.url), 'utf8'), text));

test('ігри закриті без GAMES=live, адміністратор грає', async t => {
  const { post, fund } = await setup(t, { GAMES: '' }); await fund(1, 100); await fund(9, 100);
  for (const op of ['state', 'plinko', 'sell', 'rocket_bet']) assert.deepEqual(await post(op, 1, { bet: 10, mode: 0 }), [403, { ok: false, error: 'games_closed' }]);
  assert.equal((await post('plinko', 9, { bet: 10, mode: 0 }))[0], 200);
  assert.equal((await post('toString', 9))[0], 404);
});

test('ставка списується з головного балансу; погані ставки не проходять', async t => {
  const { post, fund, audit, db } = await setup(t); await fund(1, 100);
  for (const bet of [0, -10, 9, 10.5, '10', null, NaN, 1e9]) assert.equal((await post('plinko', 1, { bet, mode: 0 }))[1].error, 'bad_bet');
  assert.equal((await post('plinko', 1, { bet: 101, mode: 0 }))[1].error, 'low_balance');
  assert.equal((await post('plinko', 2, { bet: 10, mode: 0 }))[1].error, 'low_balance');
  assert.equal((await post('plinko', 1, { bet: 10, mode: 7 }))[0], 400);
  const [, r] = await post('plinko', 1, { bet: 40, mode: 1 });
  assert.equal(r.total, 100 - 40 + r.payout); assert.equal(r.path.reduce((a, b) => a + b), r.k);
  assert.equal((await post('wallet'))[1].balance, r.total);
  await audit(1);
  assert.equal((await db.prepare('SELECT count(*) n FROM rounds').first()).n, 1);
});

test('сто одночасних ставок не витрачають більше, ніж є', async t => {
  const { post, fund, audit, db } = await setup(t); await fund(1, 100);
  const rs = await Promise.all(Array.from({ length: 40 }, () => post('mines_start', 1, { bet: 10, n: 3 })));
  assert.equal(rs.filter(r => r[0] === 200).length, 1); assert.ok(rs.every(r => r[0] === 200 || r[1].error === 'round_open'));
  await Promise.all(Array.from({ length: 60 }, () => post('storm', 1, { bet: 30 })));
  const p = await db.prepare('SELECT real,bonus FROM purse').first(); assert.ok(p.real >= -100 && p.bonus >= 0);
  assert.ok((await post('state'))[1].total >= 0); await audit(1);
});

test('міни: бомби не видно до кінця, клітинку не відкрити двічі, виграш один раз', async t => {
  const { post, fund, db, audit } = await setup(t); await fund(1, 100);
  const [, s] = await post('mines_start', 1, { bet: 50, n: 3 }); assert.equal(s.total, 50); assert.ok(!JSON.stringify(s).includes('"m"'));
  assert.equal((await post('mines_out'))[1].error, 'no_move');
  const st = JSON.parse((await db.prepare('SELECT state FROM rounds').first()).state), good = [...Array(25).keys()].filter(i => !st.m.includes(i));
  const two = await Promise.all([1, 2, 3].map(() => post('mines_open', 1, { i: good[0] }))); assert.equal(two.filter(r => r[0] === 200).length, 1);
  const o = two.find(r => r[0] === 200)[1]; assert.deepEqual([o.dead, o.m], [false, undefined]);
  assert.deepEqual((await post('state'))[1].rounds.mines, { bet: 50, n: 3, o: [good[0]] });
  for (const i of [good[0], 25, -1, 1.5, '3']) assert.equal((await post('mines_open', 1, { i }))[1].error, 'bad_cell');
  await post('mines_open', 1, { i: good[1] });
  const out = await Promise.all([1, 2, 3, 4].map(() => post('mines_out'))), win = Math.floor(50 * G.minesX(2, 3));
  assert.equal(out.filter(r => r[0] === 200).length, 1); assert.equal((await post('state'))[1].total, 50 + win); await audit(1);
  await post('mines_start', 1, { bet: 50, n: 3 }); const b = JSON.parse((await db.prepare("SELECT state FROM rounds WHERE status='open'").first()).state);
  const dead = (await post('mines_open', 1, { i: b.m[0] }))[1]; assert.deepEqual([dead.dead, dead.done, dead.payout, dead.m], [true, true, 0, b.m]);
  assert.equal((await post('mines_out'))[1].error, 'no_round'); await audit(1);
});

test('особняк і бегемот', async t => {
  const { post, fund, db, audit } = await setup(t); await fund(1, 1000);
  const st = async () => JSON.parse((await db.prepare("SELECT state FROM rounds WHERE status='open'").first()).state);
  await post('house_start', 1, { bet: 100 }); let g = (await st()).g; assert.deepEqual((await post('state'))[1].rounds.house, { bet: 100, r: [] });
  for (let i = 0; i < 6; i++) { const [, r] = await post('house_open', 1, { d: (g[i] + 1) % 3 }); assert.deepEqual([r.dead, r.done], [false, i === 5]); if (i === 5) assert.equal(r.payout, Math.floor(100 * G.houseX(6))); }
  await post('house_start', 1, { bet: 100 }); g = (await st()).g; assert.equal((await post('house_open', 1, { d: g[0] }))[1].dead, true); await audit(1);
  let wins = 0;
  for (let i = 0; i < 25; i++) { assert.equal((await post('road_start', 1, { bet: 10, d: 0 }))[0], 200); const r = (await post('road_go'))[1]; if (r.ok) { wins++; assert.equal((await post('road_out'))[1].payout, Math.floor(10 * G.roadX(1, 0))); } else assert.equal((await post('road_out'))[0], 409); }
  assert.ok(wins > 10); await audit(1);
});

test('блекджек: карту дилера сховано, подвоєння списує рівно ставку', async t => {
  const { post, fund, db, audit } = await setup(t); await fund(1, 5000);
  let dbl = 0;
  for (let i = 0; i < 60; i++) {
    const before = (await post('state'))[1].total, [, a] = await post('bj_start', 1, { bet: 20 });
    if (a.done) { assert.equal(a.total, before - 20 + a.payout); continue; }
    assert.equal(a.d.length, 1); assert.ok(!('k' in a));
    if (i % 3 === 0) { const rs = await Promise.all([1, 2].map(() => post('bj_move', 1, { a: 'double' }))), r = rs.find(x => x[0] === 200)[1]; assert.equal(rs.filter(x => x[0] === 200).length, 1); assert.equal(r.total, before - 40 + r.payout); assert.equal(r.p.length, 3); dbl++; }
    else { let r = a; while (!r.done) r = (await post('bj_move', 1, { a: G.bjTest.pts(r.p) < 15 ? 'hit' : 'stand' }))[1]; assert.equal(r.total, before - 20 + r.payout); assert.ok(G.bjTest.pts(r.p) > 21 || G.bjTest.pts(r.d) >= 17 || r.p.length === 2); }
  }
  assert.ok(dbl > 5); await audit(1);
  await fund(2, 20); let r; do { await db.prepare("DELETE FROM rounds WHERE user_id=2").run(); await db.prepare('UPDATE purse SET real=0 WHERE user_id=2').run(); r = (await post('bj_start', 2, { bet: 20 }))[1]; } while (r.done);
  assert.equal((await post('bj_move', 2, { a: 'double' }))[1].error, 'low_balance'); assert.equal((await post('bj_move', 2, { a: 'stand' }))[0], 200);
});

test('спільна ракета: 0 гравців, лише справжні ставки, точка вибуху секретна для всіх', async t => {
  const { post, fund, db, audit } = await setup(t); await fund(1, 5000); await fund(2, 5000); await fund(3, 5000);
  const live = async (id, b = {}) => (await post('rocket_live', id, b))[1], bet = (id, b) => post('rocket_bet', id, { bet: 100, ...b });
  // set: раунд з відомим вибухом, що стартував ago мс тому
  const set = async (cr, ago) => { const st = Date.now() - ago; await db.prepare('UPDATE flights SET cr=?1, starts=?2, ends=?3 WHERE id=(SELECT max(id) FROM flights)').bind(cr, st, st + Math.ceil(Math.log(cr) / .13 * 1000) + 5).run(); };
  const next = async () => { await db.prepare('UPDATE flights SET ends=1, starts=1').run(); return live(3); };
  let v = await live(1); assert.deepEqual([v.id, v.n, v.bank, v.list, v.last], [1, 0, 0, [], []]); assert.ok(v.starts > v.now && !('cr' in v) && !JSON.stringify(v).includes('ends'));
  const made = await Promise.all([1, 2, 3].map(i => live(i))); assert.ok(made.every(x => x.id === 1 && x.hash === v.hash));
  assert.equal((await bet(1, { bet: 5 }))[1].error, 'bad_bet');
  await set(50, -60000); assert.equal((await bet(1))[0], 200); assert.equal((await bet(1))[1].error, 'round_open'); await bet(2, { bet: 300, auto: 2 });
  v = await live(1); assert.deepEqual([v.n, v.bank, v.list.map(x => x.b), v.list.map(x => !!x.me), v.my], [2, 400, [300, 100], [false, true], { bet: 100, auto: 0 }]); assert.ok(v.list.every(x => /^[A-Za-z]+\d+$/.test(x.n) && !('id' in x)));
  assert.equal((await post('rocket_out', 1, { m: 1 }))[1].error, 'too_early');
  // політ: пізня ставка не проходить, завищений ікс не працює, забрати можна раз
  await set(50, 6200); const had = (await post('wallet', 3))[1].balance; assert.deepEqual((await bet(3))[1], { late: 1 }); assert.equal((await post('wallet', 3))[1].balance, had);
  const out = await Promise.all([1, 2, 3].map(() => post('rocket_out', 1, { m: 400 }))), ok = out.filter(r => r[0] === 200); assert.equal(ok.length, 1);
  assert.ok(ok[0][1].m >= 2.2 && ok[0][1].m < 2.7, String(ok[0][1].m));
  // хто забрав, не дізнається точку вибуху: інакше підказав би другому акаунту
  const secret = (await db.prepare('SELECT server FROM flights').first()).server, seen = JSON.stringify([ok[0][1], await live(1), (await post('fair', 1))[1], (await post('state', 1))[1], (await post('wallet', 1))[1]]);
  assert.ok(!seen.includes(secret) && !/"cr":/.test(seen));
  // автовивід чужого гравця видно одразу, гроші він отримає, коли повернеться
  v = await live(1); assert.equal(v.list.find(x => x.b === 300).o, 2);
  const w = await live(2); assert.deepEqual([w.mine.m, w.mine.payout, w.mine.total], [2, 600, 5300]);
  await set(1.5, 9000 - 3000); v = await live(1); assert.equal(v.cr, 1.5);
  // новий раунд порожній; програш і старий незакритий раунд
  v = await next(); assert.deepEqual([v.id, v.n, v.last], [2, 0, [1.5]]);
  await set(3, -60000); await bet(1); await bet(2, { auto: 5 }); await set(3, 8800); assert.deepEqual((r => [r.m, r.payout])((await post('rocket_out', 1, { m: 1.2 }))[1]), [0, 0]);
  await next(); await set(3, -60000); assert.equal((await bet(2))[0], 200); assert.equal((await db.prepare("SELECT count(*) AS n FROM rounds WHERE user_id=2 AND status='open'").first()).n, 1);
  // очікування: відповідь приходить, щойно хтось поставив, і в момент вибуху
  v = await live(3); const t0 = Date.now(), p = live(3, { sig: v.sig }); await new Promise(k => setTimeout(k, 300)); await bet(1); assert.equal((await p).n, 2); assert.ok(Date.now() - t0 < 4000);
  await set(1.2, 900); v = await live(3); const z = await live(3, { sig: v.sig }); assert.equal(z.cr, 1.2);
  for (const i of [1, 2]) { await live(i); await audit(i); }
});

test('кейси, продаж, апгрейд, злиття', async t => {
  const { post, fund, db, audit } = await setup(t); await fund(1, 1000);
  assert.equal((await post('case', 1, { c: 'toString', n: 1 }))[0], 400); assert.equal((await post('case', 1, { c: 'sol', n: 6 }))[0], 400);
  const [, a] = await post('case', 1, { c: 'sol', n: 5 }); assert.deepEqual([a.total, a.gifts.length, a.items.length], [700, 5, 5]); assert.ok(a.gifts.every(g => g[2] === 0 && CASES.sol.it.includes(g[1])));
  const all = a.gifts.map(g => g[0]), worth = a.items.reduce((x, i) => x + PRICE[i], 0);
  assert.equal((await post('sell', 2, { ids: all }))[1].error, 'no_gift'); assert.equal((await post('sell', 1, { ids: [all[0], all[0]] }))[1].error, 'bad_gifts');
  const sold = await Promise.all([1, 2, 3].map(() => post('sell', 1, { ids: all }))); assert.equal(sold.filter(r => r[0] === 200).length, 1); assert.equal((await post('state'))[1].total, 700 + worth); await audit(1);
  const add = async (item, u = 1, bonus = 0) => (await db.prepare("INSERT INTO gifts(user_id,item,price,bonus,src,at) VALUES(?,?,?,?,'t',0) RETURNING id").bind(u, item, PRICE[item], bonus).first()).id;
  let g = await add('kub'); assert.equal((await post('upgrade', 1, { gift: g, to: 'clv' }))[0], 400); assert.equal((await post('upgrade', 1, { gift: g, to: 'x1' }))[0], 400);
  const up = await Promise.all([1, 2].map(() => post('upgrade', 1, { gift: g, to: 'mdl' }))); assert.equal(up.filter(r => r[0] === 200).length, 1);
  const u = up.find(r => r[0] === 200)[1]; assert.equal(u.ok, u.roll < u.p); assert.equal(u.gifts.length, u.ok ? 1 : 0);
  const bet = (await post('upgrade', 1, { bet: 100, to: 'mdl' }))[1]; assert.ok(Math.abs(bet.p - 100 / 390 * .84) < 1e-9); await audit(1);
  const m = [await add('kub'), await add('mdl', 1, 1)]; assert.equal((await post('merge', 1, { gifts: [m[0]] }))[0], 400);
  const mg = (await post('merge', 1, { gifts: m }))[1], fresh = mg.gifts.at(-1); assert.deepEqual([fresh[1], fresh[2]], [mg.item, 1]);
});

test('безкоштовне: раз на добу, грати можна, вивести не можна', async t => {
  const { post, db, audit, fund } = await setup(t);
  const d = await Promise.all([1, 2, 3, 4].map(() => post('case', 1, { c: 'day' }))); assert.equal(d.filter(r => r[0] === 200).length, 1); assert.equal((await post('case', 1, { c: 'nft' }))[1].error, 'too_early');
  await db.prepare("INSERT INTO gifts(user_id,item,price,bonus,src,at) VALUES(1,'kub',120,1,'t',0)").run();
  const ids = (await post('state'))[1].gifts.map(g => g[0]), s = (await post('sell', 1, { ids }))[1]; assert.ok(s.bonus >= 121); assert.equal(s.real, 0);
  const address = '0:' + 'a'.repeat(64); assert.equal((await post('withdraw', 1, { stars: 1000, address }))[1].error, 'low_balance'); // справжнього балансу немає
  for (let i = 0; i < 6; i++) await post('plinko', 1, { bet: 10, mode: 0 }); assert.equal((await post('state'))[1].real, 0); await audit(1);
  await fund(1, 50); const b = (await post('state'))[1]; assert.equal(b.real, 50); const r = (await post('plinko', 1, { bet: 20, mode: 0 }))[1]; assert.deepEqual([r.real, r.bonus], [30 + r.payout, b.bonus]); // спершу справжні
  await db.prepare("INSERT INTO referrals(user_id,referrer_id) VALUES(77,1)").run(); const f = await Promise.all([1, 2].map(() => post('case', 1, { c: 'nft' }))); assert.equal(f.filter(x => x[0] === 200).length, 1);
});

test('арена, рейс, шторм, історія у гаманці', async t => {
  const { post, fund, audit } = await setup(t); await fund(1, 5000);
  assert.equal((await post('arena', 1, { bet: 50 }))[1].error, 'no_lobby'); let { lobby } = (await post('arena_lobby'))[1];
  for (let i = 0; i < 15; i++) { const [, r] = await post('arena', 1, { bet: 100 }), bank = lobby.reduce((a, x) => a + x.b, 100); assert.equal(r.bank, bank); assert.equal(r.payout, r.win === lobby.length ? Math.floor(bank * .9) : 0); lobby = r.next; await post('flight', 1, { bet: 10 }); await post('storm', 1, { bet: 5 }); }
  await audit(1); const w = (await post('wallet'))[1]; assert.equal(w.rounds.length, 45); assert.deepEqual(Object.keys(w.rounds[0]).sort(), ['at', 'bet', 'game', 'id', 'items', 'payout']);
});

test('поповнення закрито: грають усі, лише на безкоштовні зірки; адміністратор відкриває однією дією', async t => {
  const { post, fund, db } = await setup(t, { WEBHOOK_SECRET: 'h', RECEIVER_WALLET: '0:' + 'a'.repeat(64) });
  await db.prepare('DELETE FROM settings').run(); await fund(1, 5000);
  const w = (await post('wallet', 1))[1];
  assert.deepEqual([w.topup, w.free, w.balance, w.bonus, w.play], [false, 1000, 5000, 1000, 1000]);
  assert.equal((await post('wallet', 1))[1].free, 0);
  for (const p of ['stars/create-invoice', 'ton/create-order']) assert.deepEqual((await post('payments/' + p, 1, { item_id: 'topup_10' })), [403, { error: 'payments_closed', ok: false }]);
  assert.equal((await post('plinko', 1, { bet: 1001, mode: 0 }))[1].error, 'low_balance');
  const r = (await post('plinko', 1, { bet: 1000, mode: 0 }))[1];
  assert.deepEqual([r.real, r.total], [0, r.payout]);
  assert.equal((await post('wallet', 1))[1].balance, 5000); // справжні зірки не зачеплено
  await db.prepare('UPDATE purse SET bonus=10, free_at=free_at-86400').run();
  assert.equal((await post('wallet', 1))[1].bonus, 1000);
  assert.equal((await post('admin/topup', 1, { on: true }))[0], 403);
  assert.deepEqual((await post('admin/topup', 9, { on: true }))[1], { topup: true });
  const o = (await post('wallet', 1))[1]; assert.deepEqual([o.topup, o.play], [true, 6000]);
  assert.equal((await post('payments/ton/create-order', 1, { item_id: 'topup_100' }))[0], 200);
  await post('admin/topup', 9, { on: false });
  assert.equal((await post('payments/ton/create-order', 1, { item_id: 'topup_100' }))[1].error, 'payments_closed');
});

test('поповнення: будь-яка ціла сума від 10 до 1 000 000, Stars і TON', async t => {
  let asked; const { mf, db, call } = await make({ ...env, WEBHOOK_SECRET: 'h', RECEIVER_WALLET: '0:' + 'a'.repeat(64) }, async r => { const b = await r.json(); asked = b.prices?.[0].amount; return Response.json(asked > 20000 ? { ok: false, description: 'Bad Request: CURRENCY_TOTAL_AMOUNT_INVALID' } : { ok: true, result: 'https://t.me/$x' }); });
  t.after(() => mf.dispose());
  const pay = async (p, id) => { const r = await call('/api/payments/' + p, sign({ id: 1, first_name: 'A' }), { item_id: id }); return [r.status, await r.json()]; };
  for (const p of ['stars/create-invoice', 'ton/create-order']) for (const n of [0, 1, 9, -11, '011', '10.5', '1e3', 1000001, 9999999, '11 ', ''])
    assert.equal((await pay(p, 'topup_' + n))[1].error, 'bad_topup', p + n);
  for (const n of [10, 50, 99]) assert.equal((await pay('ton/create-order', 'topup_' + n))[1].error, 'ton_min');
  for (const n of [10, 11, 100, 11000]) { assert.equal((await pay('stars/create-invoice', 'topup_' + n))[0], 200); assert.equal(asked, n); if (n >= 100) assert.equal((await pay('ton/create-order', 'topup_' + n))[1].amount, String(n * 1e7)); }
  assert.equal((await pay('stars/create-invoice', 'topup_50000'))[1].error, 'amount_refused');
  await db.prepare("UPDATE orders SET status='paid', tx_hash=id WHERE item_id='topup_11000' AND currency='TON'").run();
  assert.equal((await (await call('/api/wallet', sign({ id: 1, first_name: 'A' }), {})).json()).balance, 11000);
});

test('пас на сервері: рівні лише за виконані завдання, нагороди один раз, 30 днів, VIP можна вивести', async t => {
  const { post, fund, db, call } = await setup(t); await fund(1, 1000);
  const { PASS, PRICE, CASES } = await import('../src/catalog.js'), { tasksOf } = await import('../src/pass.js');
  assert.equal(PASS.v.reduce((a, x) => a + (x[0] === 'c' ? CASES[x.slice(2)].p : PRICE[x.slice(2)]), 0), 2000);
  for (let d = 20000; d < 20800; d++) for (const x of tasksOf(d)) assert.ok(x.b > 0 && PASS.tasks[x.n]);
  let p = (await post('pass'))[1]; assert.deepEqual([p.xp, p.vip, p.tasks.length], [0, 0, 4]);
  assert.equal((await post('pass_task', 1, { i: 0 }))[1].error, 'task_open');
  assert.equal((await post('pass_claim', 1, { r: 'f1' }))[1].error, 'no_reward');
  await post('case', 1, { c: 'day' });
  const q = await Promise.all([1, 2, 3].map(() => post('pass_task', 1, { i: 0 }))); assert.equal(q.filter(x => x[0] === 200).length, 1);
  assert.equal((await post('pass'))[1].xp, 5);
  // покупка: одне списання, 30 днів
  const real = (await post('wallet'))[1].balance; await db.prepare('UPDATE pass SET ends=ends-2000000').run();
  const buy = async () => (await (await call('/api/pass', sign({ id: 1, first_name: 'П1' }), {})).json()).pass; assert.deepEqual(await Promise.all([buy(), buy(), buy()]), [true, true, true]);
  p = (await post('pass'))[1]; assert.equal(real - (await post('wallet'))[1].balance, 500); assert.ok(Math.abs(p.endsIn - 30 * 86400) < 5); assert.equal(p.xp, 5);
  // 50 рівнів: усе забирається рівно один раз
  await db.prepare('UPDATE pass SET xp=95').run(); assert.equal((await post('pass_claim', 1, { r: 'v10' }))[1].error, 'no_reward');
  await db.prepare('UPDATE pass SET xp=500').run();
  assert.equal((await post('pass_claim', 1, { r: 'v50' }))[1].gifts.at(-1).slice(1).join(), 'x5,0');
  const c = (await Promise.all([1, 2, 3].map(() => post('pass_claim', 1, { r: 'all' })))).filter(x => x[0] === 200); assert.deepEqual([c.length, c[0][1].n], [1, 99]);
  assert.equal((await db.prepare("SELECT sum(price) AS n FROM gifts WHERE bonus=0").first()).n, 1380);
  assert.deepEqual((await db.prepare('SELECT bonus, count(*) AS n FROM tickets GROUP BY 1').all()).results, [{ bonus: 0, n: 8 }, { bonus: 1, n: 10 }]);
  // безкоштовний кейс: гроші не списуються, вдруге не відкривається, спершу VIP
  const had = (await post('wallet'))[1].balance, o = await Promise.all([1, 2, 3, 4].map(() => post('case', 1, { c: 'ily', n: 1, t: 1 }))), won = o.filter(x => x[0] === 200);
  assert.equal(won.length, 2); assert.deepEqual(won.map(x => x[1].gifts.at(-1)[2]).sort(), [0, 1]); assert.equal((await post('wallet'))[1].balance, had);
  // продані VIP-подарунки йдуть у суму для виводу
  const g = (await post('pass_claim', 1, { r: 'v1' })); assert.equal(g[1].error, 'no_reward');
  const x5 = (await post('state'))[1].gifts.find(x => x[1] === 'x5'); await post('sell', 1, { ids: [x5[0]] }); assert.equal((await post('wallet'))[1].balance, had + 300);
  // новий сезон
  await db.prepare('UPDATE pass SET ends=1').run(); p = (await post('pass'))[1]; assert.deepEqual([p.xp, p.vip, p.claims.length, p.season], [0, 0, 0, 2]); assert.equal((await post('wallet'))[1].pass, false);
});

test('чесна гра: хеш видно до ставки, сид лише після зміни, кожну гру можна перерахувати', async t => {
  const { post, fund, db } = await setup(t); await fund(1, 900000);
  const F = await import('../src/fair.js'), cur = async () => (await post('fair'))[1];
  const a = await cur(); assert.match(a.hash, /^[0-9a-f]{64}$/); assert.equal(a.nonce, 0);
  const secret = (await db.prepare('SELECT server, next FROM seeds').first()); assert.equal(await F.sha(secret.server), a.hash); assert.equal(await F.sha(secret.next), a.nextHash);
  await post('case', 1, { c: 'sol', n: 5 }); await post('case', 1, { c: 'sno', n: 2 });
  for (let i = 0; i < 6; i++) { await post('upgrade', 1, { bet: 100, to: 'don-3' }); await post('upgrade', 1, { bet: 100, to: 'kub' }); }
  let g = (await post('state'))[1].gifts; await post('merge', 1, { gifts: g.slice(0, 3).map(x => x[0]) }); g = (await post('state'))[1].gifts; await post('upgrade', 1, { gift: g[0][0], to: 'drp' });
  for (const m of [0, 1, 2]) await post('plinko', 1, { bet: 10, mode: m });
  for (let i = 0; i < 4; i++) { await post('storm', 1, { bet: 10 }); await post('flight', 1, { bet: 10 }); await post('arena_lobby'); await post('arena', 1, { bet: 100 }); }
  // під час незавершеної гри сид змінити не можна, і сам сид ніде не видно
  await post('mines_start', 1, { bet: 10, n: 3 }); assert.equal((await post('fair_change', 1, { client: 'abc' }))[1].error, 'round_open');
  const open = JSON.stringify([await cur(), (await post('state'))[1], (await post('wallet'))[1]]); assert.ok(!open.includes(secret.server) && !open.includes(secret.next));
  for (let i = 0; i < 25; i++) if ((await post('mines_open', 1, { i }))[1].done) break;
  await post('house_start', 1, { bet: 10 }); for (let i = 0; i < 6; i++) if ((await post('house_open', 1, { d: 0 }))[1].done) break;
  await post('road_start', 1, { bet: 10, d: 0 }); for (let i = 0; i < 12; i++) if ((await post('road_go'))[1].done) break;
  let b = (await post('bj_start', 1, { bet: 10 }))[1]; while (!b.done) b = (await post('bj_move', 1, { a: 'hit' }))[1];
await post('rocket_live'); await db.prepare('UPDATE flights SET starts=starts+60000, ends=ends+60000').run(); await post('rocket_bet', 1, { bet: 10 }); await db.prepare('UPDATE flights SET ends=ends-starts+1, starts=1').run(); await post('rocket_live');
  const before = await cur(); assert.ok(before.games.every(x => x.game === 'rocket' ? x.server : x.server === null && x.fair.h === a.hash));
  assert.equal((await post('fair_change', 1, { client: 'погано' }))[1].error, 'bad_seed');
  const [, z] = await post('fair_change', 1, { client: 'my_seed-1' });
  assert.deepEqual([z.hash, z.client, z.nonce, z.last.server, z.last.hash], [a.nextHash, 'my_seed-1', 0, secret.server, a.hash]);
  const kinds = new Set();
  for (const x of z.games) { kinds.add(x.game); assert.equal(await F.sha(x.server), x.fair.h); assert.deepEqual(JSON.parse(JSON.stringify(await F.replay(x.game, x.p, x.server, x.fair.c, x.fair.n))), x.r, x.game); }
  assert.equal(kinds.size, 12); assert.equal(new Set(z.games.map(x => x.fair.c + x.fair.n)).size, z.games.length);
  // ставка, що прийшла одночасно зі зміною сида, не може лишитися відкритою під уже розкритим сидом
  for (let i = 0; i < 6; i++) {
    await Promise.all([post('mines_start', 1, { bet: 10, n: 3 }), post('fair_change', 1, { client: 'c' + i })]);
    assert.equal((await db.prepare("SELECT count(*) AS n FROM rounds r JOIN seed_log l ON l.hash=json_extract(r.fair,'$.h') WHERE r.status='open'").first()).n, 0);
    const s = (await post('state'))[1]; if (s.rounds.mines) for (let k = 0; k < 25; k++) if ((await post('mines_open', 1, { i: k }))[1].done) break;
  }
});

test('числа чесної гри розподілені рівномірно', async () => {
  const F = await import('../src/fair.js'), b = Array(10).fill(0); let n = 0;
  for (let i = 0; i < 1500; i++) for (const x of await F.numbers('s', 'c', i)) { b[Math.floor(x * 10)]++; n++; }
  for (const x of b) assert.ok(Math.abs(x / n - .1) < .005);
});

test('розіграші: участь за суму поповнень, один переможець, приз раз і не виводиться', async t => {
  const { post, db } = await setup(t), { period } = await import('../src/raffles.js'), F = await import('../src/fair.js'), now = Math.floor(Date.now() / 1000);
  const kyiv = s => new Date((s + 7200) * 1000).toISOString();
  for (const x of [now, now + 86400 * 3, now + 4000]) { const [a, b] = period('w', x), [c, d] = period('d', x), [e, f] = period('h', x); assert.ok(a <= x && x < b && c <= x && x < d && e <= x && x < f); assert.equal(new Date((a + 7200) * 1000).getUTCDay(), 1); assert.match(kyiv(a), /T00:00:00/); assert.match(kyiv(c), /T00:00:00/); assert.equal(f - e, 3600); }
  let k = 0; const pay = (u, n, at, item = 'topup_' + n) => db.prepare("INSERT INTO orders(id,user_id,item_id,amount,currency,status,tx_hash,paid_at) VALUES(?1,?2,?3,'1','XTR','paid',?1,?4)").bind('r' + ++k, u, item, at).run();
  const see = async u => (await post('raffles', u))[1];
  let r = await see(1); assert.deepEqual([r.h.need, r.d.need, r.w.need, r.h.n, r.h.sum, r.h.in, r.h.last], [50, 150, 500, 0, 0, false, null]); assert.ok(!JSON.stringify(r).includes((await db.prepare('SELECT seed FROM raffles').first()).seed));
  // 30+20 за годину: бере участь; 49 ні; товар не рахується
  const [s] = period('h', now); await pay(1, 30, s); await pay(1, 20, s + 5); await pay(2, 49, s); await pay(3, 0, s, 'frame_gold'); await pay(4, 600, s); await pay(5, 50, s - 1);
  r = await see(1); assert.deepEqual([r.h.sum, r.h.in, r.h.n, r.d.in], [50, true, 2, false]); r = await see(4); assert.deepEqual([r.d.in, r.w.in], [true, true]); assert.equal((await see(2)).h.in, false);
  // кінець години: зсуваємо розіграш і його платежі в минуле
  await db.batch([db.prepare("UPDATE raffles SET starts=starts-3600, ends=ends-3600 WHERE k='h'"), db.prepare('UPDATE orders SET paid_at=paid_at-3600')]);
  const all = await Promise.all([1, 2, 3, 4].map(see)); const w = (await db.prepare("SELECT * FROM raffles WHERE k='h' AND drawn IS NOT NULL").first());
  assert.equal(w.n, 2); assert.equal(w.winner, [1, 4][Math.floor((await F.numbers(w.seed, 'raffle-h', w.starts))[0] * 2)]); assert.equal(await F.sha(w.seed), w.hash);
  assert.deepEqual((await db.prepare('SELECT user_id, item, bonus FROM gifts').all()).results, [{ user_id: w.winner, item: 'alm', bonus: 1 }]);
  r = await see(w.winner); assert.ok(r.h.last.me && r.h.last.n === 2 && r.h.n === 0); assert.equal((await post('wallet', w.winner))[1].bonus, 0); assert.ok(all.length === 4);
  const g = (await post('state', w.winner))[1].gifts[0]; const had = (await post('wallet', w.winner))[1].balance; await post('sell', w.winner, { ids: [g[0]] }); const z = (await post('wallet', w.winner))[1]; assert.deepEqual([z.balance, z.bonus], [had, 160]);
  // без учасників переможця немає
  await db.prepare("UPDATE raffles SET starts=starts-3600*5, ends=ends-3600*5 WHERE k='h' AND drawn IS NULL").run(); await see(1); assert.equal((await db.prepare('SELECT count(*) AS n FROM gifts').first()).n, 1);
});

test('адмінка: аналітика збігається з історією, тестові зірки лише адміністратору й не виводяться', async t => {
  const { post, fund, db } = await setup(t); await fund(1, 90000); await fund(2, 5000);
  const S = async b => (await post('admin/stats', 9, b))[1];
  for (const op of ['stats', 'gift']) assert.equal((await post('admin/' + op, 1, { n: 100 }))[0], 403);
  for (const n of [0, -5, 1.5, '100', 1000001]) assert.equal((await post('admin/gift', 9, { n }))[1].error, 'bad_amount');
  assert.deepEqual((await post('admin/gift', 9, { n: 5000, user_id: 1 }))[1], { added: 5000, bonus: 5000 });
  const w = (await post('wallet', 9))[1]; assert.deepEqual([w.balance, w.bonus, w.play], [0, 5000, 5000]);
  assert.equal((await post('withdraw', 9, { stars: 1000, address: '0:' + 'a'.repeat(64) }))[1].error, 'low_balance');
  await post('case', 9, { c: 'sol', n: 5 }); await post('case', 1, { c: 'day' });
  let bet = 0, back = 0, wins = 0; for (let i = 0; i < 12; i++) { const r = (await post('plinko', 1, { bet: 100, mode: 0 }))[1]; bet += 100; back += r.payout; wins += r.payout > 100; }
  for (let i = 0; i < 3; i++) await post('storm', 2, { bet: 10 });
  const it = (await post('case', 1, { c: 'sol', n: 5 }))[1], { PRICE } = await import('../src/catalog.js'), val = it.items.reduce((a, x) => a + PRICE[x], 0);
  const ids = it.gifts.filter(g => !g[2]).slice(0, 2), from = ids.reduce((a, g) => a + PRICE[g[1]], 0), m = (await post('merge', 1, { gifts: ids.map(g => g[0]) }))[1];
  await post("wallet", 1); await post("wallet", 2); const s = await S({ days: 1 }), g = k => s.games.find(x => x.game === k);
  assert.deepEqual([g('plinko').n, g('plinko').bet, g('plinko').back, g('plinko').wins, g('plinko').users], [12, bet, back, wins, 1]);
  assert.deepEqual([g('case').n, g('case').bet, g('case').back, g('storm').n], [1, 300, val, 3]); assert.deepEqual([g('merge').bet, g('merge').back], [from, PRICE[m.item]]);
  assert.deepEqual([s.topups.stars, s.players.total, s.byDay.at(-1).n, s.byDay.length], [95000, 2, 17, 14]);
  const owe = (await post('wallet', 1))[1].balance + (await post('wallet', 2))[1].balance; assert.equal(s.owed.stars, owe);
  assert.equal((await S({ days: 1, me: true })).games.find(x => x.game === 'case').n, 2);
  await db.prepare('UPDATE rounds SET at=at-86400*3').run(); assert.equal((await S({ days: 1 })).games.length, 0); assert.equal((await S({ days: 7 })).games.length, 4); assert.equal((await S({ days: 0 })).games.length, 4);
  // виграші на тестові зірки не потрапляють у стрічку LIVE
  await db.prepare("INSERT INTO wins(user_id,item,at) VALUES(9,'krz',1),(1,'krz',1)").run(); const l = (await post('live', 1))[1]; assert.ok(l.wins.length >= 1); assert.equal(l.wins[0].item, 'krz'); assert.equal((await db.prepare('SELECT count(*) AS n FROM wins WHERE user_id<>9').first()).n, l.wins.length);
});
