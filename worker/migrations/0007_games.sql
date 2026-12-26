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
