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
