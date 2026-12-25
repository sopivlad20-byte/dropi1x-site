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
