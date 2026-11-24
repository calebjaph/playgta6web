ALTER TABLE payments
    ADD COLUMN method text NOT NULL DEFAULT 'yappy';

ALTER TABLE payments
    ADD CONSTRAINT payments_method_check CHECK (method IN ('yappy', 'bank'));
