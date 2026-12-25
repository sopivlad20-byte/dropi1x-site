-- Звичайний товар гравець купує лише раз; поповнень (topup_...) може бути багато.
CREATE UNIQUE INDEX IF NOT EXISTS orders_one_paid ON orders(user_id, item_id) WHERE status='paid' AND substr(item_id,1,6)<>'topup_';
