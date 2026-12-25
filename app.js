// Точка входу для хостингів, які запускають app.js (cPanel, Plesk).
import('./server.mjs').catch(e => { console.error(e); process.exit(1); });
