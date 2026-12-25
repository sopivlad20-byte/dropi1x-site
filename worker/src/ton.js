// Адреси, коментар і пошук переказу в мережі TON. Без сторонніх бібліотек.
const b64 = bytes => btoa(String.fromCharCode(...bytes));
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const crc16 = bytes => {
  let c = 0;
  for (const b of bytes) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? c << 1 ^ 0x1021 : c << 1) & 0xffff; }
  return c;
};

// Будь-який запис адреси (EQ…, UQ…, 0:…) → '0:hex' або null.
export function rawAddress(s) {
  s = String(s || '').trim();
  if (/^(0|-1):[0-9a-fA-F]{64}$/.test(s)) return s.toLowerCase();
  if (!/^[\w+/-]{48}$/.test(s)) return null;
  const b = unb64(s);
  if (crc16(b.subarray(0, 34)) !== (b[34] << 8 | b[35])) return null;
  return (b[1] === 255 ? -1 : b[1]) + ':' + [...b.subarray(2, 34)].map(x => x.toString(16).padStart(2, '0')).join('');
}
export function walletAddress(raw, testnet) {
  const [wc, hex] = raw.split(':'), b = new Uint8Array(36);
  b[0] = 0x51 | (testnet ? 0x80 : 0); b[1] = Number(wc) & 255;
  b.set(hex.match(/../g).map(h => parseInt(h, 16)), 2);
  const c = crc16(b.subarray(0, 34)); b[34] = c >> 8; b[35] = c & 255;
  return b64(b).replace(/\+/g, '-').replace(/\//g, '_');
}
// Текстовий коментар у форматі BOC, одна комірка (до 123 символів ASCII).
export function commentBoc(text) {
  const d = [0, 0, 0, 0, ...new TextEncoder().encode(text)];
  if (d.length > 127) throw Error('comment');
  return b64([0xb5, 0xee, 0x9c, 0x72, 1, 1, 1, 1, 0, d.length + 2, 0, 0, d.length * 2, ...d]);
}

const comment = m => {
  if (m.message) return m.message;
  try { return m.msg_data?.['@type'] === 'msg.dataText' ? atob(m.msg_data.text) : ''; } catch { return ''; }
};
// Повертає хеш переказу з потрібним отримувачем, сумою й коментарем або null.
export async function findPayment(env, order, receiver) {
  const host = env.TON_NETWORK === 'mainnet' ? 'https://toncenter.com' : 'https://testnet.toncenter.com';
  let next = '';
  for (let page = 0; page < 5; page++) {
    const r = await fetch(`${host}/api/v2/getTransactions?address=${encodeURIComponent(receiver)}&limit=100${next}`, {
      headers: env.TON_API_KEY ? { 'X-API-Key': env.TON_API_KEY } : {}, signal: AbortSignal.timeout(8000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok || !Array.isArray(j.result)) throw Error('toncenter ' + r.status);
    for (const t of j.result) {
      const m = t.in_msg;
      // source порожній у зовнішніх повідомлень; out_msgs є, якщо кошти повернулися
      if (m?.source && !t.out_msgs?.length && t.utime >= order.created - 60 && comment(m) === order.id
        && rawAddress(m.destination) === receiver && BigInt(m.value) >= BigInt(order.amount)) return t.transaction_id.hash;
    }
    const last = j.result.at(-1);
    if (j.result.length < 100 || last.utime < order.created - 60) return null;
    next = `&lt=${last.transaction_id.lt}&hash=${encodeURIComponent(last.transaction_id.hash)}`;
  }
  throw Error('забагато транзакцій, перевірено не всі'); // «не знайдено» тут було б неправдою
}
