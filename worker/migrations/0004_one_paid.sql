-- Один товар гравець може купити лише раз: другий оплачений рахунок не зарахується.
CREATE UNIQUE INDEX IF NOT EXISTS orders_one_paid ON orders(user_id, item_id) WHERE status='paid';
