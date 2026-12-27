import fs from 'node:fs';
import crypto from 'node:crypto';
import { Miniflare } from 'miniflare';

export const TOKEN = 'test-token-not-real', D = new URL('../', import.meta.url);
export const sign = (user, date = Math.floor(Date.now() / 1000), token = TOKEN) => {
  const p = { auth_date: String(date), query_id: 'q', signature: 's', user: JSON.stringify(user) };
  const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = crypto.createHmac('sha256', key).update(Object.keys(p).sort().map(k => `${k}=${p[k]}`).join('\n')).digest('hex');
  return new URLSearchParams({ ...p, hash }).toString();
};
export const make = async (bindings, outboundService) => {
  const mf = new Miniflare({
    modules: ['index.js', 'telegram.js', 'page.js', 'payments.js', 'ton.js', 'ledger.js', 'admin.js', 'social.js', 'games.js', 'pass.js', 'fair.js', 'raffles.js', 'stats.js', 'catalog.js', 'payments.client.txt'].map(f => ({ type: f.endsWith('.txt') ? 'Text' : 'ESModule', path: '/src/' + f, contents: fs.readFileSync(new URL('src/' + f, D), 'utf8') })),
    modulesRoot: '/src', compatibilityDate: '2026-01-01', d1Databases: ['DB'], bindings, ...(outboundService && { outboundService }),
  });
  const db = await mf.getD1Database('DB');
  for (const f of ['0001_init.sql', '0002_demo_items.sql', '0003_orders.sql', '0004_one_paid.sql', '0005_withdrawals.sql', '0006_social.sql', '0007_games.sql', '0008_topup_switch.sql', '0009_pass.sql', '0010_fair.sql', '0011_flights.sql', '0012_raffles.sql'])
    for (const s of fs.readFileSync(new URL('migrations/' + f, D), 'utf8').split(/;\n/)) if (s.trim()) await db.prepare(s).run();
  await db.prepare("INSERT INTO settings VALUES('topup','on')").run(); // у бойовій базі рядка немає: закрито
  return { mf, db, call: (path, init, body) => mf.dispatchFetch('http://x' + path, { method: 'POST', headers: init ? { Authorization: 'tma ' + init } : {}, body: body && JSON.stringify(body) }) };
};

