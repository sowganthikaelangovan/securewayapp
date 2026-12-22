-- Real delivery of Safe Journey emergencies.
--
-- Every route into status 'emergency' (missed check-in or "I need help") queues one
-- row per guardian in journey_alerts, in the same transaction. The edge function
-- claims queued rows, sends them, and reports back, so a failed send is retried.

-- 1. Guardians are copied onto the journey, so an alert never depends on contact sync.
ALTER TABLE public.safe_journeys
  ADD COLUMN IF NOT EXISTS emergency_contacts jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 1 minute is offered in dev builds for demos.
ALTER TABLE public.safe_journeys DROP CONSTRAINT IF EXISTS safe_journeys_grace_period_minutes_check;
ALTER TABLE public.safe_journeys ADD CONSTRAINT safe_journeys_grace_period_minutes_check
  CHECK (grace_period_minutes IN (1, 3, 5, 10, 15));

-- 2. Alert queue
CREATE TABLE public.journey_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES public.safe_journeys(id) ON DELETE CASCADE,
  contact_name text NOT NULL,
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  provider_id text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE (journey_id, phone)
);
CREATE INDEX journey_alerts_due_idx ON public.journey_alerts (next_attempt_at)
  WHERE status IN ('pending', 'sending');

ALTER TABLE public.journey_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.journey_alerts FROM anon, authenticated;
GRANT SELECT ON public.journey_alerts TO authenticated;
GRANT ALL ON public.journey_alerts TO service_role;
CREATE POLICY "journey_alerts_select_own" ON public.journey_alerts
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.safe_journeys j
    WHERE j.id = journey_alerts.journey_id AND j.user_id = auth.uid()
  ));

-- 3. Queue alerts whenever a journey becomes an emergency (at most 5 guardians).
CREATE OR REPLACE FUNCTION public.queue_journey_alerts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.journey_alerts (journey_id, contact_name, phone)
  SELECT NEW.id, COALESCE(NULLIF(c.value->>'name', ''), 'Guardian'), c.value->>'phone'
  FROM jsonb_array_elements(NEW.emergency_contacts) WITH ORDINALITY AS c(value, position)
  WHERE c.value->>'phone' ~ '^\+[1-9][0-9]{7,14}$'
  ORDER BY c.position
  LIMIT 5
  ON CONFLICT (journey_id, phone) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TRIGGER queue_journey_alerts
  AFTER UPDATE OF status ON public.safe_journeys
  FOR EACH ROW
  WHEN (NEW.status = 'emergency' AND OLD.status IS DISTINCT FROM 'emergency')
  EXECUTE FUNCTION public.queue_journey_alerts();

-- 4. Deadline check. The earlier version always failed with
--    'column reference "user_id" is ambiguous' as soon as a journey was overdue.
DROP FUNCTION public.check_overdue_safe_journeys();
CREATE FUNCTION public.check_overdue_safe_journeys()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_escalated integer;
BEGIN
  WITH arriving AS (
    UPDATE public.safe_journeys
    SET status = 'awaiting_confirmation', updated_at = now()
    WHERE status = 'active' AND expected_arrival_at <= now() AND escalation_at > now()
    RETURNING id
  )
  INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
  SELECT id, 'arrival_awaiting', jsonb_build_object('time', now()) FROM arriving;

  WITH escalated AS (
    UPDATE public.safe_journeys
    SET status = 'emergency', emergency_triggered_at = now(), updated_at = now()
    WHERE status IN ('active', 'awaiting_confirmation', 'grace_period') AND escalation_at <= now()
    RETURNING *
  ), sos AS (
    INSERT INTO public.sos_alerts (user_id, lat, lng, msg)
    SELECT user_id, last_known_lat, last_known_lng,
           'Safe Journey overdue: no check-in at ' || destination_name
    FROM escalated
  ), profile AS (
    UPDATE public.profiles p
    SET status = 'alert', lat = e.last_known_lat, lng = e.last_known_lng, updated_at = now()
    FROM escalated e
    WHERE p.id = e.user_id
  ), audit AS (
    INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
    SELECT id, 'emergency_escalated', jsonb_build_object(
      'reason', 'dead_man_switch_timeout',
      'escalation_at', escalation_at,
      'last_lat', last_known_lat,
      'last_lng', last_known_lng)
    FROM escalated
  )
  SELECT count(*) INTO v_escalated FROM escalated;

  RETURN v_escalated;
END;
$$;

-- 5. Queue access for the edge function. A claim is a 2 minute lease: if the sender
--    dies, the row becomes due again. A rare duplicate SMS is better than a lost one.
CREATE FUNCTION public.claim_journey_alerts(p_limit integer DEFAULT 20)
RETURNS TABLE (
  alert_id uuid,
  phone text,
  user_name text,
  user_phone text,
  destination_name text,
  expected_arrival_at timestamptz,
  last_lat double precision,
  last_lng double precision,
  last_location_at timestamptz,
  asked_for_help boolean
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH expired AS (
    UPDATE public.journey_alerts
    SET status = 'failed', last_error = COALESCE(last_error, 'Sender stopped before finishing')
    WHERE status = 'sending' AND next_attempt_at <= now() AND attempts >= 5
  ), claimed AS (
    UPDATE public.journey_alerts a
    SET status = 'sending', attempts = a.attempts + 1, next_attempt_at = now() + interval '2 minutes'
    WHERE a.id IN (
      SELECT due.id FROM public.journey_alerts due
      WHERE due.status IN ('pending', 'sending') AND due.next_attempt_at <= now() AND due.attempts < 5
      ORDER BY due.next_attempt_at
      LIMIT p_limit
      FOR UPDATE SKIP LOCKED
    )
    RETURNING a.id, a.journey_id, a.phone
  )
  SELECT c.id, c.phone, p.name, p.phone, j.destination_name, j.expected_arrival_at,
         j.last_known_lat, j.last_known_lng, j.last_location_updated_at,
         j.emergency_triggered_at < j.escalation_at
  FROM claimed c
  JOIN public.safe_journeys j ON j.id = c.journey_id
  LEFT JOIN public.profiles p ON p.id = j.user_id;
$$;

CREATE FUNCTION public.finish_journey_alert(p_alert_id uuid, p_provider_id text, p_error text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH done AS (
    UPDATE public.journey_alerts
    SET status = CASE
          WHEN p_error IS NULL THEN 'sent'
          WHEN attempts >= 5 THEN 'failed'
          ELSE 'pending' END,
        provider_id = p_provider_id,
        last_error = p_error,
        sent_at = CASE WHEN p_error IS NULL THEN now() END,
        next_attempt_at = now() + interval '30 seconds'
    WHERE id = p_alert_id AND status = 'sending'
    RETURNING *
  )
  INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
  SELECT journey_id, 'emergency_alert_' || status,
         jsonb_build_object('contact', contact_name, 'attempt', attempts, 'error', last_error)
  FROM done;
$$;

-- 6. User actions: callable only by the journey's owner, and safe to retry.
CREATE OR REPLACE FUNCTION public.confirm_safe_arrival(p_journey_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_was_emergency boolean;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  SELECT status = 'emergency' INTO v_was_emergency
  FROM public.safe_journeys
  WHERE id = p_journey_id AND user_id = p_user_id AND status NOT IN ('completed', 'cancelled')
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.safe_journeys SET status = 'completed', updated_at = now() WHERE id = p_journey_id;

  IF v_was_emergency THEN
    UPDATE public.journey_alerts SET status = 'cancelled'
    WHERE journey_id = p_journey_id AND status = 'pending';
    UPDATE public.sos_alerts SET status = 'cleared', cleared_at = now()
    WHERE user_id = p_user_id AND status = 'active';
    UPDATE public.profiles SET status = 'safe', updated_at = now() WHERE id = p_user_id;
  END IF;

  INSERT INTO public.journey_audit_logs (journey_id, event_type)
  VALUES (p_journey_id, 'safe_arrival_confirmed');
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.extend_safe_journey(p_journey_id uuid, p_user_id uuid, p_additional_minutes integer)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_arrival timestamptz;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF p_additional_minutes NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Extension must be between 1 and 120 minutes';
  END IF;

  UPDATE public.safe_journeys
  SET expected_arrival_at = GREATEST(now(), expected_arrival_at) + p_additional_minutes * interval '1 minute',
      escalation_at = GREATEST(now(), expected_arrival_at)
        + (p_additional_minutes + grace_period_minutes) * interval '1 minute',
      status = 'active',
      updated_at = now()
  WHERE id = p_journey_id AND user_id = p_user_id
    AND status IN ('active', 'awaiting_confirmation', 'grace_period')
  RETURNING expected_arrival_at INTO v_new_arrival;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Journey is no longer running';
  END IF;

  INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
  VALUES (p_journey_id, 'journey_extended', jsonb_build_object(
    'additional_minutes', p_additional_minutes, 'new_expected_arrival', v_new_arrival));
  RETURN v_new_arrival;
END;
$$;

CREATE OR REPLACE FUNCTION public.trigger_journey_emergency(p_journey_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_journey public.safe_journeys%ROWTYPE;
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  UPDATE public.safe_journeys
  SET status = 'emergency', emergency_triggered_at = now(), updated_at = now()
  WHERE id = p_journey_id AND user_id = p_user_id
    AND status IN ('active', 'awaiting_confirmation', 'grace_period')
  RETURNING * INTO v_journey;
  IF NOT FOUND THEN
    -- Already an emergency counts as success; anything else does not.
    RETURN EXISTS (SELECT 1 FROM public.safe_journeys
      WHERE id = p_journey_id AND user_id = p_user_id AND status = 'emergency');
  END IF;

  INSERT INTO public.sos_alerts (user_id, lat, lng, msg)
  VALUES (p_user_id, v_journey.last_known_lat, v_journey.last_known_lng,
          'User asked for help during Safe Journey to ' || v_journey.destination_name);
  UPDATE public.profiles
  SET status = 'alert', lat = v_journey.last_known_lat, lng = v_journey.last_known_lng, updated_at = now()
  WHERE id = p_user_id;
  INSERT INTO public.journey_audit_logs (journey_id, event_type)
  VALUES (p_journey_id, 'emergency_manually_triggered');
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_journey_emergency(p_journey_id uuid, p_guardian_name text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.safe_journeys
  SET emergency_acknowledged_at = now(), emergency_acknowledged_by = p_guardian_name, updated_at = now()
  WHERE id = p_journey_id AND status = 'emergency' AND user_id = auth.uid();
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
  VALUES (p_journey_id, 'emergency_acknowledged', jsonb_build_object('guardian', p_guardian_name));
  RETURN true;
END;
$$;

-- 7. Journeys are private to their owner. The old policies trusted profiles.phone, which
--    any user can set to any number, so anybody could read another user's live location.
DROP POLICY IF EXISTS "safe_journeys_select_own" ON public.safe_journeys;
CREATE POLICY "safe_journeys_select_own" ON public.safe_journeys
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "safe_journeys_update_own" ON public.safe_journeys;
CREATE POLICY "safe_journeys_update_own" ON public.safe_journeys
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "journey_logs_select" ON public.journey_location_logs;
CREATE POLICY "journey_logs_select" ON public.journey_location_logs
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.safe_journeys j
    WHERE j.id = journey_location_logs.journey_id AND j.user_id = auth.uid()
  ));

-- 8. Supabase grants new functions to anon and authenticated by default.
REVOKE EXECUTE ON FUNCTION
  public.queue_journey_alerts(),
  public.check_overdue_safe_journeys(),
  public.claim_journey_alerts(integer),
  public.finish_journey_alert(uuid, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.check_overdue_safe_journeys(),
  public.claim_journey_alerts(integer),
  public.finish_journey_alert(uuid, text, text)
TO service_role;
REVOKE EXECUTE ON FUNCTION
  public.confirm_safe_arrival(uuid, uuid),
  public.extend_safe_journey(uuid, uuid, integer),
  public.trigger_journey_emergency(uuid, uuid),
  public.acknowledge_journey_emergency(uuid, text)
FROM PUBLIC, anon;
