ALTER TABLE turns ADD COLUMN priority boolean NOT NULL DEFAULT false;

UPDATE turns
SET priority = true
WHERE EXISTS (
    SELECT 1 FROM payments WHERE payments.turn_id = turns.id
);

WITH queue_order AS (
    SELECT id, row_number() OVER (
        PARTITION BY device_id ORDER BY priority DESC, queue_position, queued_at, id
    ) AS position
    FROM turns
    WHERE status = 'queued'
)
UPDATE turns SET queue_position = queue_order.position
FROM queue_order WHERE turns.id = queue_order.id;

CREATE INDEX payments_playing_turn_id ON payments (turn_id) WHERE status = 'playing';
