import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { Miniflare, Response } from 'miniflare';
import { Address, beginCell } from '@ton/core';
import { rawAddress, walletAddress, commentBoc } from '../src/ton.js';

const TOKEN = 'test-token-not-real', D = new URL('../', import.meta.url);
const sign = (user, date = Math.floor(Date.now() / 1000), token = TOKEN) => {
  const p = { auth_date: String(date), query_id: 'q', signature: 's', user: JSON.stringify(user) };
  const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = crypto.createHmac('sha256', key).update(Object.keys(p).sort().map(k => `${k}=${p[k]}`).join('\n')).digest('hex');
  return new URLSearchParams({ ...p, hash }).toString();
};
const make = async (bindings, outboundService) => {
  const mf = new Miniflare({
    modules: ['index.js', 'telegram.js', 'page.js', 'payments.js', 'ton.js', 'ledger.js', 'admin.js', 'social.js', 'payments.client.txt'].map(f => ({ type: f.endsWith('.txt') ? 'Text' : 'ESModule', path: '/src/' + f, contents: fs.readFileSync(new URL('src/' + f, D), 'utf8') })),
    modulesRoot: '/src', compatibilityDate: '2026-01-01', d1Databases: ['DB'], bindings, ...(outboundService && { outboundService }),
  });
  const db = await mf.getD1Database('DB');
  for (const f of ['0001_init.sql', '0002_demo_items.sql', '0003_orders.sql', '0004_one_paid.sql', '0005_withdrawals.sql', '0006_social.sql'])
    for (const s of fs.readFileSync(new URL('migrations/' + f, D), 'utf8').split(/;\n/)) if (s.trim()) await db.prepare(s).run();
  return { mf, db, call: (path, init, body) => mf.dispatchFetch('http://x' + path, { method: 'POST', headers: init ? { Authorization: 'tma ' + init } : {}, body: body && JSON.stringify(body) }) };
};

test('авторизація і подарунок дня', async t => {
  const { mf, db, call } = await make({ BOT_TOKEN: TOKEN, ALLOWED_TG_IDS: '1, 2' });
  t.after(() => mf.dispose());
  const now = Math.floor(Date.now() / 1000), me = sign({ id: 1, first_name: 'Тест' });
  assert.equal((await call('/api/me')).status, 401);
  assert.equal((await call('/api/me', sign({ id: 1 }, now, 'other'))).status, 401);
  assert.equal((await call('/api/me', me.replace('id%22%3A1', 'id%22%3A2'))).status, 401);
  assert.equal((await call('/api/me', sign({ id: 1 }, now - 90000))).status, 401);
  assert.equal((await call('/api/me', sign({ id: 3 }))).status, 200); // грати можуть усі
  const a = await (await call('/api/me', me)).json();
  assert.deepEqual([a.player, a.dailyIn, a.inventory], [{ id: 1, name: 'Тест' }, 0, []]);
  const s = (await Promise.all(Array.from({ length: 8 }, () => call('/api/daily', me)))).map(r => r.status).sort();
  assert.deepEqual(s, [200, ...Array(7).fill(409)]);
  assert.equal((await db.prepare('SELECT count(*) n FROM inventory').first()).n, 1);
  assert.equal((await call('/api/daily', sign({ id: 2, first_name: 'Б' }))).status, 200);
  const page = await mf.dispatchFetch('http://x/');
  assert.equal(page.status, 200);
  new Function(await (await mf.dispatchFetch('http://x/app.js')).text());
  assert.equal((await call('/nope')).status, 404);
});

test('без секретів нікого не пускає', async t => {
  const a = await make({}), b = await make({ BOT_TOKEN: TOKEN });
  t.after(() => Promise.all([a.mf.dispose(), b.mf.dispose()]));
  assert.equal((await a.call('/api/me', sign({ id: 1 }))).status, 503);
  assert.equal((await b.call('/api/me', sign({ id: 1 }))).status, 200);
  for (const p of ['payments/stars/create-invoice', 'payments/ton/create-order', 'withdraw', 'pass']) assert.equal((await (await b.call('/api/' + p, sign({ id: 1 }), { item_id: 'topup_1', stars: 1 })).json()).error, 'payments_closed');
  assert.equal((await b.call('/api/admin/list', sign({ id: 1 }), {})).status, 403);
  assert.deepEqual(await (await a.mf.dispatchFetch('http://x/api/health')).json(), { ok: true, payments: 'demo' });
});

test('адреси й коментар TON збігаються з @ton/core', () => {
  const a = new Address(0, crypto.randomBytes(32));
  for (const s of [a.toString(), a.toString({ bounceable: false, testOnly: true }), a.toRawString()]) assert.equal(rawAddress(s), a.toRawString());
  for (const testOnly of [true, false]) assert.equal(walletAddress(a.toRawString(), testOnly), a.toString({ bounceable: false, testOnly }));
  assert.equal(rawAddress(a.toString().replace(/.$/, c => c === 'A' ? 'B' : 'A')), null);
  const id = 'd1x' + 'ab'.repeat(12);
  assert.equal(commentBoc(id), beginCell().storeUint(0, 32).storeStringTail(id).endCell().toBoc({ idx: false, crc32: false }).toString('base64'));
});

test('оплата Stars і TON', async t => {
  const wallet = new Address(0, crypto.randomBytes(32)), sent = [], txs = [];
  let tgOk = true;
  const { mf, db, call } = await make({ BOT_TOKEN: TOKEN, ALLOWED_TG_IDS: '1,2', WEBHOOK_SECRET: 'hook', PAYMENTS: 'live', RECEIVER_WALLET: wallet.toString(), TON_NETWORK: 'testnet' }, async req => {
    const u = new URL(req.url);
    if (u.host === 'testnet.toncenter.com') return Response.json({ ok: true, result: txs });
    assert.equal(u.host, 'api.telegram.org');
    const method = u.pathname.split('/').pop(); sent.push([method, await req.json()]);
    return Response.json(tgOk ? { ok: true, result: method === 'createInvoiceLink' ? 'https://t.me/$x' : true } : { ok: false, description: 'bad' });
  });
  t.after(() => mf.dispose());
  const one = sign({ id: 1 }), two = sign({ id: 2 }), item = { item_id: 'frame_gold' };
  const post = async (...a) => { const r = await call(...a); return [r.status, await r.json()]; };
  const hook = (body, secret = 'hook') => mf.dispatchFetch('http://x/api/telegram/webhook', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': secret }, body: JSON.stringify(body) });
  const row = id => db.prepare('SELECT * FROM orders WHERE id=?').bind(id).first();

  assert.equal((await post('/api/payments/stars/create-invoice', undefined, item))[0], 401);
  assert.equal((await post('/api/payments/stars/create-invoice', one, { item_id: 'toString' }))[0], 400);
  assert.equal((await post('/api/payments/stars/create-invoice', one))[0], 400);
  const [, inv] = await post('/api/payments/stars/create-invoice', one, item), id = inv.order_id;
  assert.equal(inv.link, 'https://t.me/$x');
  assert.deepEqual([sent[0][1].currency, sent[0][1].provider_token, sent[0][1].payload], ['XTR', '', id]);
  assert.equal((await post('/api/payments/status', two, { order_id: id }))[0], 404);

  const q = { id: 'q', from: { id: 1 }, currency: 'XTR', total_amount: 1, invoice_payload: id };
  assert.equal((await hook({ pre_checkout_query: q }, 'bad')).status, 401);
  for (const [x, ok] of [[q, true], [{ ...q, total_amount: 2 }, false], [{ ...q, from: { id: 2 } }, false]]) {
    await hook({ pre_checkout_query: x }); assert.equal(sent.at(-1)[1].ok, ok);
  }
  const pay = (o, tx, n = 1) => hook({ message: { from: { id: 1 }, chat: { id: 1 }, successful_payment: { currency: 'XTR', total_amount: n, invoice_payload: o, telegram_payment_charge_id: tx } } });
  await pay(id, 'c1', 2); assert.equal((await row(id)).status, 'pending');
  const [, second] = await post('/api/payments/stars/create-invoice', one, item);
  assert.deepEqual((await Promise.all([1, 2, 3].map(() => pay(id, 'c1')))).map(r => r.status), [200, 200, 200]);
  assert.deepEqual([(await row(id)).status, (await row(id)).tx_hash], ['paid', 'c1']);
  const refunds = () => sent.filter(x => x[0] === 'refundStarPayment').map(x => x[1]);
  assert.deepEqual(refunds(), []);
  const third = { order_id: 'd1xthird' };
  await db.prepare("INSERT INTO orders(id,user_id,item_id,amount,currency) VALUES('d1xthird',1,'frame_gold','1','XTR')").run();
  await pay(third.order_id, 'c3'); await pay(third.order_id, 'c3');
  assert.deepEqual(refunds(), [{ user_id: 1, telegram_payment_charge_id: 'c3' }]);
  assert.equal((await row(third.order_id)).status, 'failed');
  assert.equal((await row(id)).status, 'paid');
  await hook({ pre_checkout_query: { ...q, invoice_payload: second.order_id } }); assert.equal(sent.at(-1)[1].ok, false);
  assert.equal((await post('/api/payments/ton/create-order', one, item))[0], 409);
  assert.equal((await post('/api/me', one))[1].products[0].owned, true);
  await hook({ message: { from: { id: 1 }, refunded_payment: { telegram_payment_charge_id: 'c1' } } });
  assert.equal((await post('/api/me', one))[1].products[0].owned, false);

  const [, o] = await post('/api/payments/ton/create-order', two, item);
  assert.deepEqual([o.network, o.amount, o.address], ['-3', '10000000', wallet.toString({ bounceable: false, testOnly: true })]);
  const good = { utime: Math.floor(Date.now() / 1000), transaction_id: { lt: '1', hash: 'h1' }, out_msgs: [], in_msg: { source: 'EQx', destination: wallet.toString(), value: '10000000', message: o.order_id } };
  const ver = () => post('/api/payments/ton/verify', two, { order_id: o.order_id });
  for (const bad of [{ value: '9999999' }, { message: 'other' }, { source: '' }, { destination: new Address(0, crypto.randomBytes(32)).toString() }]) {
    txs.splice(0, 9, { ...good, in_msg: { ...good.in_msg, ...bad } }); assert.equal((await ver())[1].status, 'pending');
  }
  txs.splice(0, 9, { ...good, out_msgs: [{}] }); assert.equal((await ver())[1].status, 'pending');
  txs.splice(0, 9, good);
  assert.deepEqual((await Promise.all([ver(), ver(), ver()])).map(r => r[1].status), ['paid', 'paid', 'paid']);
  assert.equal((await row(o.order_id)).tx_hash, 'h1');

  // поповнення: баланс росте з кожною оплатою, повтор події не зараховується
  const bal = async who => (await post('/api/me', who))[1].balance;
  assert.equal(await bal(one), 0);
  for (const [tx, want] of [['t1', 10], ['t2', 20]]) {
    const [, x] = await post('/api/payments/stars/create-invoice', one, { item_id: 'topup_10' });
    assert.equal(sent.at(-1)[1].prices[0].amount, 10);
    await hook({ pre_checkout_query: { ...q, total_amount: 10, invoice_payload: x.order_id } }); assert.equal(sent.at(-1)[1].ok, true);
    assert.equal(await bal(one), want - 10);
    await pay(x.order_id, tx, 10); await pay(x.order_id, tx, 10);
    assert.equal((await row(x.order_id)).status, 'paid'); assert.equal(await bal(one), want);
  }
  await hook({ message: { from: { id: 1 }, refunded_payment: { telegram_payment_charge_id: 't2' } } }); assert.equal(await bal(one), 10);
  const [, tt] = await post('/api/payments/ton/create-order', two, { item_id: 'topup_50' });
  assert.equal(tt.amount, '500000000');
  txs.splice(0, 9, { ...good, transaction_id: { lt: '2', hash: 'h2' }, in_msg: { ...good.in_msg, value: '500000000', message: tt.order_id } });
  assert.equal((await post('/api/payments/ton/verify', two, { order_id: tt.order_id }))[1].status, 'paid');
  assert.deepEqual([await bal(two), await bal(one)], [50, 10]);

  tgOk = false;
  assert.equal((await hook({ message: { text: '/paysupport', chat: { id: 1 }, from: { id: 1 } } })).status, 200);
  assert.equal((await post('/api/payments/stars/create-invoice', one, item))[0], 502);
  const pre = await mf.dispatchFetch('http://x/api/me', { method: 'OPTIONS', headers: { Origin: 'https://sopivlad20-byte.github.io' } });
  assert.deepEqual([pre.status, pre.headers.get('Access-Control-Allow-Origin')], [204, 'https://sopivlad20-byte.github.io']);
  const evil = await mf.dispatchFetch('http://x/api/me', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  assert.equal(evil.headers.get('Access-Control-Allow-Origin'), null);
  const js = await (await mf.dispatchFetch('http://x/payments.js')).text();
  new Function(js);
  assert.equal(fs.readFileSync(new URL('schema.sql', D), 'utf8'), ['0003_orders.sql', '0004_one_paid.sql', '0005_withdrawals.sql', '0006_social.sql'].map(f => fs.readFileSync(new URL('migrations/' + f, D), 'utf8')).join(''));
});

test('без PAYMENTS=live нічого не йде в Telegram', async t => {
  let calls = 0;
  const { mf, call } = await make({ BOT_TOKEN: TOKEN, ALLOWED_TG_IDS: '1', WEBHOOK_SECRET: 'hook', RECEIVER_WALLET: '0:' + 'a'.repeat(64) }, () => { calls++; return new Response('', { status: 500 }); });
  t.after(() => mf.dispose());
  for (const p of ['stars/create-invoice', 'ton/create-order']) assert.equal((await call('/api/payments/' + p, sign({ id: 1 }), { item_id: 'frame_gold' })).status, 403);
  assert.equal((await mf.dispatchFetch('http://x/api/telegram/webhook', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'hook' }, body: '{}' })).status, 403);
  assert.equal(calls, 0);
});

test('вивід: заморожування, відхилення, виплата, доступ адміна', async t => {
  const txs = [], dest = new Address(0, crypto.randomBytes(32)), env = { BOT_TOKEN: TOKEN, ALLOWED_TG_IDS: '1,2,9', ADMIN_TG_IDS: '9', PAYMENTS: 'live', TON_NETWORK: 'testnet' };
  let down = false;
  const { mf, db, call } = await make(env, async () => down ? new Response('x', { status: 500 }) : Response.json({ ok: true, result: txs }));
  t.after(() => mf.dispose());
  const one = sign({ id: 1, first_name: 'А' }), two = sign({ id: 2 }), adm = sign({ id: 9 });
  const post = async (p, who, b = {}) => { const r = await call('/api/' + p, who, b); return [r.status, await r.json()]; };
  const bal = async () => (await post('wallet', one))[1].balance, stat = async id => (await db.prepare('SELECT * FROM withdrawals WHERE id=?').bind(id).first());
  assert.equal(await bal(), 0);
  await db.prepare("INSERT INTO orders(id,user_id,item_id,amount,currency,status,tx_hash) VALUES('o1',1,'topup_100','100','XTR','paid','c1'),('o2',1,'topup_50','50','XTR','pending',NULL),('o3',1,'frame_gold','1','XTR','paid','c3')").run();
  assert.equal(await bal(), 100);
  const address = dest.toString({ testOnly: true });
  for (const [b, e] of [[{ stars: 0, address }, 'bad_amount'], [{ stars: -5, address }, 'bad_amount'], [{ stars: 1.5, address }, 'bad_amount'], [{ stars: '10', address }, 'bad_amount'], [{ stars: 1, address: 'x' }, 'bad_address'], [{ stars: 101, address }, 'low_balance']]) assert.equal((await post('withdraw', one, b))[1].error, e);
  assert.equal((await post('withdraw', two, { stars: 1, address }))[1].error, 'low_balance');
  // дві одночасні заявки на весь баланс: проходить одна
  assert.deepEqual((await Promise.all([1, 2, 3].map(() => post('withdraw', one, { stars: 60, address })))).map(r => r[0]).sort(), [200, 409, 409]);
  assert.equal(await bal(), 40);
  // адмінка закрита для всіх інших
  for (const p of ['list', 'user', 'approve', 'confirm', 'release', 'reject']) { assert.equal((await post('admin/' + p, one))[0], 403); assert.equal((await call('/api/admin/' + p)).status, 401); }
  assert.equal((await post('admin/toString', adm))[0], 404);
  const [w] = (await post('admin/list', adm, { status: 'pending' }))[1].withdrawals;
  assert.deepEqual([w.stars, w.nano, w.name], [60, '600000000', 'А']);
  // відхилення повертає зірки рівно один раз
  assert.equal((await post('admin/reject', adm, { id: w.id }))[1].status, 'rejected'); assert.equal(await bal(), 100);
  assert.equal((await post('admin/reject', adm, { id: w.id }))[0], 409); assert.equal((await post('admin/approve', adm, { id: w.id }))[0], 409); assert.equal(await bal(), 100);
  // виплата
  await post('withdraw', one, { stars: 30, address });
  const id = (await post('admin/list', adm, { status: 'pending' }))[1].withdrawals[0].id;
  const ap = await Promise.all([1, 2, 3].map(() => post('admin/approve', adm, { id })));
  assert.deepEqual(ap.map(r => r[0]).sort(), [200, 409, 409]);
  const tx = ap.find(r => r[0] === 200)[1];
  assert.deepEqual([tx.address, tx.amount, tx.network, tx.payload], [dest.toString({ bounceable: false, testOnly: true }), '300000000', '-3', commentBoc(id)]);
  assert.equal((await post('admin/reject', adm, { id }))[0], 409);
  assert.equal((await post('admin/confirm', adm, { id }))[1].status, 'approved');
  assert.equal((await post('admin/release', adm, { id }))[1].error, 'wait_signing');
  down = true; assert.equal((await post('admin/release', adm, { id, cancelled: true }))[0], 502); assert.equal((await stat(id)).status, 'approved'); down = false;
  assert.equal((await post('admin/release', adm, { id, cancelled: true }))[1].status, 'pending');
  await post('admin/approve', adm, { id });
  txs.push({ utime: Math.floor(Date.now() / 1000), transaction_id: { lt: '1', hash: 'pay1' }, out_msgs: [], in_msg: { source: 'EQadmin', destination: dest.toString(), value: '300000000', message: id } });
  // навіть «скасовано» не поверне заявку, якщо переказ уже в мережі
  assert.equal((await post('admin/release', adm, { id, cancelled: true }))[1].status, 'paid');
  assert.deepEqual([(await stat(id)).tx_hash, (await stat(id)).admin_id, await bal()], ['pay1', 9, 70]);
  const u = (await post('admin/user', adm, { user_id: 1 }))[1];
  assert.deepEqual([u.balance, u.history.length], [70, 5]);
  assert.equal((await post('wallet', one))[1].history.length, 4);
  assert.deepEqual([(await post('wallet', one))[1].admin, (await post('wallet', adm))[1].admin], [false, true]);
  // ліміт відкритих заявок
  for (let i = 0; i < 3; i++) await post('withdraw', one, { stars: 1, address });
  assert.equal((await post('withdraw', one, { stars: 1, address }))[1].error, 'too_many_withdrawals');
  // поповнення повернули після заявки: виплату заблоковано
  await db.prepare("UPDATE orders SET status='failed' WHERE id='o1'").run();
  const open = (await post('admin/list', adm, { status: 'pending' }))[1].withdrawals[0];
  assert.equal((await post('admin/approve', adm, { id: open.id }))[1].error, 'negative_balance');
  const main = await make({ ...env, TON_NETWORK: 'mainnet' }); t.after(() => main.mf.dispose());
  assert.equal((await (await main.call('/api/withdraw', one, { stars: 1, address })).json()).error, 'withdrawals_test_only');
});

test('реферали 3%, Пас з балансу, LIVE, онлайн', async t => {
  const sent = [];
  const { mf, db, call } = await make({ BOT_TOKEN: TOKEN, ALLOWED_TG_IDS: '1,2', WEBHOOK_SECRET: 'hook', PAYMENTS: 'live', TON_NETWORK: 'testnet' }, async r => { sent.push(await r.json()); return Response.json({ ok: true, result: true }); });
  t.after(() => mf.dispose());
  const post = async (p, id, b = {}) => { const r = await call('/api/' + p, sign({ id, first_name: 'Ім' + id }), b); return [r.status, await r.json()]; };
  const start = (id, code) => mf.dispatchFetch('http://x/api/telegram/webhook', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'hook' }, body: JSON.stringify({ message: { text: '/start' + (code ? ' ' + code : ''), from: { id, language_code: 'uk' }, chat: { id, type: 'private' } } }) });
  const paid = (id, u, n) => db.prepare("INSERT INTO orders(id,user_id,item_id,amount,currency,status,tx_hash) VALUES(?1,?2,?3,'1','XTR','paid',?1)").bind(id, u, 'topup_' + n).run();
  await post('wallet', 1);
  await start(1, 'ref_1'); await start(5, 'ref_999'); await start(2, 'ref_1'); await start(2, 'ref_5');
  assert.equal(sent.at(-1).reply_markup.inline_keyboard[0][0].web_app.url, 'http://x/');
  await post('wallet', 6); await start(6, 'ref_1'); // уже грав: запросника не змінити
  assert.deepEqual((await db.prepare('SELECT user_id,referrer_id FROM referrals').all()).results, [{ user_id: 2, referrer_id: 1 }]);
  await paid('a', 2, 100); await paid('b', 2, 50);
  let w = (await post('wallet', 1))[1];
  assert.deepEqual([w.balance, w.ref, w.pay], [4, { friends: 1, stars: 150, income: 4.5 }, true]);
  assert.deepEqual(w.history.map(h => [h.kind, h.stars]).sort(), [['referral', 1.5], ['referral', 3]]);
  await db.prepare("UPDATE orders SET status='failed' WHERE id='a'").run();
  assert.equal((await post('wallet', 1))[1].balance, 1);
  // Пас
  assert.equal((await post('pass', 1))[1].error, 'low_balance');
  for (let i = 0; i < 6; i++) await paid('p' + i, 1, 100);
  const r = await Promise.all([1, 2, 3].map(() => post('pass', 1)));
  assert.ok(r.every(x => x[0] === 200 && x[1].pass)); w = (await post('wallet', 1))[1];
  assert.deepEqual([w.balance, w.pass], [101, true]);
  assert.equal((await post('withdraw', 1, { stars: 102, address: '0:' + 'a'.repeat(64) }))[1].error, 'low_balance');
  // LIVE: частота обмежена, ніки англійські, ID та імена не видно
  await post('win', 1, { item: 'krn' }); await post('win', 1, { item: 'rkt' }); await post('win', 6, { item: 'mis-2' });
  assert.equal((await post('win', 6, { item: '<b>' }))[0], 400);
  const l = (await post('live', 6))[1];
  assert.deepEqual([l.online, l.wins.map(x => x.item)], [2, ['mis-2', 'krn']]);
  assert.ok(l.wins.every(x => /^[A-Z][a-z]+[A-Z][a-z]+\d\d$/.test(x.nick) && Object.keys(x).join() === 'id,nick,item'));
});
