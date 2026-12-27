-- Спільна ракета: один раунд на всіх. Час у мілісекундах. server і cr гравцям не показуємо до ends, до того видно лише hash.
CREATE TABLE IF NOT EXISTS flights(id INTEGER PRIMARY KEY, server TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, cr REAL NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL);
-- У якому спільному раунді зроблено ставку.
ALTER TABLE rounds ADD COLUMN flight INTEGER;
CREATE INDEX IF NOT EXISTS rounds_flight ON rounds(flight) WHERE flight IS NOT NULL;
