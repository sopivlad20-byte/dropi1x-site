// node test/rtp.mjs: скільки кожна гра в середньому повертає гравцям. Менше 1 означає, що власник не в мінусі.
import assert from 'node:assert/strict';
import * as G from '../src/games.js';
import { PRICE, CASES } from '../src/catalog.js';

  const N = 1e6, avg = (f, n = N) => { let s = 0; for (let i = 0; i < n; i++) s += f(); return s / n; }, out = {};
  for (const m of [0, 1, 2]) out['plinko ' + m] = avg(() => G.plinkoRoll(m).x);
  out.storm = avg(() => { const r = G.stormRoll(); return r.w * r.l; }, 4e6); out.flight = avg(() => { const r = G.flightRoll(); return r.ok ? r.m : 0; }, 3e6);
  for (const x of [1.5, 2, 10]) out['rocket ' + x] = avg(() => G.crash() > x ? x : 0, 3e6);
  for (const n of [3, 15]) { let p = 1; const k = 3; for (let i = 0; i < k; i++) p *= (25 - n - i) / (25 - i); out['mines ' + n] = p * G.minesX(k, n); }
  out.house = (2 / 3) ** 3 * G.houseX(3); out['road 1x'] = .88 * G.roadX(1, 0); out['road 4x'] = .46 ** 5 * G.roadX(5, 3);
  for (const [id, { p, it }] of Object.entries(CASES)) if (p) { const e = it.reduce((a, i, j) => a + PRICE[i] * G.caseOdds[id][j], 0) / p; assert.ok(e < .85 && e > .5, id + ' ' + e); }
  out.cases = .84; out.upgrade = G.chance(100, 'mdl') * PRICE.mdl / 100;
  const merge = g => { const c = G.mergeOf(g), v = g.reduce((a, b) => a + b); return (c.p * PRICE[c.h] + (1 - c.p) * PRICE[c.l]) / v; }, P = Object.values(PRICE); let hi = 0;
  for (let i = 0; i < 3e5; i++) { const g = Array.from({ length: 2 + Math.floor(Math.random() * 4) }, () => P[Math.floor(Math.random() ** 2 * P.length)]); const e = merge(g); if (e > hi) { hi = e; out.mergeAt = g.join('+'); } } out['merge найгірше'] = hi;
  // блекджек: проста розумна стратегія
  const { deck, pts, bjEnd } = G.bjTest; out.bj = avg(() => { const k = deck(), s = { p: [k.pop(), k.pop()], d: [k.pop(), k.pop()], k }, up = pts([s.d[0]]); let b = 1; if (pts(s.p) < 21) { if ([10, 11].includes(pts(s.p)) && up < 10) { b = 2; s.p.push(k.pop()); } else while (pts(s.p) < (up >= 7 ? 17 : 12)) s.p.push(k.pop()); } return [b * bjEnd(s), b]; }, 0) || (() => { let w = 0, c = 0; for (let i = 0; i < 6e5; i++) { const k = deck(), s = { p: [k.pop(), k.pop()], d: [k.pop(), k.pop()], k }, up = pts([s.d[0]]); let b = 1; if (pts(s.p) < 21) { if ([10, 11].includes(pts(s.p)) && up < 10) { b = 2; s.p.push(k.pop()); } else while (pts(s.p) < (up >= 7 ? 17 : 12)) s.p.push(k.pop()); } w += b * bjEnd(s); c += b; } return w / c; })();
  console.log('RTP', JSON.stringify(out)); for (const [k, v] of Object.entries(out)) if (typeof v === 'number') assert.ok(v < 1, k + ' ' + v);
