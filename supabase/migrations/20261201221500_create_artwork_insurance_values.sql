CREATE TABLE public.artwork_insurance_values (
  id             uuid                     DEFAULT gen_random_uuid() NOT NULL,
  artwork_id     uuid                     NOT NULL,
  insurance_date date                     NOT NULL,
  amount         numeric(14,2)            NOT NULL,
  currency       text                     DEFAULT 'EUR'::text NOT NULL,
  created_by     uuid,
  created_at     timestamp with time zone DEFAULT now() NOT NULL,
  updated_at     timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT artwork_insurance_values_pkey PRIMARY KEY (id),
  CONSTRAINT artwork_insurance_values_artwork_id_fkey
    FOREIGN KEY (artwork_id) REFERENCES public.artworks(id) ON DELETE CASCADE,
  CONSTRAINT artwork_insurance_values_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT artwork_insurance_values_amount_check CHECK (amount >= 0),
  CONSTRAINT artwork_insurance_values_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT artwork_insurance_values_artwork_date_key
    UNIQUE (artwork_id, insurance_date)
);

ALTER TABLE public.artwork_insurance_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.artwork_insurance_values FORCE ROW LEVEL SECURITY;

CREATE INDEX artwork_insurance_values_artwork_date_idx
  ON public.artwork_insurance_values (artwork_id, insurance_date DESC);

CREATE TRIGGER set_artwork_insurance_values_updated_at
  BEFORE UPDATE ON public.artwork_insurance_values
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

GRANT ALL ON public.artwork_insurance_values TO authenticated;
GRANT ALL ON public.artwork_insurance_values TO service_role;

CREATE POLICY artwork_insurance_values_select
  ON public.artwork_insurance_values
  FOR SELECT
  TO authenticated
  USING (security.is_admin_or_editor() OR security.can_view_artwork(artwork_id));

CREATE POLICY artwork_insurance_values_insert_admin_editor
  ON public.artwork_insurance_values
  FOR INSERT
  TO authenticated
  WITH CHECK (security.is_admin_or_editor());

CREATE POLICY artwork_insurance_values_update_admin_editor
  ON public.artwork_insurance_values
  FOR UPDATE
  TO authenticated
  USING (security.is_admin_or_editor())
  WITH CHECK (security.is_admin_or_editor());

CREATE POLICY artwork_insurance_values_delete_admin_editor
  ON public.artwork_insurance_values
  FOR DELETE
  TO authenticated
  USING (security.is_admin_or_editor());

-- Seed the history with each artwork's current insurance value, dated at the
-- acquisition date (falling back to today when no acquisition date is known).
INSERT INTO public.artwork_insurance_values (artwork_id, insurance_date, amount, currency)
SELECT
  a.id,
  COALESCE(a.date_acquisition, CURRENT_DATE),
  a.insurance_value,
  CASE
    WHEN upper(trim(a.insurance_currency)) ~ '^[A-Z]{3}$' THEN upper(trim(a.insurance_currency))
    ELSE 'EUR'
  END
FROM public.artworks a
WHERE a.insurance_value IS NOT NULL
  AND a.insurance_value >= 0;
