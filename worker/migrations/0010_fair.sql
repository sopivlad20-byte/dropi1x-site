-- Чесна гра. server відкриваємо гравцю лише після зміни (seed_log); до того він бачить hash = SHA-256(server) і hash наступного сида.
CREATE TABLE IF NOT EXISTS seeds(user_id INTEGER PRIMARY KEY, server TEXT NOT NULL, hash TEXT NOT NULL, next TEXT NOT NULL, next_hash TEXT NOT NULL, client TEXT NOT NULL, nonce INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS seed_log(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, hash TEXT NOT NULL UNIQUE, server TEXT NOT NULL, client TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS seed_log_user ON seed_log(user_id);
-- {h: хеш сида сервера, c: сид клієнта, n: номер ставки}
ALTER TABLE rounds ADD COLUMN fair TEXT;
