-- One streaming session per claimed turn. The partial unique indexes,
-- not process memory, guarantee a single occupant per console and a
-- single live turn per user.

CREATE TABLE turns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id),
    device_id uuid NOT NULL REFERENCES devices (id),
    duration_min integer NOT NULL,
    status text NOT NULL CHECK (status IN (
        'queued', 'ready', 'connecting', 'active',
        'finished', 'cancelled', 'expired', 'connect_failed',
        'ended_by_admin', 'disconnected_timeout'
    )),
    queued_at timestamptz NOT NULL,
    queue_position integer NOT NULL DEFAULT 0,
    ready_at timestamptz,
    claim_deadline timestamptz,
    connect_deadline timestamptz,
    started_at timestamptz,
    ends_at timestamptz,
    ended_at timestamptz,
    end_reason text,
    extensions integer NOT NULL DEFAULT 0,
    disconnected_at timestamptz,
    warned integer[] NOT NULL DEFAULT '{}',
    session_id uuid
);

CREATE UNIQUE INDEX turns_one_occupant_per_device
    ON turns (device_id)
    WHERE status IN ('ready', 'connecting', 'active');

CREATE UNIQUE INDEX turns_one_live_per_user
    ON turns (user_id)
    WHERE status IN ('queued', 'ready', 'connecting', 'active');

CREATE INDEX turns_device_status_idx ON turns (device_id, status);
CREATE INDEX turns_user_started_idx ON turns (user_id, started_at);

CREATE TABLE sessions (
    id uuid PRIMARY KEY,
    turn_id uuid NOT NULL REFERENCES turns (id),
    user_id uuid NOT NULL REFERENCES users (id),
    state text NOT NULL CHECK (state IN ('connecting', 'streaming', 'ended')),
    created_at timestamptz NOT NULL,
    streaming_at timestamptz,
    ended_at timestamptz,
    end_reason text
);

CREATE UNIQUE INDEX sessions_one_open_per_turn
    ON sessions (turn_id)
    WHERE state IN ('connecting', 'streaming');

CREATE TABLE turn_events (
    id bigserial PRIMARY KEY,
    turn_id uuid NOT NULL REFERENCES turns (id),
    type text NOT NULL,
    at timestamptz NOT NULL,
    meta jsonb NOT NULL DEFAULT '{}'
);

CREATE INDEX turn_events_turn_idx ON turn_events (turn_id, at);
