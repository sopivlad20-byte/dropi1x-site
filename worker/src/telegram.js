// Перевірка підпису Telegram initData. Пароль не потрібен: дані підписує сам Telegram.
const enc = new TextEncoder();
const hmac = (raw, usage) => crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);

export async function verifyInitData(initData, token, now = Math.floor(Date.now() / 1000), maxAge = 86400) {
  if (!token || !initData || initData.length > 8192) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash') || '';
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  p.delete('hash');
  const text = [...p].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = await crypto.subtle.sign('HMAC', await hmac(enc.encode('WebAppData'), 'sign'), enc.encode(token));
  const sig = Uint8Array.from(hash.match(/../g), h => parseInt(h, 16));
  if (!(await crypto.subtle.verify('HMAC', await hmac(secret, 'verify'), sig, enc.encode(text)))) return null;
  const age = now - Number(p.get('auth_date'));
  if (!(age <= maxAge && age >= -300)) return null;
  try {
    const u = JSON.parse(p.get('user'));
    return Number.isSafeInteger(u.id) && u.id > 0 ? { id: u.id, name: String(u.first_name || '').slice(0, 32), start: (p.get('start_param') || '').slice(0, 64) } : null;
  } catch { return null; }
}
