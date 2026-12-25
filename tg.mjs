// Спільне: перевірка підпису Telegram і безпечне порівняння рядків.
import crypto from 'node:crypto';
export const bad = (code, msg) => Object.assign(Error(msg), { http: code });
export const same = (a, b) => {
  const h = x => crypto.createHash('sha256').update(String(x)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
};
export const tgUser = (header, token) => {
  const p = new URLSearchParams((header || '').replace(/^tma /, ''));
  const hash = p.get('hash') || '';
  p.delete('hash');
  const s = [...p].map(([k, v]) => k + '=' + v).sort().join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  if (!same(crypto.createHmac('sha256', key).update(s).digest('hex'), hash)) throw bad(401, 'initData');
  if (Date.now() / 1000 - +p.get('auth_date') > 86400) throw bad(401, 'initData застарів');
  const u = JSON.parse(p.get('user') || '{}');
  if (!Number.isSafeInteger(u.id)) throw bad(401, 'user');
  return u;
};
export const readBody = async (req, max = 1e5) => {
  let s = '';
  for await (const c of req) if ((s += c).length > max) throw bad(413, 'завеликий запит');
  try { return JSON.parse(s || '{}'); } catch { throw bad(400, 'json'); }
};
