-- This fails if orphan turns exist. Re-pair those consoles (or clean the
-- history) before rolling back, because the old schema requires a device.
ALTER TABLE turns DROP CONSTRAINT turns_device_id_fkey;
ALTER TABLE turns ALTER COLUMN device_id SET NOT NULL;
ALTER TABLE turns ADD CONSTRAINT turns_device_id_fkey
    FOREIGN KEY (device_id) REFERENCES devices (id);
