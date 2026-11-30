-- Closing shows and rehearsals, Phase 1 (docs/specs/event-completion.md §4).
--
-- "It didn't happen": cancelling an event dated before today must not send
-- the band a "cancelled" push the morning after. The push UPDATE triggers
-- (20260928120000_push_notifications_changes.sql) skip only dates older than
-- current_date - 1, so yesterday's event would notify.
--
-- cancel_past_event() runs as the caller (RLS decides who may update, as for
-- a plain update), refuses an event dated after current_date, and sets the
-- transaction-local flag bandmate.suppress_push around its UPDATE. The two
-- trigger functions below check the flag first: when it is on they drop any
-- pending (undispatched) change row for the entity — a "moved" edit made in
-- the last two minutes would otherwise still go out — and enqueue nothing.

-- ---------------------------------------------------------------------------
-- Trigger functions: same as 20260928120000, plus the suppress_push check
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.clear_pending_change_event(p_kind TEXT, p_entity_id TEXT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.notification_events
  WHERE entity_kind = p_kind
    AND entity_id = p_entity_id
    AND send_after IS NOT NULL
    AND processed_at IS NULL
    AND dispatched_at IS NULL;
EXCEPTION WHEN OTHERS THEN
  -- A notification must never make the show / rehearsal write fail.
  RAISE WARNING 'clear_pending_change_event failed: %', SQLERRM;
END;
$$;

REVOKE ALL ON FUNCTION public.clear_pending_change_event(TEXT, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_show_changed() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('bandmate.suppress_push', true) = 'on' THEN
    PERFORM public.clear_pending_change_event('show', NEW.id::text);
    RETURN NEW;
  END IF;
  PERFORM public.enqueue_change_event(
    NEW.band_id,
    'show',
    NEW.id::text,
    NEW.name,
    jsonb_build_object('date', OLD.event_date, 'time', OLD.event_time, 'place', OLD.venue, 'status', OLD.status),
    jsonb_build_object('date', NEW.event_date, 'time', NEW.event_time, 'place', NEW.venue, 'status', NEW.status)
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_rehearsal_changed() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('bandmate.suppress_push', true) = 'on' THEN
    PERFORM public.clear_pending_change_event('rehearsal', NEW.id::text);
    RETURN NEW;
  END IF;
  PERFORM public.enqueue_change_event(
    NEW.band_id,
    'rehearsal',
    NEW.id::text,
    NEW.name,
    jsonb_build_object('date', OLD.rehearsal_date, 'time', OLD.start_time, 'place', OLD.location, 'status', OLD.status),
    jsonb_build_object('date', NEW.rehearsal_date, 'time', NEW.start_time, 'place', NEW.location, 'status', NEW.status)
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_show_changed() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_rehearsal_changed() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- cancel_past_event
-- ---------------------------------------------------------------------------

-- Returns the updated row as JSON. Errors:
--   22023  unknown kind, or the event is dated after current_date
--   42501  the row isn't visible or the UPDATE policy refused it
-- The client calls it only for dates before its local today, which is never
-- after UTC's current_date; the guard keeps it from cancelling a future
-- event silently.
CREATE OR REPLACE FUNCTION public.cancel_past_event(p_kind TEXT, p_id UUID)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_date DATE;
  v_row JSONB;
BEGIN
  IF p_kind = 'show' THEN
    SELECT event_date INTO v_date FROM public.shows WHERE id = p_id;
  ELSIF p_kind = 'rehearsal' THEN
    SELECT rehearsal_date INTO v_date FROM public.rehearsals WHERE id = p_id;
  ELSE
    RAISE EXCEPTION 'unknown event kind: %', p_kind USING ERRCODE = '22023';
  END IF;

  IF v_date IS NULL THEN
    RAISE EXCEPTION 'event not found or not allowed' USING ERRCODE = '42501';
  END IF;
  IF v_date > current_date THEN
    RAISE EXCEPTION 'event-not-past' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('bandmate.suppress_push', 'on', true);

  IF p_kind = 'show' THEN
    UPDATE public.shows s SET status = 'cancelled', updated_at = now()
    WHERE s.id = p_id
    RETURNING to_jsonb(s.*) INTO v_row;
  ELSE
    UPDATE public.rehearsals r SET status = 'cancelled', updated_at = now()
    WHERE r.id = p_id
    RETURNING to_jsonb(r.*) INTO v_row;
  END IF;

  -- Later statements in the same transaction notify as usual.
  PERFORM set_config('bandmate.suppress_push', 'off', true);

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'event not found or not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_past_event(TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_past_event(TEXT, UUID) TO authenticated;
