// Оплата: Telegram Stars (XTR) і TON. Ціни задає лише сервер.
// Баланс рахується з оплачених замовлень. Ставки й платні кейси до нього не підключені.
import { refer } from './social.js';
import { topupOpen } from './ledger.js';
import { rawAddress, walletAddress, commentBoc, findPayment } from './ton.js';

// Поповнення на будь-яку цілу суму. 1 зірка = 0.01 TON, найменше 10 зірок у Stars і 100 через TON.
export const MIN_TOPUP = 10, MIN_TON = 100, MAX_TOPUP = 1e6;
const topup = n => ({ title: `Поповнення: ${n} зірок`, about: `${n} зірок на баланс DROPI1X.`, stars: n, nano: String(n * 1e7), credit: n });
const product = id => {
  if (Object.hasOwn(PRODUCTS, id)) return PRODUCTS[id];
  const m = /^topup_([1-9]\d{0,6})$/.exec(id), n = m && +m[1];
  return n >= MIN_TOPUP && n <= MAX_TOPUP ? topup(n) : null;
};
export const PRODUCTS = {
    frame_gold: { title: 'Золота рамка профілю', about: 'Оформлення профілю DROPI1X.', stars: 1, nano: '10000000' },
  // credit: скільки зірок додати на баланс. Це готові кнопки; сума може бути будь-яка, див. product().
  ...Object.fromEntries([10, 50, 100].map(n => ['topup_' + n, topup(n)])),
};
// Поповнювати можна скільки завгодно, решту товарів купують один раз.
const once = item => !String(item).startsWith('topup_');
// Без PAYMENTS=live нові рахунки й webhook вимкнені.
export const live = env => env.PAYMENTS === 'live';
const fail = (error, status) => Object.assign(Error(error), { status });
const log = (event, data) => console.log(JSON.stringify({ event, ...data }));

async function bot(env, method, body) {
  let j;
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
    });
    j = await r.json();
  } catch { throw Error(method + ': немає відповіді'); } // без адреси: у ній токен
  if (!j.ok) throw Error(`${method}: ${j.description}`);
  return j.result;
}
const owned = (db, user, item) => db.prepare("SELECT 1 FROM orders WHERE user_id=? AND item_id=? AND status='paid'").bind(user, item).first();
const getOrder = (db, id) => db.prepare("SELECT *, CAST(strftime('%s',created_at) AS INTEGER) AS created FROM orders WHERE id=?").bind(String(id || '')).first();

async function createOrder(db, user, itemId, currency) {
  const p = product(itemId);
  if (p?.credit && currency === 'TON' && p.credit < MIN_TON) throw fail('ton_min', 400);
  if (!p) throw fail(/^topup_/.test(itemId) ? 'bad_topup' : 'unknown_item', 400);
  if (once(itemId) && await owned(db, user.id, itemId)) throw fail('already_owned', 409);
  const id = 'd1x' + [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
  const amount = currency === 'XTR' ? String(p.stars) : p.nano;
  const r = await db.prepare(`INSERT INTO orders(id,user_id,item_id,amount,currency) SELECT ?1,?2,?3,?4,?5
    WHERE (SELECT count(*) FROM orders WHERE user_id=?2 AND created_at>datetime('now','-1 hour'))<30`).bind(id, user.id, itemId, amount, currency).run();
  if (!r.meta.changes) throw fail('too_many_orders', 429);
  return { id, amount, product: p };
}
// Один запит: pending → paid. Унікальні індекси не дають зарахувати платіж двічі або продати товар двічі.
// false: гроші отримано, але зарахувати їх нікуди.
async function markPaid(db, id, tx) {
  const r = await db.prepare("UPDATE OR IGNORE orders SET status='paid', tx_hash=?2, paid_at=?3 WHERE id=?1 AND status='pending'").bind(id, tx, Math.floor(Date.now() / 1000)).run();
  if (r.meta.changes) { log('paid', { id }); return true; }
  if (await db.prepare('SELECT 1 FROM orders WHERE id=? AND tx_hash=?').bind(id, tx).first()) return true;
  console.error(JSON.stringify({ event: 'check_manually', id, tx }));
  return false;
}

async function refund(env, o, tx) {
  try { await bot(env, 'refundStarPayment', { user_id: o.user_id, telegram_payment_charge_id: tx }); }
  catch (e) { if (!/ALREADY_REFUNDED/.test(e.message)) throw e; } // інша помилка: Telegram надішле подію ще раз
  await env.DB.prepare("UPDATE OR IGNORE orders SET status='failed', tx_hash=?2 WHERE id=?1 AND status='pending'").bind(o.id, tx).run();
  log('refunded_duplicate', { id: o.id });
}

export async function createInvoice(env, user, b) {
  if (!live(env)) throw fail('payments_disabled', 403);
  if (!await topupOpen(env)) throw fail('payments_closed', 403);
  if (!env.WEBHOOK_SECRET) throw fail('stars_not_configured', 503); // без webhook оплату не підтвердити
  const o = await createOrder(env.DB, user, b.item_id, 'XTR');
  try {
    const link = await bot(env, 'createInvoiceLink', {
      title: o.product.title, description: o.product.about, payload: o.id, provider_token: '', currency: 'XTR',
      prices: [{ label: o.product.title, amount: Number(o.amount) }],
    });
    return { order_id: o.id, link };
  } catch (e) {
    await env.DB.prepare("UPDATE orders SET status='failed' WHERE id=? AND status='pending'").bind(o.id).run();
    console.error(JSON.stringify({ event: 'invoice', error: e.message }));
    if (/AMOUNT|PRICE|INVOICE/i.test(e.message.replace('createInvoiceLink', '')) && o.product.credit) throw fail('amount_refused', 400); // у Telegram своя межа на один рахунок
    throw fail('telegram_unavailable', 502);
  }
}
export async function createTon(env, user, b) {
  if (!live(env)) throw fail('payments_disabled', 403);
  if (!await topupOpen(env)) throw fail('payments_closed', 403);
  const receiver = rawAddress(env.RECEIVER_WALLET), testnet = env.TON_NETWORK !== 'mainnet';
  if (!receiver) throw fail('ton_not_configured', 503);
  const o = await createOrder(env.DB, user, b.item_id, 'TON');
  return { order_id: o.id, address: walletAddress(receiver, testnet), amount: o.amount, payload: commentBoc(o.id), network: testnet ? '-3' : '-239' };
}
const mine = async (env, user, id) => {
  const o = await getOrder(env.DB, id);
  if (!o || o.user_id !== user.id) throw fail('order_not_found', 404);
  return o;
};
export const orderStatus = async (env, user, b) => {
  const o = await mine(env, user, b.order_id);
  return { order_id: o.id, status: o.status };
};
export async function verifyTon(env, user, b) {
  const o = await mine(env, user, b.order_id);
  if (o.currency !== 'TON') throw fail('wrong_currency', 400);
  if (o.status !== 'pending') return { order_id: o.id, status: o.status };
  const receiver = rawAddress(env.RECEIVER_WALLET);
  if (!receiver) throw fail('ton_not_configured', 503);
  let tx;
  try { tx = await findPayment(env, o, receiver); } catch (e) {
    console.error(JSON.stringify({ event: 'ton', error: e.message }));
    throw fail('ton_unavailable', 502);
  }
  if (tx) await markPaid(env.DB, o.id, tx);
  return orderStatus(env, user, b);
}

async function sameSecret(a, b) {
  const h = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  return x.reduce((d, v, i) => d | v ^ y[i], 0) === 0;
}
const START = {
  uk: ['Відкривай кейси, збирай подарунки й проходь Пасс.', 'Грати'],
  ru: ['Открывай кейсы, собирай подарки и проходи Пасс.', 'Играть'],
  en: ['Open cases, collect gifts and level up your Pass.', 'Play'],
};
export async function webhook(req, env, origin) {
  if (!live(env)) throw fail('payments_disabled', 403);
  if (!env.BOT_TOKEN || !env.WEBHOOK_SECRET) throw fail('not_configured', 503);
  if (!(await sameSecret(req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', env.WEBHOOK_SECRET))) throw fail('unauthorized', 401);
  const u = await req.json(), q = u.pre_checkout_query, m = u.message, p = m?.successful_payment;
  if (q) {
    const o = await getOrder(env.DB, q.invoice_payload);
    const ok = await topupOpen(env) && !!o && o.status === 'pending' && o.currency === 'XTR' && q.currency === 'XTR' && o.user_id === q.from.id
      && String(q.total_amount) === o.amount && !(once(o.item_id) && await owned(env.DB, o.user_id, o.item_id));
    await bot(env, 'answerPreCheckoutQuery', { pre_checkout_query_id: q.id, ok, ...(!ok && { error_message: 'Рахунок уже не дійсний. Створіть новий у застосунку.' }) });
  } else if (p) {
    const o = await getOrder(env.DB, p.invoice_payload), tx = p.telegram_payment_charge_id;
    if (o && o.currency === 'XTR' && p.currency === 'XTR' && String(p.total_amount) === o.amount && o.user_id === m.from.id) {
      if (!(await markPaid(env.DB, o.id, tx))) await refund(env, o, tx);
    } else console.error(JSON.stringify({ event: 'check_manually', id: p.invoice_payload, tx }));
  } else if (m?.refunded_payment) {
    await env.DB.prepare("UPDATE orders SET status='failed' WHERE tx_hash=? AND currency='XTR'").bind(m.refunded_payment.telegram_payment_charge_id).run();
  } else if (/^\/start\b/.test(m?.text || '') && m.chat.type === 'private') {
    await refer(env.DB, m.from.id, m.text.split(/\s+/)[1]);
    const [text, play] = START[m.from.language_code?.slice(0, 2)] || START.en;
    await bot(env, 'sendMessage', { chat_id: m.chat.id, text, reply_markup: { inline_keyboard: [[{ text: play, web_app: { url: origin + '/' } }]] } })
      .catch(e => console.error(JSON.stringify({ event: 'reply', error: e.message })));
     } else if (/^\/(paysupport|support|terms)\b/.test(m?.text || '')) {
    await bot(env, 'sendMessage', { chat_id: m.chat.id, text: m.text.startsWith('/terms')
      ? 'DROPI1X, 18+. Соглашение, правила и политика конфиденциальности: откройте игру, внизу страницы нажмите «Документы».'
      : 'DROPI1X. Поддержка, вопросы по оплате и выводу: @dropi1xsupport_bot' })
      .catch(e => console.error(JSON.stringify({ event: 'reply', error: e.message }))); // інакше Telegram повторюватиме запит
  }
  return { ok: true };
}
