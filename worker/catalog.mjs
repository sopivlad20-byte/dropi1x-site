// Збирає src/catalog.js з index.html: ціни подарунків і вміст кейсів мають одне джерело.
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const items = /const I=`([^`]+)`/.exec(html)[1].split('\n').map(l => l.split('|'));
const cases = /const K=`([^`]+)`/.exec(html)[1].split('\n').map(l => l.split('|'));
// Доріжки паса й завдання дня беремо з того самого коду, що й на екрані.
const line = name => { const i = html.indexOf('\nconst ' + name) + 1; return html.slice(i, html.indexOf('\n', i)); }, stub = l => Object.fromEntries(l.map(([id, , p]) => [id, { p: +p }]));
const lanes = Function('C', 'IT', line('VCS=') + '\n' + line('VR=') + '\nreturn [FR, VR].map(a => a.slice(1).map(r => r.c ? "c:" + r.c : "i:" + r.i));')(stub(cases), stub(items));
const tasks = /const PTASK=`([^`]+)`/.exec(html)[1].split('\n').map(l => l.split('|')).map(l => [l[0], l[4].split(' ').map(Number)]);
export const text = `// Створено catalog.mjs з index.html. Вручну не змінювати: node catalog.mjs
export const PRICE = ${JSON.stringify(Object.fromEntries(items.map(([id, , p]) => [id, +p])))};
export const CASES = ${JSON.stringify(Object.fromEntries(cases.map(([id, , p, , , it]) => [id, { p: +p, it: it.split(' ') }])))};
export const PASS = ${JSON.stringify({ f: lanes[0], v: lanes[1], tasks })};
`;
if (process.argv[1]?.endsWith('catalog.mjs')) fs.writeFileSync(new URL('src/catalog.js', import.meta.url), text);
