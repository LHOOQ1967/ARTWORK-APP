ALTER TABLE public.artwork_transports
  ALTER COLUMN has_crate DROP NOT NULL,
  ALTER COLUMN has_crate DROP DEFAULT,
  ALTER COLUMN is_framed DROP NOT NULL,
  ALTER COLUMN is_framed DROP DEFAULT;

CREATE OR REPLACE FUNCTION public.validate_transport_group()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  leader public.artwork_transports%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.group_leader_id IS DISTINCT FROM OLD.group_leader_id AND
      COALESCE(current_setting('artmuse.transport_group_change', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Use the shipment grouping operation';
    END IF;
    IF NEW.artwork_id IS DISTINCT FROM OLD.artwork_id AND
      (OLD.group_leader_id IS NOT NULL OR
        EXISTS (SELECT 1 FROM public.artwork_transports WHERE group_leader_id = OLD.id)) THEN
      RAISE EXCEPTION 'Remove artworks from the shipment before changing the artwork';
    END IF;
  ELSIF NEW.group_leader_id IS NOT NULL THEN
    RAISE EXCEPTION 'Use the shipment grouping operation';
  END IF;
  IF NEW.group_leader_id IS NOT NULL THEN
    SELECT * INTO leader FROM public.artwork_transports WHERE id = NEW.group_leader_id FOR UPDATE;
    IF NOT FOUND OR leader.group_leader_id IS NOT NULL OR
      EXISTS (SELECT 1 FROM public.artwork_transports WHERE group_leader_id = NEW.id) THEN
      RAISE EXCEPTION 'Invalid shipment group';
    END IF;
    IF NEW.instruction_date IS DISTINCT FROM leader.instruction_date OR
      NEW.instruction_contact_id IS DISTINCT FROM leader.instruction_contact_id OR
      NEW.transport_date IS DISTINCT FROM leader.transport_date OR
      NEW.arrival_date IS DISTINCT FROM leader.arrival_date THEN
      RAISE EXCEPTION 'Edit shared dates and instructions on the primary shipment';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_transport_group()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.group_leader_id IS NULL THEN
    UPDATE public.artwork_transports
    SET instruction_date = NEW.instruction_date,
        instruction_contact_id = NEW.instruction_contact_id,
        transport_date = NEW.transport_date,
        arrival_date = NEW.arrival_date
    WHERE group_leader_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER trg_sync_transport_group ON public.artwork_transports;
CREATE TRIGGER trg_sync_transport_group
  AFTER UPDATE OF instruction_date, instruction_contact_id, transport_date, arrival_date
  ON public.artwork_transports
  FOR EACH ROW EXECUTE FUNCTION public.sync_transport_group();

CREATE OR REPLACE FUNCTION public.group_artwork_transports(p_leader_id uuid, p_member_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  leader public.artwork_transports%ROWTYPE;
  member public.artwork_transports%ROWTYPE;
  accepted_count integer;
  leader_contact uuid;
  leader_address uuid;
  member_contact uuid;
  member_address uuid;
BEGIN
  IF NOT security.is_admin_or_editor() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_leader_id IS NULL OR p_member_id IS NULL OR p_leader_id = p_member_id THEN
    RAISE EXCEPTION 'Select two different shipments' USING ERRCODE = '22023';
  END IF;
  -- Stable lock order prevents two simultaneous grouping operations from deadlocking.
  PERFORM id FROM public.artwork_transports
    WHERE id IN (p_leader_id, p_member_id) ORDER BY id FOR UPDATE;
  SELECT * INTO leader FROM public.artwork_transports WHERE id = p_leader_id;
  SELECT * INTO member FROM public.artwork_transports WHERE id = p_member_id;
  IF leader.id IS NULL OR member.id IS NULL OR
    NOT security.can_view_artwork(leader.artwork_id) OR
    NOT security.can_view_artwork(member.artwork_id) THEN
    RAISE EXCEPTION 'Shipment not found' USING ERRCODE = '22023';
  END IF;
  IF leader.group_leader_id IS NOT NULL OR member.group_leader_id IS NOT NULL OR
    EXISTS (SELECT 1 FROM public.artwork_transports WHERE group_leader_id = member.id) THEN
    RAISE EXCEPTION 'Select a primary shipment and an ungrouped shipment' USING ERRCODE = '22023';
  END IF;
  IF leader.artwork_id = member.artwork_id THEN
    RAISE EXCEPTION 'A shipment cannot include the same artwork twice' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.artwork_transports
    WHERE group_leader_id = leader.id AND artwork_id = member.artwork_id) THEN
    RAISE EXCEPTION 'This artwork is already in the shipment' USING ERRCODE = '22023';
  END IF;
  IF leader.arrival_date IS NOT NULL OR member.arrival_date IS NOT NULL THEN
    RAISE EXCEPTION 'Only shipments not yet delivered can be grouped' USING ERRCODE = '22023';
  END IF;
  IF leader.destination_contact_id IS NULL THEN
    SELECT destination_contact_id, destination_address_id INTO leader_contact, leader_address
    FROM public.artworks WHERE id = leader.artwork_id;
  ELSE
    leader_contact := leader.destination_contact_id;
    leader_address := leader.destination_address_id;
  END IF;
  IF member.destination_contact_id IS NULL THEN
    SELECT destination_contact_id, destination_address_id INTO member_contact, member_address
    FROM public.artworks WHERE id = member.artwork_id;
  ELSE
    member_contact := member.destination_contact_id;
    member_address := member.destination_address_id;
  END IF;
  SELECT count(*) INTO accepted_count FROM public.artwork_transport_quotes
    WHERE accepted_date IS NOT NULL AND transport_id IN (
      SELECT id FROM public.artwork_transports
      WHERE id IN (leader.id, member.id) OR group_leader_id = leader.id
    );
  IF accepted_count > 1 THEN
    RAISE EXCEPTION 'Only one quote can be accepted in a shipment; resolve accepted quotes before grouping' USING ERRCODE = '22023';
  END IF;
  IF leader.destination_contact_id IS NULL THEN
    UPDATE public.artwork_transports SET
      destination_contact_id = leader_contact, destination_address_id = leader_address
    WHERE id = leader.id;
  END IF;
  PERFORM set_config('artmuse.transport_group_change', 'on', true);
  UPDATE public.artwork_transports SET
    group_leader_id = leader.id,
    destination_contact_id = member_contact,
    destination_address_id = member_address,
    instruction_date = leader.instruction_date,
    instruction_contact_id = leader.instruction_contact_id,
    transport_date = leader.transport_date,
    arrival_date = leader.arrival_date
  WHERE id = member.id;
  PERFORM set_config('artmuse.transport_group_change', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.validate_transport_group() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_transport_group() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.group_artwork_transports(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.group_artwork_transports(uuid, uuid) TO authenticated;
