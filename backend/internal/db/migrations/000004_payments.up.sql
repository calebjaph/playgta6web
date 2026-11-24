CREATE TABLE payments (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users (id),
    turn_id uuid,
    minutes int NOT NULL,
    dollars int NOT NULL,
    recipient text NOT NULL,
    status text NOT NULL CHECK (status IN ('pending', 'approved', 'playing', 'used', 'rejected')),
    proof bytea NOT NULL,
    mime text NOT NULL,
    proof_hash bytea NOT NULL,
    reason text,
    reviewed_by uuid REFERENCES users (id),
    created_at timestamptz NOT NULL,
    reviewed_at timestamptz
);

CREATE UNIQUE INDEX payments_one_open_per_user
    ON payments (user_id)
    WHERE status IN ('pending', 'approved', 'playing');

CREATE UNIQUE INDEX payments_proof_once
    ON payments (proof_hash)
    WHERE status <> 'rejected';

CREATE INDEX payments_created_at ON payments (created_at DESC);
