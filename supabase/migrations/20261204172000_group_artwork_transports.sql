-- Keep one transport row per artwork so location history, access policies and
-- artwork-specific documents continue to belong to the correct artwork.
ALTER TABLE public.artwork_transports
  ADD COLUMN group_leader_id uuid REFERENCES public.artwork_transports(id) ON DELETE RESTRICT,
  ADD CONSTRAINT artwork_transport_group_not_self CHECK (group_leader_id IS DISTINCT FROM id);

CREATE INDEX idx_artwork_transports_group_leader ON public.artwork_transports(group_leader_id);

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
    IF leader.destination_contact_id IS NULL OR
      NEW.destination_contact_id IS DISTINCT FROM leader.destination_contact_id OR
      NEW.destination_address_id IS DISTINCT FROM leader.destination_address_id THEN
      RAISE EXCEPTION 'Shipments must have the same known destination and address';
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

CREATE TRIGGER trg_validate_transport_group
  BEFORE INSERT OR UPDATE ON public.artwork_transports
  FOR EACH ROW EXECUTE FUNCTION public.validate_transport_group();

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
        arrival_date = NEW.arrival_date,
        destination_contact_id = NEW.destination_contact_id,
        destination_address_id = NEW.destination_address_id
    WHERE group_leader_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sync_transport_group
  AFTER UPDATE OF instruction_date, instruction_contact_id, transport_date, arrival_date,
    destination_contact_id, destination_address_id ON public.artwork_transports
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
  IF leader_contact IS NULL OR leader_contact IS DISTINCT FROM member_contact OR
    leader_address IS DISTINCT FROM member_address THEN
    RAISE EXCEPTION 'Shipments must have the same known destination and address' USING ERRCODE = '22023';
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
    destination_contact_id = leader_contact,
    destination_address_id = leader_address,
    instruction_date = leader.instruction_date,
    instruction_contact_id = leader.instruction_contact_id,
    transport_date = leader.transport_date,
    arrival_date = leader.arrival_date
  WHERE id = member.id;
  PERFORM set_config('artmuse.transport_group_change', 'off', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.ungroup_artwork_transport(p_leader_id uuid, p_member_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT security.is_admin_or_editor() THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('artmuse.transport_group_change', 'on', true);
  UPDATE public.artwork_transports SET group_leader_id = NULL
  WHERE id = p_member_id AND group_leader_id = p_leader_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Grouped shipment not found' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('artmuse.transport_group_change', 'off', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.clear_group_quote_acceptance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  leader_id uuid;
BEGIN
  IF NEW.accepted_date IS NULL THEN RETURN NEW; END IF;
  SELECT COALESCE(group_leader_id, id) INTO leader_id
  FROM public.artwork_transports WHERE id = NEW.transport_id;
  UPDATE public.artwork_transport_quotes SET accepted_date = NULL
  WHERE id <> NEW.id AND accepted_date IS NOT NULL AND transport_id IN (
    SELECT id FROM public.artwork_transports WHERE id = leader_id OR group_leader_id = leader_id
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.lock_group_for_quote_acceptance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  leader_id uuid;
BEGIN
  IF NEW.accepted_date IS NOT NULL THEN
    SELECT group_leader_id INTO leader_id FROM public.artwork_transports
      WHERE id = NEW.transport_id FOR UPDATE;
    IF leader_id IS NOT NULL THEN
      PERFORM id FROM public.artwork_transports WHERE id = leader_id FOR UPDATE;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_lock_group_quote_acceptance
  BEFORE INSERT OR UPDATE OF accepted_date ON public.artwork_transport_quotes
  FOR EACH ROW EXECUTE FUNCTION public.lock_group_for_quote_acceptance();

CREATE TRIGGER trg_clear_group_quote_acceptance
  AFTER INSERT OR UPDATE OF accepted_date ON public.artwork_transport_quotes
  FOR EACH ROW EXECUTE FUNCTION public.clear_group_quote_acceptance();

REVOKE ALL ON FUNCTION public.validate_transport_group() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_transport_group() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clear_group_quote_acceptance() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lock_group_for_quote_acceptance() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.group_artwork_transports(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ungroup_artwork_transport(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.group_artwork_transports(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ungroup_artwork_transport(uuid, uuid) TO authenticated;
