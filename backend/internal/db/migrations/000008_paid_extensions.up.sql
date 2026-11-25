ALTER TABLE payments ADD COLUMN extension_turn_id uuid REFERENCES turns (id);

DROP INDEX payments_one_open_per_user;
CREATE UNIQUE INDEX payments_one_open_per_user ON payments (user_id)
    WHERE status IN ('pending', 'approved', 'playing')
      AND (extension_turn_id IS NULL OR status <> 'pending');

CREATE UNIQUE INDEX payments_one_pending_per_user ON payments (user_id)
    WHERE status = 'pending';
