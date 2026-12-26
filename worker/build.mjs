// Збирає public/ для Worker: основна гра з кореня репозиторію плюс власний config.js.
// Сайт на GitHub Pages це не змінює: там лишається свій config.js без гаманця.
import fs from 'node:fs';
const root = new URL('../', import.meta.url), out = new URL('public/', import.meta.url);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of ['index.html', 'pay.js', 'play.js', 'wallet.js', 'logo.png', 'c', 'g', 'i']) fs.cpSync(new URL(f, root), new URL(f, out), { recursive: true });
// Той самий розрахунок, що й на сервері: гравець перевіряє гру у своєму браузері.
for (const f of ['fair.js', 'catalog.js']) fs.cpSync(new URL('src/' + f, import.meta.url), new URL(f, out));
fs.writeFileSync(new URL('config.js', out), 'window.DROPI = { server: false, start: 0, wallet: true };\nwindow.DROPI_PAY = { demo: false };\n');
fs.writeFileSync(new URL('_headers', out), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Robots-Tag: noindex
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://telegram.org https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https: data:; img-src 'self' https: data:; connect-src 'self' https:; base-uri 'none'; form-action 'none'; frame-ancestors https://web.telegram.org https://*.telegram.org
`);
