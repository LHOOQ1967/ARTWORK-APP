ALTER TABLE public.market_sections
  ADD COLUMN importance smallint NOT NULL DEFAULT 1
  CHECK (importance BETWEEN 1 AND 5);
