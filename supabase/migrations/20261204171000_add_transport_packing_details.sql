ALTER TABLE public.artwork_transports
  ADD COLUMN has_crate boolean NOT NULL DEFAULT false,
  ADD COLUMN crate_dimensions text,
  ADD COLUMN is_framed boolean NOT NULL DEFAULT false,
  ADD COLUMN framed_dimensions text;
