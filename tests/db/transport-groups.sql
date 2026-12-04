BEGIN;

CREATE TEMP TABLE shipment_test_ids (name text PRIMARY KEY, id uuid NOT NULL DEFAULT gen_random_uuid());
INSERT INTO shipment_test_ids(name) VALUES
  ('admin'), ('viewer'), ('destination'), ('other_destination'),
  ('work_a'), ('work_b'), ('work_c'), ('transport_a'), ('transport_b'), ('transport_c'),
  ('quote_a'), ('quote_b');
GRANT SELECT ON shipment_test_ids TO authenticated;

INSERT INTO auth.users(id, email)
SELECT id, name || '-' || id || '@shipment-test.invalid'
FROM shipment_test_ids WHERE name IN ('admin', 'viewer');
UPDATE public.profiles SET role = CASE
  WHEN id = (SELECT id FROM shipment_test_ids WHERE name = 'admin') THEN 'Administrator'
  ELSE 'Viewer' END
WHERE id IN (SELECT id FROM shipment_test_ids WHERE name IN ('admin', 'viewer'));
INSERT INTO public.contacts(id, company_name)
SELECT id, name FROM shipment_test_ids WHERE name IN ('destination', 'other_destination');
INSERT INTO public.artworks(id, title, destination_contact_id)
SELECT id, name, (SELECT id FROM shipment_test_ids WHERE name = 'destination')
FROM shipment_test_ids WHERE name IN ('work_a', 'work_b', 'work_c');
INSERT INTO public.artwork_transports(id, artwork_id, destination_contact_id, instruction_date, notes, final_invoice_pdf_url)
SELECT t.id, w.id,
  CASE WHEN t.name = 'transport_c' THEN (SELECT id FROM shipment_test_ids WHERE name = 'other_destination')
    ELSE NULL END,
  CASE WHEN t.name = 'transport_a' THEN DATE '2026-01-01' ELSE DATE '2026-02-01' END,
  t.name, t.name || '.pdf'
FROM shipment_test_ids t JOIN shipment_test_ids w
  ON w.name = replace(t.name, 'transport_', 'work_')
WHERE t.name IN ('transport_a', 'transport_b', 'transport_c');
INSERT INTO public.artwork_transport_quotes(id, transport_id, accepted_date)
SELECT q.id, t.id, DATE '2026-01-01'
FROM shipment_test_ids q JOIN shipment_test_ids t
  ON t.name = replace(q.name, 'quote_', 'transport_')
WHERE q.name IN ('quote_a', 'quote_b');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM shipment_test_ids WHERE name = 'viewer'), true);
DO $$
BEGIN
  BEGIN
    PERFORM public.group_artwork_transports(
      (SELECT id FROM shipment_test_ids WHERE name = 'transport_a'),
      (SELECT id FROM shipment_test_ids WHERE name = 'transport_b'));
    RAISE EXCEPTION 'Viewer grouped shipments';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$$;
SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM shipment_test_ids WHERE name = 'admin'), true);
DO $$
DECLARE
  a uuid := (SELECT id FROM shipment_test_ids WHERE name = 'transport_a');
  b uuid := (SELECT id FROM shipment_test_ids WHERE name = 'transport_b');
  c uuid := (SELECT id FROM shipment_test_ids WHERE name = 'transport_c');
  destination uuid := (SELECT id FROM shipment_test_ids WHERE name = 'destination');
BEGIN
  BEGIN
    PERFORM public.group_artwork_transports(a, c);
    RAISE EXCEPTION 'Different destinations were accepted';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM NOT LIKE '%same known destination%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.group_artwork_transports(a, b);
    RAISE EXCEPTION 'Multiple accepted quotes were accepted';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM NOT LIKE '%Only one quote%' THEN RAISE; END IF;
  END;
  UPDATE public.artwork_transport_quotes SET accepted_date = NULL
    WHERE id = (SELECT id FROM shipment_test_ids WHERE name = 'quote_b');
  PERFORM public.group_artwork_transports(a, b);
  IF NOT EXISTS (SELECT 1 FROM public.artwork_transports WHERE id = b AND group_leader_id = a
    AND destination_contact_id = destination AND instruction_date = DATE '2026-01-01'
    AND notes = 'transport_b' AND final_invoice_pdf_url = 'transport_b.pdf') THEN
    RAISE EXCEPTION 'Grouping did not preserve artwork-specific details and primary dates';
  END IF;
  UPDATE public.artwork_transport_quotes SET accepted_date = DATE '2026-03-01'
    WHERE id = (SELECT id FROM shipment_test_ids WHERE name = 'quote_b');
  IF EXISTS (SELECT 1 FROM public.artwork_transport_quotes
    WHERE id = (SELECT id FROM shipment_test_ids WHERE name = 'quote_a') AND accepted_date IS NOT NULL) THEN
    RAISE EXCEPTION 'The previous accepted quote was not cleared';
  END IF;
  BEGIN
    UPDATE public.artwork_transports SET transport_date = DATE '2026-03-01' WHERE id = b;
    RAISE EXCEPTION 'Shared dates changed on a grouped artwork';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Edit shared dates and instructions on the primary shipment' THEN RAISE; END IF;
  END;
  UPDATE public.artwork_transports SET transport_date = DATE '2026-03-01', arrival_date = DATE '2026-03-02' WHERE id = a;
  IF (SELECT count(*) FROM public.artworks WHERE id IN
    (SELECT id FROM shipment_test_ids WHERE name IN ('work_a', 'work_b'))
    AND location_contact_id = destination) <> 2 THEN
    RAISE EXCEPTION 'Arrival did not update both artworks';
  END IF;
  BEGIN
    DELETE FROM public.artwork_transports WHERE id = a;
    RAISE EXCEPTION 'Primary shipment deleted while grouped';
  EXCEPTION WHEN foreign_key_violation THEN NULL; END;
  PERFORM public.ungroup_artwork_transport(a, b);
  IF (SELECT group_leader_id FROM public.artwork_transports WHERE id = b) IS NOT NULL OR
    NOT EXISTS (SELECT 1 FROM public.artwork_transport_quotes
      WHERE id = (SELECT id FROM shipment_test_ids WHERE name = 'quote_b') AND transport_id = b) THEN
    RAISE EXCEPTION 'Ungrouping did not preserve the artwork and its quote';
  END IF;
END;
$$;

ROLLBACK;
