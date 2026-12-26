// Чесна гра: правила всіх ігор і розрахунок підсумку. Цей самий файл виконує сервер (games.js) і браузер гравця, коли він перевіряє гру.
// Підсумок = HMAC-SHA256(ключ: сид сервера, текст: «сид клієнта:номер ставки:блок»). З кожного блока виходить 4 числа від 0 до 1.
import { PRICE, CASES } from './catalog.js';

const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export const COUNT = 64; // найдовша гра, блекджек, бере 51 число
export async function numbers(server, client, nonce) {
  const key = await crypto.subtle.importKey('raw', enc.encode(server), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), out = [];
  for (let i = 0; i < COUNT / 4; i++) {
    const v = new DataView(await crypto.subtle.sign('HMAC', key, enc.encode(`${client}:${nonce}:${i}`)));
    for (let j = 0; j < 32; j += 8) out.push(((v.getUint32(j) >>> 5) * 2 ** 26 + (v.getUint32(j + 4) >>> 6)) / 2 ** 53);
  }
  return out;
}
// Читає числа по черзі.
export const reader = list => { let i = 0; return () => { if (i >= list.length) throw Error('fair: numbers'); return list[i++]; }; };
// Випадкове число [0;1) з криптографічного генератора: для лобі арени та безкоштовних кейсів, де ставки немає.
export const rnd = () => { const [a, b] = crypto.getRandomValues(new Uint32Array(2)); return ((a >>> 5) * 2 ** 26 + (b >>> 6)) / 2 ** 53; };
export const int = (n, R = rnd) => Math.floor(R() * n);
export const pick = (a, R = rnd) => a[int(a.length, R)];
export const shuffle = (a, R = rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = int(i + 1, R); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/* ---------- правила: ті самі числа, що й у index.html ---------- */
export const MIN = { up: 1, road: 10, rocket: 10, storm: 5, flight: 10, house: 10, mines: 5, bj: 10, plinko: 10, arena: 5 };
export const minesX = (k, n) => { let p = .88; for (let i = 0; i < k; i++) p *= (25 - i) / (25 - n - i); return p; };
export const houseX = n => .88 * 1.5 ** n;
export const ROAD = [.88, .78, .64, .46];
export const roadX = (n, d) => Math.max(1.01, .89 / ROAD[d] ** n);
const PLINKO = [[5, 2, 1.3, 1, .88, .5], [20, 4.5, 1.8, 1.1, .5, .4], [100, 9, 1.8, .7, .3, .2]];
const STORM = [10.5, 5.3, 3, 1.9, 1.4, .9], STORM_W = [.13, .15, .17, .18, .185, .185];
// Імовірності в кейсі: чим дорожчий подарунок, тим рідше, середнє дорівнює 84% ціни.
const odds = Object.fromEntries(Object.entries(CASES).map(([id, { p, it }]) => {
  const t = p ? p * .84 : id === 'day' ? 3.4 : 4.6; let lo = -1, hi = 8, w;
  for (let i = 0; i < 50; i++) { const k = (lo + hi) / 2; w = it.map(x => PRICE[x] ** -k); const S = w.reduce((a, b) => a + b), e = w.reduce((a, b, j) => a + b * PRICE[it[j]], 0) / S; e > t ? lo = k : hi = k; w = w.map(x => x / S); }
  return [id, w];
}));
export const caseOdds = odds;
export const rollCase = (id, R = rnd) => { let r = R(); const { it } = CASES[id], w = odds[id]; for (let i = 0; i < it.length; i++) if ((r -= w[i]) < 0) return it[i]; return it[0]; };
export const SHOP = Object.keys(PRICE).filter(i => !/^x\d$/.test(i)); // x1…x5 лише у VIP-пасі
export const chance = (v, to) => v > 0 && PRICE[to] > v ? Math.min(.8, v / PRICE[to] * .84) : 0;
export const mergeOf = prices => {
  const v = prices.reduce((a, b) => a + b, 0) * .85, P = SHOP.map(i => ({ i, p: PRICE[i] })), l = P.filter(x => x.p <= v).slice(-4)[0] || P[0], h = P.filter(x => x.p > v * 1.25)[0] || P.at(-1);
  return { l: l.i, h: h.i, p: Math.max(.02, Math.min(.97, (v - l.p) / (h.p - l.p || 1))) };
};
export const stormRoll = (R = rnd) => {
  const g = Array.from({ length: 30 }, () => { let r = R(); for (let i = 0; i < 6; i++) if ((r -= STORM_W[i]) < 0) return i; return 5; });
  let w = 0; const hit = [];
  STORM.forEach((x, i) => { const n = g.filter(y => y === i).length; if (n >= 10) { hit.push(i); w += x * (n >= 14 ? 4 : n >= 12 ? 2 : 1); } });
  const u = R(), l = w && u < .22 ? u < .004 ? 100 : u < .02 ? 25 : u < .07 ? 8 : 3 : 1;
  return { g, hit, w, l };
};
export const flightRoll = (R = rnd) => {
  let m = 1; const ev = [];
  for (let i = 0; i < 7; i++) {
    const r = R();
    if (r < .34) { const a = pick([.2, .3, .5, 1], R); m += a; ev.push(['+' + String(a).replace('.', ','), 1]); }
    else if (r < .43) { const k = r < .4 ? 2 : r < .425 ? 3 : 5; m *= k; ev.push(['×' + k, 1]); }
    else if (r < .68) { m /= 2; ev.push(['½', 0]); } else ev.push(['', 2]);
  }
  return { ev, m, ok: R() < .37 };
};
export const plinkoRoll = (mode, R = rnd) => { const path = Array.from({ length: 10 }, () => int(2, R)), k = path.reduce((a, b) => a + b, 0); return { path, k, x: PLINKO[mode][Math.min(k, 10 - k)] }; };
export const crash = (R = rnd) => Math.min(500, Math.max(1, Math.floor(89 / (1 - R())) / 100));
export const pts = h => { let t = 0, a = 0; for (const c of h) t += c[0] === 'A' ? (a++, 11) : 'TJQK'.includes(c[0]) ? 10 : +c[0]; while (t > 21 && a--) t -= 10; return t; };
export const deck = (R = rnd) => shuffle([...'♠♥♣♦'].flatMap(c => [...'A23456789TJQK'].map(r => r + c)), R);
export const bjEnd = s => { // дилер добирає до 17, далі порівнюємо
  const p = pts(s.p), nat = p === 21 && s.p.length === 2;
  if (p <= 21 && !nat) while (pts(s.d) < 17) s.d.push(s.k.pop());
  const d = pts(s.d), dn = d === 21 && s.d.length === 2;
  return p > 21 ? 0 : nat && !dn ? 2.2 : nat ? 0 : d > 21 || p > d ? 2 : 0;
};
export const bjTest = { deck, pts, bjEnd };

/* ---------- підсумок гри: чиста функція від параметрів ставки та чисел ---------- */
export const RESULT = {
  case: ({ c, n }, R) => ({ items: Array.from({ length: n }, () => rollCase(c, R)) }),
  up: ({ p }, R) => { const roll = R(); return { roll, ok: roll < p }; },
  merge: ({ p, l, h }, R) => { const roll = R(); return { roll, item: roll < p ? h : l }; },
  plinko: ({ mode }, R) => plinkoRoll(mode, R),
  storm: (_, R) => stormRoll(R),
  flight: (_, R) => flightRoll(R),
  // Точка на полі. win === l.length: гравець.
  arena: ({ l, bet }, R) => { const roll = R(); let r = roll * l.reduce((a, x) => a + x.b, bet), win = l.length; for (let i = 0; i < l.length; i++) if ((r -= l[i].b) < 0) { win = i; break; } return { roll, win }; },
  mines: ({ n }, R) => ({ m: shuffle([...Array(25).keys()], R).slice(0, n) }),
  house: (_, R) => ({ g: Array.from({ length: 6 }, () => int(3, R)) }),
  road: ({ d }, R) => ({ go: Array.from({ length: 12 }, () => R() < ROAD[d]) }),
  bj: (_, R) => ({ k: deck(R) }),
  rocket: (_, R) => ({ cr: crash(R) }),
};
// Параметри й підсумок завершеної гри з її запису: те, що порівнює перевірка.
export const proof = (game, s, bet) => {
  const P = { case: () => [{ c: s.c, n: s.items.length }, { items: s.items }], up: () => [{ p: s.p, to: s.to, v: s.v }, { roll: s.roll, ok: s.ok }], merge: () => [{ p: s.p, l: s.l, h: s.h }, { roll: s.roll, item: s.item }],
    plinko: () => [{ mode: s.mode }, { path: s.path, k: s.k, x: s.x }], storm: () => [{}, { g: s.g, hit: s.hit, w: s.w, l: s.l }], flight: () => [{}, { ev: s.ev, m: s.m, ok: s.ok }],
    arena: () => [{ l: s.l, bet }, { roll: s.roll, win: s.win }], mines: () => [{ n: s.n }, { m: s.m }], house: () => [{}, { g: s.g }], road: () => [{ d: s.d }, { go: s.go }],
    bj: () => [{}, { k: [...s.k, ...[s.p[0], s.p[1], s.d[0], s.d[1], ...s.p.slice(2), ...s.d.slice(2)].reverse()] }], rocket: () => [{}, { cr: s.cr }] }[game]();
  return { p: P[0], r: P[1] };
};
export const replay = async (game, p, server, client, nonce) => RESULT[game](p, reader(await numbers(server, client, nonce)));
