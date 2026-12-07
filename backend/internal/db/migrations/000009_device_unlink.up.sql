-- Forgetting a console must not be blocked by its session history. Keep the
-- turns for payments and stats, but let the device reference go when the
-- console row is deleted.
ALTER TABLE turns ALTER COLUMN device_id DROP NOT NULL;
ALTER TABLE turns DROP CONSTRAINT turns_device_id_fkey;
ALTER TABLE turns ADD CONSTRAINT turns_device_id_fkey
    FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE SET NULL;
