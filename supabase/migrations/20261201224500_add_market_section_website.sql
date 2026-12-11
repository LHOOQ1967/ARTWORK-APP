-- Website link for market sections (used primarily by art fairs).
ALTER TABLE public.market_sections
  ADD COLUMN website_url text;
