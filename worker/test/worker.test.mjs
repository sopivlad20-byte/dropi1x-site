import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { Miniflare } from 'miniflare';

const TOKEN = 'test-token-not-real', D = new URL('../', import.meta.url);
const sign = (user, date = Math.floor(Date.now() / 1000), token = TOKEN) => {
  const p = { auth_date: String(date), query_id: 'q', signature: 's', user: JSON.stringify(user) };
  const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = crypto.createHmac('sha256', key).update(Object.keys(p).sort().map(k => `${k}=${p[k]}`).join('\n')).digest('hex');
  return new URLSearchParams({ ...p, hash }).toString();
};
const make = async bindings => {
  const mf = new Miniflare({
    modules: ['index.js', 'telegram.js', 'page.js'].map(f => ({ type: 'ESModule', path: '/src/' + f, contents: fs.readFileSync(new URL('src/' + f, D), 'utf8') })),
    modulesRoot: '/src', compatibilityDate: '2026-01-01', d1Databases: ['DB'], bindings,
  });
  const db = await mf.getD1Database('DB');
  for (const f of ['0001_init.sql', '0002_demo_items.sql'])
    for (const s of fs.readFileSync(new URL('migrations/' + f, D), 'utf8').split(/;\n/)) if (s.trim()) await db.prepare(s).run();
  return { mf, db, call: (path, init) => mf.dispatchFetch('http://x' + path, { method: 'POST', headers: init ? { Authorization: 'tma ' + init } : {} }) };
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
  assert.equal((await (await a.mf.dispatchFetch('http://x/health')).json()).items, 12);
});
