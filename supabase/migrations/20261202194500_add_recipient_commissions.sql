CREATE FUNCTION public.valid_commission_tiers(tiers jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  tier jsonb;
  previous_threshold numeric := -1;
  previous_rate numeric := 1;
  threshold numeric;
  rate numeric;
  tier_count integer := 0;
BEGIN
  IF jsonb_typeof(tiers) IS DISTINCT FROM 'array' THEN
    RETURN false;
  END IF;
  IF jsonb_array_length(tiers) = 0 THEN
    RETURN false;
  END IF;
  FOR tier IN SELECT value FROM jsonb_array_elements(tiers)
  LOOP
    IF jsonb_typeof(tier) <> 'object'
      OR jsonb_typeof(tier -> 'threshold') IS DISTINCT FROM 'number'
      OR jsonb_typeof(tier -> 'rate') IS DISTINCT FROM 'number' THEN
      RETURN false;
    END IF;
    threshold := (tier ->> 'threshold')::numeric;
    rate := (tier ->> 'rate')::numeric;
    IF (tier_count = 0 AND threshold <> 0)
      OR threshold <= previous_threshold OR rate < 0 OR rate > previous_rate THEN
      RETURN false;
    END IF;
    previous_threshold := threshold;
    previous_rate := rate;
    tier_count := tier_count + 1;
  END LOOP;
  RETURN true;
END;
$$;

CREATE TABLE public.recipient_commission_schedules (
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  calendar_year integer NOT NULL CHECK (calendar_year BETWEEN 2000 AND 2100),
  basis text NOT NULL CHECK (basis IN ('annual', 'purchase')),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  effective_from date NOT NULL CHECK (extract(year FROM effective_from) = calendar_year),
  tiers jsonb NOT NULL CHECK (public.valid_commission_tiers(tiers)),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (contact_id, calendar_year)
);

CREATE TABLE public.recipient_commission_overrides (
  artwork_id uuid NOT NULL REFERENCES public.artworks(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  rate numeric(5,4) NOT NULL CHECK (rate >= 0 AND rate <= 1),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (artwork_id, contact_id)
);

CREATE TABLE public.recipient_commission_invoices (
  artwork_id uuid NOT NULL REFERENCES public.artworks(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE RESTRICT,
  invoiced_at date NOT NULL,
  invoice_url text,
  commission_amount numeric NOT NULL CHECK (commission_amount >= 0),
  commission_currency text NOT NULL CHECK (commission_currency ~ '^[A-Z]{3}$'),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (artwork_id, contact_id)
);

CREATE TABLE public.recipient_commission_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE RESTRICT,
  calendar_year integer NOT NULL CHECK (calendar_year BETWEEN 2000 AND 2100),
  invoiced_at date NOT NULL,
  invoice_url text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.recipient_commission_correction_lines (
  correction_id uuid NOT NULL REFERENCES public.recipient_commission_corrections(id) ON DELETE CASCADE,
  artwork_id uuid NOT NULL REFERENCES public.artworks(id) ON DELETE CASCADE,
  amount numeric NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  PRIMARY KEY (correction_id, artwork_id)
);

CREATE INDEX recipient_commission_overrides_contact_id_idx ON public.recipient_commission_overrides (contact_id);
CREATE INDEX recipient_commission_invoices_contact_id_idx ON public.recipient_commission_invoices (contact_id);
CREATE INDEX recipient_commission_corrections_contact_year_idx ON public.recipient_commission_corrections (contact_id, calendar_year);
CREATE INDEX recipient_commission_correction_lines_artwork_id_idx ON public.recipient_commission_correction_lines (artwork_id);

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'recipient_commission_schedules',
    'recipient_commission_overrides',
    'recipient_commission_invoices',
    'recipient_commission_corrections',
    'recipient_commission_correction_lines'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('GRANT ALL ON public.%I TO authenticated, service_role', table_name);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (true)',
      table_name || '_select', table_name);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (security.is_admin_or_editor())',
      table_name || '_insert', table_name);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (security.is_admin_or_editor()) WITH CHECK (security.is_admin_or_editor())',
      table_name || '_update', table_name);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (security.is_admin_or_editor())',
      table_name || '_delete', table_name);
  END LOOP;
END;
$$;

CREATE TRIGGER set_recipient_commission_schedules_updated_at
  BEFORE UPDATE ON public.recipient_commission_schedules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_recipient_commission_overrides_updated_at
  BEFORE UPDATE ON public.recipient_commission_overrides
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_recipient_commission_invoices_updated_at
  BEFORE UPDATE ON public.recipient_commission_invoices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE FUNCTION public.record_recipient_commission_correction(
  p_contact_id uuid,
  p_calendar_year integer,
  p_invoiced_at date,
  p_invoice_url text,
  p_lines jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  correction_id uuid;
  line jsonb;
  invoice public.recipient_commission_invoices%ROWTYPE;
  current_amount numeric;
  expected_amount numeric;
  corrected_amount numeric;
BEGIN
  IF NOT security.is_admin_or_editor() THEN
    RAISE EXCEPTION 'Unauthorized commission correction';
  END IF;
  IF p_calendar_year NOT BETWEEN 2000 AND 2100 OR p_invoiced_at IS NULL
    OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Invalid correction';
  END IF;

  INSERT INTO public.recipient_commission_corrections (
    contact_id, calendar_year, invoiced_at, invoice_url, created_by
  ) VALUES (
    p_contact_id, p_calendar_year, p_invoiced_at, p_invoice_url, auth.uid()
  ) RETURNING id INTO correction_id;

  FOR line IN SELECT value FROM jsonb_array_elements(p_lines)
    ORDER BY value ->> 'artwork_id'
  LOOP
    IF jsonb_typeof(line -> 'artwork_id') IS DISTINCT FROM 'string'
      OR jsonb_typeof(line -> 'expected_amount') IS DISTINCT FROM 'number'
      OR jsonb_typeof(line -> 'corrected_amount') IS DISTINCT FROM 'number'
      OR jsonb_typeof(line -> 'currency') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Invalid correction line';
    END IF;
    SELECT i.* INTO invoice
    FROM public.recipient_commission_invoices i
    JOIN public.artworks a ON a.id = i.artwork_id
    WHERE i.artwork_id = (line ->> 'artwork_id')::uuid
      AND i.contact_id = p_contact_id
      AND extract(year FROM a.date_acquisition) = p_calendar_year
    FOR UPDATE OF i;
    IF NOT FOUND OR invoice.commission_amount IS NULL
      OR invoice.commission_currency IS DISTINCT FROM line ->> 'currency' THEN
      RAISE EXCEPTION 'Commission invoice or currency unavailable';
    END IF;
    SELECT invoice.commission_amount + COALESCE(sum(l.amount), 0)
    INTO current_amount
    FROM public.recipient_commission_correction_lines l
    JOIN public.recipient_commission_corrections c ON c.id = l.correction_id
    WHERE l.artwork_id = invoice.artwork_id AND c.contact_id = p_contact_id;
    expected_amount := (line ->> 'expected_amount')::numeric;
    corrected_amount := (line ->> 'corrected_amount')::numeric;
    IF current_amount <> expected_amount OR corrected_amount < 0 THEN
      RAISE EXCEPTION 'Commission changed; reload before saving the correction';
    END IF;
    INSERT INTO public.recipient_commission_correction_lines (
      correction_id, artwork_id, amount, currency
    ) VALUES (
      correction_id, invoice.artwork_id, corrected_amount - current_amount,
      invoice.commission_currency
    );
  END LOOP;
  RETURN correction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_recipient_commission_correction(uuid, integer, date, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_recipient_commission_correction(uuid, integer, date, text, jsonb) TO authenticated;
