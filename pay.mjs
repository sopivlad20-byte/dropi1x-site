// DROPI1X: оплата (вмикається через PAYMENTS=on). Stars через Bot API, GRAM через мережу TON.
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Address, beginCell } from '@ton/core';
import { bad, same, tgUser, readBody as body } from './tg.mjs';

const E = process.env;
for (const k of ['BOT_TOKEN', 'WEBHOOK_SECRET', 'PUBLIC_URL', 'TON_WALLET'])
  if (!E[k]) throw Error('PAYMENTS=on, але не задано ' + k);
const NET = E.TON_NETWORK || '-239', TEST = NET === '-3';
const WALLET = Address.parse(E.TON_WALLET).toString({ bounceable: false, testOnly: TEST });
const TONC = E.TONCENTER_URL || 'https://toncenter.com';
const TG = E.TG_API_URL || 'https://api.telegram.org';
const RATE = E.RATE_URL || 'https://tonapi.io/v2/rates?tokens=ton&currencies=usd';
const STAR_USD = +(E.STAR_USD || 0.013);
if (!(STAR_USD > 0)) throw Error('STAR_USD має бути додатним числом');
const BONUS = 0.05, MAX = 1e6, DAY = 86400, now = () => Math.floor(Date.now() / 1000);

const db = new DatabaseSync((E.DATA_DIR || 'data') + '/pay.db');
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY, user INTEGER NOT NULL, method TEXT NOT NULL,
  stars INTEGER NOT NULL, bonus INTEGER NOT NULL, nano TEXT,
  status TEXT NOT NULL DEFAULT 'pending', ref TEXT UNIQUE, claimed INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL, paid INTEGER);
CREATE INDEX IF NOT EXISTS o_user ON orders(user, status, claimed);
CREATE INDEX IF NOT EXISTS o_pend ON orders(method, status, created);`);
const q = {
  add: db.prepare('INSERT INTO orders(id,user,method,stars,bonus,nano,created) VALUES(?,?,?,?,?,?,?)'),
  get: db.prepare('SELECT * FROM orders WHERE id=?'),
  // status='pending' + UNIQUE ref: той самий платіж не зарахується двічі
  pay: db.prepare("UPDATE OR IGNORE orders SET status='paid', ref=?, paid=? WHERE id=? AND status='pending'"),
  open: db.prepare("SELECT id,stars,bonus FROM orders WHERE user=? AND status='paid' AND claimed=0"),
  ack: db.prepare("UPDATE orders SET claimed=1 WHERE id=? AND user=? AND status='paid'"),
  pend: db.prepare("SELECT id,nano,created FROM orders WHERE method='ton' AND status='pending' AND created>?"),
  many: db.prepare('SELECT count(*) n FROM orders WHERE user=? AND created>?'),
};

const bot = async (method, body) => {
  const r = await fetch(`${TG}/bot${E.BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
  }).then(r => r.json());
  if (!r.ok) throw Error(`${method}: ${r.description}`);
  return r.result;
};

/* ---------- хто платить: перевірка підпису initData ---------- */
const auth = req => tgUser(req.headers.authorization, E.BOT_TOKEN).id;

/* ---------- курс ---------- */
let rc = { t: 0, v: 0 };
const starsPerGram = async () => {
  if (now() - rc.t > 60) try {
    const j = await fetch(RATE, { signal: AbortSignal.timeout(6000) }).then(r => r.json());
    const usd = +Object.values(j.rates)[0].prices.USD;
    if (!(usd > 0)) throw Error('порожній курс');
    rc = { t: now(), v: usd / STAR_USD };
  } catch (e) { console.error('курс:', e.message); }
  if (now() - rc.t > 600) throw bad(503, 'курс недоступний'); // застарілим курсом не торгуємо
  return rc.v;
};

/* ---------- замовлення ---------- */
const create = (user, method, amount, nano = null) => {
  if (q.many.get(user, now() - 3600).n >= 60) throw bad(429, 'забагато замовлень');
  const id = 'd1x' + crypto.randomBytes(12).toString('hex');
  q.add.run(id, user, method, amount, Math.floor(amount * BONUS), nano, now());
  return id;
};
const paid = (id, ref) => {
  if (q.pay.run(ref, now(), id).changes) return console.log('оплачено', id);
  if (q.get.get(id)?.ref !== ref) console.error('ПЕРЕВІРТЕ ВРУЧНУ: повторна оплата', id, ref);
};
const sum = b => {
  if (!Number.isSafeInteger(b?.amount) || b.amount < 1 || b.amount > MAX) throw bad(400, 'сума');
  return b.amount;
};

const api = {
  'POST stars': async (user, b) => {
    const amount = sum(b), id = create(user, 'stars', amount);
    const link = await bot('createInvoiceLink', {
      title: 'DROPI1X', description: `Поповнення балансу: ${amount} зірок`, payload: id,
      provider_token: '', currency: 'XTR', prices: [{ label: 'Поповнення', amount }],
    });
    return { id, link };
  },
  'POST ton': async (user, b) => {
    const amount = sum(b), nano = String(Math.ceil(amount / await starsPerGram() * 1e9));
    const id = create(user, 'ton', amount, nano);
    const payload = beginCell().storeUint(0, 32).storeStringTail(id).endCell().toBoc().toString('base64');
    return { id, address: WALLET, nano, payload, network: NET, validUntil: now() + 300 };
  },
  'GET rate': async () => ({ starsPerGram: await starsPerGram() }),
  'GET unclaimed': async user => {
    await scan().catch(e => console.error('TON:', e.message));
    return { orders: q.open.all(user) };
  },
  'POST ack': async (user, b) => {
    for (const id of (Array.isArray(b?.ids) ? b.ids : []).slice(0, 100)) q.ack.run(String(id), user);
    return { ok: true };
  },
};

/* ---------- Stars: події від Telegram ---------- */
const update = async u => {
  const c = u.pre_checkout_query, m = u.message, p = m?.successful_payment;
  if (c) {
    const o = q.get.get(c.invoice_payload);
    const ok = !!o && o.status === 'pending' && o.method === 'stars' && o.user === c.from.id
      && c.currency === 'XTR' && c.total_amount === o.stars;
    return bot('answerPreCheckoutQuery', {
      pre_checkout_query_id: c.id, ok, ...(!ok && { error_message: 'Рахунок застарів. Створіть новий у грі.' }),
    });
  }
  if (p) {
    const o = q.get.get(p.invoice_payload);
    if (o && p.currency === 'XTR' && p.total_amount === o.stars) paid(o.id, p.telegram_payment_charge_id);
    else console.error('ПЕРЕВІРТЕ ВРУЧНУ: оплата без замовлення', p.invoice_payload, p.telegram_payment_charge_id);
    return;
  }
  if (/^\/paysupport\b/.test(m?.text)) return bot('sendMessage', { chat_id: m.chat.id, text: E.SUPPORT_TEXT || 'Напишіть нам сюди.' });
  if (/^\/terms\b/.test(m?.text)) return bot('sendMessage', { chat_id: m.chat.id, text: E.TERMS_TEXT || 'Умови ще не опубліковано.' });
};

/* ---------- GRAM: шукаємо переказ із кодом замовлення в коментарі ---------- */
let scanP, last = 0;
const scan = () => {
  if (scanP) return scanP;
  if (Date.now() - last < 3000) return Promise.resolve();
  const list = q.pend.all(now() - DAY);
  if (!list.length) return Promise.resolve();
  last = Date.now();
  return scanP = (async () => {
    const want = new Map(list.map(o => [o.id, o])), from = Math.min(...list.map(o => o.created)) - 60;
    let cur = '';
    for (let page = 0; page < 10 && want.size; page++) {
      const j = await fetch(`${TONC}/api/v2/getTransactions?address=${encodeURIComponent(WALLET)}&limit=100${cur}`, {
        headers: E.TONCENTER_KEY ? { 'X-API-Key': E.TONCENTER_KEY } : {}, signal: AbortSignal.timeout(8000),
      }).then(r => r.json());
      if (!j.ok) throw Error(j.error || 'toncenter');
      for (const t of j.result) {
        const o = want.get(t.in_msg?.message);
        // source: лише внутрішній переказ; out_msgs: гроші не повернулися назад
        if (!o || !t.in_msg.source || t.out_msgs.length || BigInt(t.in_msg.value) < BigInt(o.nano)) continue;
        paid(o.id, t.transaction_id.hash);
        want.delete(o.id);
      }
      const z = j.result.at(-1);
      if (j.result.length < 100 || z.utime < from) break;
      cur = `&lt=${z.transaction_id.lt}&hash=${encodeURIComponent(z.transaction_id.hash)}`;
    }
  })().finally(() => { scanP = null; });
};

/* ---------- вхід із server.mjs ---------- */
export const payRoute = async (req, path) => {
  if (path === '/tg' && req.method === 'POST') {
    if (!same(req.headers['x-telegram-bot-api-secret-token'], E.WEBHOOK_SECRET)) throw bad(401, 'secret');
    await update(await body(req));
    return { ok: true };
  }
  const f = api[req.method + ' ' + path.replace('/api/pay/', '')];
  if (!f) throw bad(404, 'немає');
  const user = auth(req);
  return f(user, req.method === 'POST' ? await body(req) : null);
};
export const setWebhook = () => bot('setWebhook', {
  url: E.PUBLIC_URL + '/tg', secret_token: E.WEBHOOK_SECRET, allowed_updates: ['message', 'pre_checkout_query'],
});
setInterval(() => scan().catch(e => console.error('TON:', e.message)), 15000).unref();
