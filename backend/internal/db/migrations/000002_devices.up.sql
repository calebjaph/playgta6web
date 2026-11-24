CREATE TABLE devices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    host text NOT NULL,
    status text NOT NULL CHECK (status IN ('off', 'standby', 'on')),
    credentials_encrypted bytea,
    idle_since timestamptz,
    sleep_sent boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX devices_host_idx ON devices (host);
