// Збирає src/catalog.js з index.html: ціни подарунків і вміст кейсів мають одне джерело.
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const items = /const I=`([^`]+)`/.exec(html)[1].split('\n').map(l => l.split('|'));
const cases = /const K=`([^`]+)`/.exec(html)[1].split('\n').map(l => l.split('|'));
export const text = `// Створено catalog.mjs з index.html. Вручну не змінювати: node catalog.mjs
export const PRICE = ${JSON.stringify(Object.fromEntries(items.map(([id, , p]) => [id, +p])))};
export const CASES = ${JSON.stringify(Object.fromEntries(cases.map(([id, , p, , , it]) => [id, { p: +p, it: it.split(' ') }])))};
`;
if (process.argv[1]?.endsWith('catalog.mjs')) fs.writeFileSync(new URL('src/catalog.js', import.meta.url), text);
