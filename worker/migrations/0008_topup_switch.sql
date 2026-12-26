-- Перемикач поповнень. Рядка немає або v<>'on': поповнення закриті, ігри йдуть лише на безкоштовні (бонусні) зірки.
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT NOT NULL);
-- Коли гравцю востаннє дали безкоштовні зірки.
ALTER TABLE purse ADD COLUMN free_at INTEGER NOT NULL DEFAULT 0;
