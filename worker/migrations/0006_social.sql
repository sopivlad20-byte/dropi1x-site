-- Хто кого запросив (назавжди, лише для нового гравця).
CREATE TABLE IF NOT EXISTS referrals(user_id INTEGER PRIMARY KEY, referrer_id INTEGER NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, CHECK(user_id<>referrer_id));
CREATE INDEX IF NOT EXISTS referrals_by ON referrals(referrer_id);
-- Покупки з балансу. UNIQUE: той самий товар двічі не спишеться.
CREATE TABLE IF NOT EXISTS spends(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, item TEXT NOT NULL, stars INTEGER NOT NULL CHECK(stars>0), created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(user_id, item));
-- Виграші для стрічки LIVE (демо-предмети).
CREATE TABLE IF NOT EXISTS wins(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, item TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS wins_user ON wins(user_id, at);
CREATE INDEX IF NOT EXISTS players_seen ON players(seen_at);
