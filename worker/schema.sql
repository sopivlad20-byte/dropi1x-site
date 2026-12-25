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
