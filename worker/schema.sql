-- amount: для XTR ціле число зірок, для TON сума в нанотонах (1 TON = 1000000000).
-- tx_hash: telegram_payment_charge_id для зірок або хеш транзакції TON.
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  amount TEXT NOT NULL,
  currency TEXT NOT NULL CHECK(currency IN ('XTR','TON')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','failed')),
  tx_hash TEXT UNIQUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, created_at);
-- Звичайний товар гравець купує лише раз; поповнень (topup_...) може бути багато.
CREATE UNIQUE INDEX IF NOT EXISTS orders_one_paid ON orders(user_id, item_id) WHERE status='paid' AND substr(item_id,1,6)<>'topup_';
-- Заявки на вивід. Сума списана з балансу, поки заявка не rejected.
-- pending: чекає рішення; approved: адмін підписує переказ; paid: переказ знайдено в мережі; rejected: зірки повернуто.
CREATE TABLE IF NOT EXISTS withdrawals(
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  stars INTEGER NOT NULL CHECK(stars>0),
  nano TEXT NOT NULL,
  address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','paid','rejected')),
  tx_hash TEXT UNIQUE,
  admin_id INTEGER,
  decided_at INTEGER,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS withdrawals_user ON withdrawals(user_id, created_at);
CREATE INDEX IF NOT EXISTS withdrawals_status ON withdrawals(status, created_at);
-- Хто кого запросив (назавжди, лише для нового гравця).
CREATE TABLE IF NOT EXISTS referrals(user_id INTEGER PRIMARY KEY, referrer_id INTEGER NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, CHECK(user_id<>referrer_id));
CREATE INDEX IF NOT EXISTS referrals_by ON referrals(referrer_id);
-- Покупки з балансу. UNIQUE: той самий товар двічі не спишеться.
CREATE TABLE IF NOT EXISTS spends(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, item TEXT NOT NULL, stars INTEGER NOT NULL CHECK(stars>0), created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id, item));
-- Виграші для стрічки LIVE (демо-предмети).
CREATE TABLE IF NOT EXISTS wins(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, item TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS wins_user ON wins(user_id, at);
CREATE INDEX IF NOT EXISTS players_seen ON players(seen_at);
-- Каса гравця. real: зміна справжнього балансу від ігор (може бути відʼємною: поповнення рахуються окремо, див. BALANCE у ledger.js).
-- bonus: зірки з безкоштовних подарунків. Ними можна грати, вивести не можна.
CREATE TABLE IF NOT EXISTS purse(
  user_id INTEGER PRIMARY KEY,
  real INTEGER NOT NULL DEFAULT 0,
  bonus INTEGER NOT NULL DEFAULT 0 CHECK(bonus>=0),
  daily_at INTEGER NOT NULL DEFAULT 0,
  daily_n TEXT,
  friend_used INTEGER NOT NULL DEFAULT 0,
  friend_n TEXT,
  arena TEXT
);
-- Кожна ставка. real+bonus: що списано; payout: що нараховано; state: хід гри, секретну частину гравцю не показуємо до кінця.
CREATE TABLE IF NOT EXISTS rounds(
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  game TEXT NOT NULL,
  real INTEGER NOT NULL CHECK(real>=0),
  bonus INTEGER NOT NULL CHECK(bonus>=0),
  payout INTEGER NOT NULL DEFAULT 0 CHECK(payout>=0),
  status TEXT NOT NULL CHECK(status IN ('open','done')),
  state TEXT NOT NULL,
  ver INTEGER NOT NULL DEFAULT 0,
  nonce TEXT,
  add_real INTEGER NOT NULL DEFAULT 0,
  add_bonus INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rounds_user ON rounds(user_id, at);
-- Одночасно лише одна незавершена гра кожного виду.
CREATE UNIQUE INDEX IF NOT EXISTS rounds_open ON rounds(user_id, game) WHERE status='open';
-- Подарунки. gone: коли й у якій операції подарунок продано або використано.
CREATE TABLE IF NOT EXISTS gifts(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  item TEXT NOT NULL,
  price INTEGER NOT NULL CHECK(price>0),
  bonus INTEGER NOT NULL DEFAULT 0 CHECK(bonus IN (0,1)),
  src TEXT NOT NULL,
  gone TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS gifts_user ON gifts(user_id) WHERE gone IS NULL;
CREATE INDEX IF NOT EXISTS gifts_gone ON gifts(gone) WHERE gone IS NOT NULL;
CREATE INDEX IF NOT EXISTS gifts_src ON gifts(src);
-- Перемикач поповнень. Рядка немає або v<>'on': поповнення закриті, ігри йдуть лише на безкоштовні (бонусні) зірки.
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL);
-- Коли гравцю востаннє дали безкоштовні зірки.
ALTER TABLE purse ADD COLUMN free_at INTEGER NOT NULL DEFAULT 0;
-- Пас гравця. Сезон триває 30 днів; покупка VIP продовжує його до 30 днів від покупки й зберігає пройдені рівні.
CREATE TABLE IF NOT EXISTS pass(
  user_id INTEGER PRIMARY KEY,
  season INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0 CHECK(xp BETWEEN 0 AND 500),
  vip INTEGER NOT NULL DEFAULT 0 CHECK(vip IN (0,1)),
  ends INTEGER NOT NULL
);
-- Виконані завдання дня й забрані нагороди. Ключі не дають зарахувати те саме двічі.
CREATE TABLE IF NOT EXISTS pass_tasks(user_id INTEGER NOT NULL, day INTEGER NOT NULL, i INTEGER NOT NULL, nonce TEXT NOT NULL, PRIMARY KEY(user_id, day, i));
CREATE TABLE IF NOT EXISTS pass_claims(user_id INTEGER NOT NULL, season INTEGER NOT NULL, k TEXT NOT NULL CHECK(k IN ('f','v')), i INTEGER NOT NULL, nonce TEXT NOT NULL, PRIMARY KEY(user_id, season, k, i));
CREATE INDEX IF NOT EXISTS pass_claims_nonce ON pass_claims(nonce);
-- Безкоштовні відкриття кейсів. bonus=0: подарунок з кейса можна вивести.
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, box TEXT NOT NULL, bonus INTEGER NOT NULL CHECK(bonus IN (0,1)), used TEXT);
CREATE INDEX IF NOT EXISTS tickets_user ON tickets(user_id) WHERE used IS NULL;
CREATE INDEX IF NOT EXISTS tickets_used ON tickets(used) WHERE used IS NOT NULL;
-- Чесна гра. server відкриваємо гравцю лише після зміни (seed_log); до того він бачить hash = SHA-256(server) і hash наступного сида.
CREATE TABLE IF NOT EXISTS seeds(user_id INTEGER PRIMARY KEY, server TEXT NOT NULL, hash TEXT NOT NULL, next TEXT NOT NULL, next_hash TEXT NOT NULL, client TEXT NOT NULL, nonce INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS seed_log(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, hash TEXT NOT NULL UNIQUE, server TEXT NOT NULL, client TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS seed_log_user ON seed_log(user_id);
-- {h: хеш сида сервера, c: сид клієнта, n: номер ставки}
ALTER TABLE rounds ADD COLUMN fair TEXT;
-- Спільна ракета: один раунд на всіх. Час у мілісекундах. server і cr гравцям не показуємо до ends, до того видно лише hash.
CREATE TABLE IF NOT EXISTS flights(id INTEGER PRIMARY KEY, server TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, cr REAL NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL);
-- У якому спільному раунді зроблено ставку.
ALTER TABLE rounds ADD COLUMN flight INTEGER;
CREATE INDEX IF NOT EXISTS rounds_flight ON rounds(flight) WHERE flight IS NOT NULL;
-- Коли платіж зараховано (секунди): за цим рахуємо участь у розіграшах.
ALTER TABLE orders ADD COLUMN paid_at INTEGER;
-- Розіграші. seed відкриваємо після розіграшу, до того видно лише hash.
CREATE TABLE IF NOT EXISTS raffles(k TEXT NOT NULL CHECK(k IN ('h','d','w')), starts INTEGER NOT NULL, ends INTEGER NOT NULL, item TEXT NOT NULL, seed TEXT NOT NULL, hash TEXT NOT NULL, drawn TEXT, n INTEGER, place INTEGER, winner INTEGER, PRIMARY KEY(k, starts));
CREATE INDEX IF NOT EXISTS raffles_open ON raffles(ends) WHERE drawn IS NULL;
