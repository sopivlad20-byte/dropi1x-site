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
