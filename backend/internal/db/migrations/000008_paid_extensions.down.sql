DROP INDEX payments_one_pending_per_user;
DROP INDEX payments_one_open_per_user;

CREATE UNIQUE INDEX payments_one_open_per_user ON payments (user_id)
    WHERE status IN ('pending', 'approved', 'playing');

ALTER TABLE payments DROP COLUMN extension_turn_id;
