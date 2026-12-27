-- Коли платіж зараховано (секунди): за цим рахуємо участь у розіграшах.
ALTER TABLE orders ADD COLUMN paid_at INTEGER;
-- Розіграші. seed відкриваємо після розіграшу, до того видно лише hash.
CREATE TABLE IF NOT EXISTS raffles(k TEXT NOT NULL CHECK(k IN ('h','d','w')), starts INTEGER NOT NULL, ends INTEGER NOT NULL, item TEXT NOT NULL, seed TEXT NOT NULL, hash TEXT NOT NULL, drawn TEXT, n INTEGER, place INTEGER, winner INTEGER, PRIMARY KEY(k, starts));
CREATE INDEX IF NOT EXISTS raffles_open ON raffles(ends) WHERE drawn IS NULL;
