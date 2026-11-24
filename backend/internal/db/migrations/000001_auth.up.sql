-- Auth, invitations and one-time websocket tickets.
-- Later migrations add consoles and turns. gen_random_uuid() is built into Postgres 16.

CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username text NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL CHECK (role IN ('admin', 'player', 'viewer')),
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_username_lower_idx ON users (lower(username));

-- family_id groups a rotation chain so a reused refresh token can revoke
-- every descendant in one statement. rotated_from is the previous token.
CREATE TABLE refresh_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    family_id uuid NOT NULL,
    token_hash bytea NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    rotated_from uuid REFERENCES refresh_tokens (id),
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

CREATE TABLE invitations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code_hash bytea NOT NULL UNIQUE,
    role text NOT NULL CHECK (role IN ('admin', 'player', 'viewer')),
    created_by uuid NOT NULL REFERENCES users (id),
    used_by uuid REFERENCES users (id),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Single-use tickets for WebSocket upgrades. The plaintext is never stored.
-- session_id is filled in when the ticket is bound to a streaming session
-- (migration 000003 adds the sessions table; the column stays unconstrained
-- here so auth can issue event tickets before a console exists).
CREATE TABLE ws_tickets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash bytea NOT NULL UNIQUE,
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    purpose text NOT NULL CHECK (purpose IN ('events', 'signal')),
    session_id uuid,
    expires_at timestamptz NOT NULL,
    used_at timestamptz
);

CREATE TABLE settings (
    key text PRIMARY KEY,
    value jsonb NOT NULL
);
