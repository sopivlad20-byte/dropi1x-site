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
    modules: ['index.js', 'telegram.js', 'page.js', 'payments.js', 'ton.js', 'payments.client.txt'].map(f => ({ type: f.endsWith('.txt') ? 'Text' : 'ESModule', path: '/src/' + f, contents: fs.readFileSync(new URL('src/' + f, D), 'utf8') })),
    modulesRoot: '/src', compatibilityDate: '2026-01-01', d1Databases: ['DB'], bindings, ...(outboundService && { outboundService }),
  });
  const db = await mf.getD1Database('DB');
  for (const f of ['0001_init.sql', '0002_demo_items.sql', '0003_orders.sql', '0004_one_paid.sql'])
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
  assert.equal((await call('/api/me', sign({ id: 3 }))).status, 403);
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
  assert.equal((await b.call('/api/me', sign({ id: 1 }))).status, 403);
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
  assert.equal(fs.readFileSync(new URL('schema.sql', D), 'utf8'), ['0003_orders.sql', '0004_one_paid.sql'].map(f => fs.readFileSync(new URL('migrations/' + f, D), 'utf8')).join(''));
});

test('без PAYMENTS=live нічого не йде в Telegram', async t => {
  let calls = 0;
  const { mf, call } = await make({ BOT_TOKEN: TOKEN, ALLOWED_TG_IDS: '1', WEBHOOK_SECRET: 'hook', RECEIVER_WALLET: '0:' + 'a'.repeat(64) }, () => { calls++; return new Response('', { status: 500 }); });
  t.after(() => mf.dispose());
  for (const p of ['stars/create-invoice', 'ton/create-order']) assert.equal((await call('/api/payments/' + p, sign({ id: 1 }), { item_id: 'frame_gold' })).status, 403);
  assert.equal((await mf.dispatchFetch('http://x/api/telegram/webhook', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'hook' }, body: '{}' })).status, 403);
  assert.equal(calls, 0);
});
