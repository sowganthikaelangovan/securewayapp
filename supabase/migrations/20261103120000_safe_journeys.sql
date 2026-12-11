-- Safe Journey - Dead Man's Switch Migration
-- Supports automated journey tracking, check-in deadlines, grace periods, and server-side emergency escalation

-- 1. Create enum for safe journey status if not exists
DO $$ BEGIN
  CREATE TYPE public.journey_status AS ENUM (
    'active',
    'awaiting_confirmation',
    'grace_period',
    'emergency',
    'completed',
    'cancelled'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- 2. Safe Journeys Table
CREATE TABLE IF NOT EXISTS public.safe_journeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  start_name text NOT NULL,
  start_lat double precision NOT NULL,
  start_lng double precision NOT NULL,
  destination_name text NOT NULL,
  destination_lat double precision NOT NULL,
  destination_lng double precision NOT NULL,
  route_geometry jsonb DEFAULT '[]'::jsonb, -- Array of [lng, lat] coordinates
  expected_arrival_at timestamptz NOT NULL,
  estimated_duration_minutes integer NOT NULL DEFAULT 30,
  grace_period_minutes integer NOT NULL DEFAULT 5 CHECK (grace_period_minutes IN (3, 5, 10, 15)),
  escalation_at timestamptz NOT NULL, -- expected_arrival_at + grace_period_minutes
  last_known_lat double precision NOT NULL,
  last_known_lng double precision NOT NULL,
  last_location_updated_at timestamptz NOT NULL DEFAULT now(),
  share_live_location boolean NOT NULL DEFAULT true,
  emergency_contact_ids text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'awaiting_confirmation', 'grace_period', 'emergency', 'completed', 'cancelled')),
  emergency_triggered_at timestamptz,
  emergency_acknowledged_at timestamptz,
  emergency_acknowledged_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS safe_journeys_user_status_idx ON public.safe_journeys(user_id, status);
CREATE INDEX IF NOT EXISTS safe_journeys_escalation_idx ON public.safe_journeys(escalation_at, status);
CREATE INDEX IF NOT EXISTS safe_journeys_arrival_idx ON public.safe_journeys(expected_arrival_at, status);

-- 3. Live Location Breadcrumbs Table
CREATE TABLE IF NOT EXISTS public.journey_location_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES public.safe_journeys(id) ON DELETE CASCADE,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS journey_location_logs_idx ON public.journey_location_logs(journey_id, recorded_at DESC);

-- 4. Audit Log Table for Journey Events (for forensics & duplicate prevention)
CREATE TABLE IF NOT EXISTS public.journey_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journey_id uuid NOT NULL REFERENCES public.safe_journeys(id) ON DELETE CASCADE,
  event_type text NOT NULL, -- 'journey_started', 'arrival_awaiting', 'grace_period_entered', 'journey_extended', 'safe_arrival_confirmed', 'emergency_escalated', 'emergency_acknowledged', 'journey_cancelled'
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS journey_audit_logs_journey_idx ON public.journey_audit_logs(journey_id, created_at DESC);

-- 5. Row Level Security (RLS)
ALTER TABLE public.safe_journeys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journey_location_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journey_audit_logs ENABLE ROW LEVEL SECURITY;

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.safe_journeys TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.journey_location_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.journey_audit_logs TO authenticated;
GRANT ALL ON public.safe_journeys TO service_role;
GRANT ALL ON public.journey_location_logs TO service_role;
GRANT ALL ON public.journey_audit_logs TO service_role;

-- Policies for safe_journeys
DO $$ BEGIN
  DROP POLICY IF EXISTS "safe_journeys_select_own" ON public.safe_journeys;
  CREATE POLICY "safe_journeys_select_own" ON public.safe_journeys
    FOR SELECT TO authenticated
    USING (
      auth.uid() = user_id
      OR
      -- Allow emergency contacts/guardians who have contact records
      EXISTS (
        SELECT 1 FROM public.contacts c
        WHERE c.user_id = safe_journeys.user_id
        AND c.phone = (SELECT phone FROM public.profiles WHERE id = auth.uid())
      )
    );
EXCEPTION WHEN undefined_object THEN null; END $$;

DO $$ BEGIN
  DROP POLICY IF EXISTS "safe_journeys_insert_own" ON public.safe_journeys;
  CREATE POLICY "safe_journeys_insert_own" ON public.safe_journeys
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() = user_id);
EXCEPTION WHEN undefined_object THEN null; END $$;

DO $$ BEGIN
  DROP POLICY IF EXISTS "safe_journeys_update_own" ON public.safe_journeys;
  CREATE POLICY "safe_journeys_update_own" ON public.safe_journeys
    FOR UPDATE TO authenticated
    USING (
      auth.uid() = user_id
      OR
      -- Guardians can acknowledge emergencies
      (status = 'emergency' AND EXISTS (
        SELECT 1 FROM public.contacts c
        WHERE c.user_id = safe_journeys.user_id
        AND c.phone = (SELECT phone FROM public.profiles WHERE id = auth.uid())
      ))
    )
    WITH CHECK (
      auth.uid() = user_id
      OR
      (status = 'emergency')
    );
EXCEPTION WHEN undefined_object THEN null; END $$;

-- Policies for journey_location_logs
DO $$ BEGIN
  DROP POLICY IF EXISTS "journey_logs_select" ON public.journey_location_logs;
  CREATE POLICY "journey_logs_select" ON public.journey_location_logs
    FOR SELECT TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.safe_journeys j
        WHERE j.id = journey_location_logs.journey_id
        AND (j.user_id = auth.uid() OR j.share_live_location = true)
      )
    );
EXCEPTION WHEN undefined_object THEN null; END $$;

DO $$ BEGIN
  DROP POLICY IF EXISTS "journey_logs_insert_own" ON public.journey_location_logs;
  CREATE POLICY "journey_logs_insert_own" ON public.journey_location_logs
    FOR INSERT TO authenticated
    WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.safe_journeys j
        WHERE j.id = journey_location_logs.journey_id
        AND j.user_id = auth.uid()
      )
    );
EXCEPTION WHEN undefined_object THEN null; END $$;

-- Policies for journey_audit_logs
DO $$ BEGIN
  DROP POLICY IF EXISTS "journey_audit_select" ON public.journey_audit_logs;
  CREATE POLICY "journey_audit_select" ON public.journey_audit_logs
    FOR SELECT TO authenticated
    USING (
      EXISTS (
        SELECT 1 FROM public.safe_journeys j
        WHERE j.id = journey_audit_logs.journey_id
        AND j.user_id = auth.uid()
      )
    );
EXCEPTION WHEN undefined_object THEN null; END $$;

DO $$ BEGIN
  DROP POLICY IF EXISTS "journey_audit_insert" ON public.journey_audit_logs;
  CREATE POLICY "journey_audit_insert" ON public.journey_audit_logs
    FOR INSERT TO authenticated
    WITH CHECK (
      EXISTS (
        SELECT 1 FROM public.safe_journeys j
        WHERE j.id = journey_audit_logs.journey_id
        AND j.user_id = auth.uid()
      )
    );
EXCEPTION WHEN undefined_object THEN null; END $$;

-- 6. Server-Side Escalation & Check-in Database Functions
-- Core Dead Man's Switch evaluation logic: atomic, idempotent, safe from race conditions

CREATE OR REPLACE FUNCTION public.check_overdue_safe_journeys()
RETURNS TABLE (
  journey_id uuid,
  user_id uuid,
  user_name text,
  user_phone text,
  destination_name text,
  last_lat double precision,
  last_lng double precision,
  expected_arrival_at timestamptz,
  escalation_at timestamptz,
  emergency_contact_ids text[],
  event_triggered text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- A. Transition journeys that have passed expected arrival time to 'awaiting_confirmation'
  -- Only update if still in 'active' status
  WITH arriving AS (
    SELECT j.id
    FROM public.safe_journeys j
    WHERE j.status = 'active'
      AND j.expected_arrival_at <= now()
      AND j.escalation_at > now()
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.safe_journeys
  SET status = 'awaiting_confirmation',
      updated_at = now()
  WHERE id IN (SELECT id FROM arriving);

  -- Log audit entry for newly awaiting confirmation
  INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
  SELECT j.id, 'arrival_awaiting', jsonb_build_object('time', now())
  FROM public.safe_journeys j
  WHERE j.status = 'awaiting_confirmation'
    AND NOT EXISTS (
      SELECT 1 FROM public.journey_audit_logs a
      WHERE a.journey_id = j.id AND a.event_type = 'arrival_awaiting'
    );

  -- B. Dead Man's Switch Escalation:
  -- Any journey past escalation_at that hasn't been confirmed or cancelled MUST escalate to 'emergency'
  RETURN QUERY
  WITH overdue AS (
    SELECT j.id
    FROM public.safe_journeys j
    WHERE j.status IN ('active', 'awaiting_confirmation', 'grace_period')
      AND j.escalation_at <= now()
      AND j.emergency_triggered_at IS NULL
    FOR UPDATE SKIP LOCKED
  ),
  escalated AS (
    UPDATE public.safe_journeys j
    SET status = 'emergency',
        emergency_triggered_at = now(),
        updated_at = now()
    FROM overdue o
    WHERE j.id = o.id
    RETURNING j.*
  )
  -- Insert linked SOS Alert in public.sos_alerts
  , new_sos AS (
    INSERT INTO public.sos_alerts (user_id, lat, lng, msg, status)
    SELECT
      e.user_id,
      e.last_known_lat,
      e.last_known_lng,
      '🚨 DEAD MAN''S SWITCH TRIGGERED: Safe Journey overdue for ' || COALESCE(p.name, 'User') || ' to ' || e.destination_name,
      'active'
    FROM escalated e
    LEFT JOIN public.profiles p ON p.id = e.user_id
    RETURNING id, user_id
  )
  -- Insert Audit Log for Emergency Escalation
  , audit_ins AS (
    INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
    SELECT
      e.id,
      'emergency_escalated',
      jsonb_build_object(
        'reason', 'dead_man_switch_timeout',
        'escalation_at', e.escalation_at,
        'last_lat', e.last_known_lat,
        'last_lng', e.last_known_lng,
        'triggered_at', e.emergency_triggered_at
      )
    FROM escalated e
    RETURNING journey_id
  )
  SELECT
    e.id AS journey_id,
    e.user_id AS user_id,
    COALESCE(p.name, 'SecureWay User') AS user_name,
    COALESCE(p.phone, '') AS user_phone,
    e.destination_name AS destination_name,
    e.last_known_lat AS last_lat,
    e.last_known_lng AS last_lng,
    e.expected_arrival_at AS expected_arrival_at,
    e.escalation_at AS escalation_at,
    e.emergency_contact_ids AS emergency_contact_ids,
    'emergency_escalated'::text AS event_triggered
  FROM escalated e
  LEFT JOIN public.profiles p ON p.id = e.user_id;

END;
$$;

-- 7. User Action: Confirm Safe Arrival ("Yes, I'm OK")
CREATE OR REPLACE FUNCTION public.confirm_safe_arrival(p_journey_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated boolean := false;
BEGIN
  UPDATE public.safe_journeys
  SET status = 'completed',
      updated_at = now()
  WHERE id = p_journey_id
    AND user_id = p_user_id
    AND status IN ('active', 'awaiting_confirmation', 'grace_period');

  IF FOUND THEN
    INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
    VALUES (p_journey_id, 'safe_arrival_confirmed', jsonb_build_object('confirmed_at', now()));
    v_updated := true;
  END IF;

  RETURN v_updated;
END;
$$;

-- 8. User Action: Extend Journey ("Extend Journey" / "Unsure, stay alert")
CREATE OR REPLACE FUNCTION public.extend_safe_journey(p_journey_id uuid, p_user_id uuid, p_additional_minutes integer)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_arrival timestamptz;
  v_new_escalation timestamptz;
  v_grace integer;
BEGIN
  SELECT grace_period_minutes INTO v_grace
  FROM public.safe_journeys
  WHERE id = p_journey_id AND user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Journey not found or unauthorized';
  END IF;

  -- Add minutes from current time or expected arrival time, whichever is later
  v_new_arrival := GREATEST(now(), (SELECT expected_arrival_at FROM public.safe_journeys WHERE id = p_journey_id)) + (p_additional_minutes * interval '1 minute');
  v_new_escalation := v_new_arrival + (v_grace * interval '1 minute');

  UPDATE public.safe_journeys
  SET expected_arrival_at = v_new_arrival,
      escalation_at = v_new_escalation,
      status = 'active',
      updated_at = now()
  WHERE id = p_journey_id AND user_id = p_user_id;

  INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
  VALUES (p_journey_id, 'journey_extended', jsonb_build_object(
    'additional_minutes', p_additional_minutes,
    'new_expected_arrival', v_new_arrival,
    'new_escalation_at', v_new_escalation
  ));

  RETURN v_new_arrival;
END;
$$;

-- 9. User Action: Trigger Journey Emergency ("I Need Help")
CREATE OR REPLACE FUNCTION public.trigger_journey_emergency(p_journey_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_journey public.safe_journeys%ROWTYPE;
BEGIN
  SELECT * INTO v_journey
  FROM public.safe_journeys
  WHERE id = p_journey_id AND user_id = p_user_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.safe_journeys
  SET status = 'emergency',
      emergency_triggered_at = now(),
      updated_at = now()
  WHERE id = p_journey_id;

  -- Insert SOS alert
  INSERT INTO public.sos_alerts (user_id, lat, lng, msg, status)
  VALUES (
    p_user_id,
    v_journey.last_known_lat,
    v_journey.last_known_lng,
    '🚨 EMERGENCY: User pressed "I NEED HELP" during Safe Journey to ' || v_journey.destination_name,
    'active'
  );

  -- Update profile status
  UPDATE public.profiles
  SET status = 'alert',
      lat = v_journey.last_known_lat,
      lng = v_journey.last_known_lng,
      updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
  VALUES (p_journey_id, 'emergency_manually_triggered', jsonb_build_object('triggered_at', now()));

  RETURN true;
END;
$$;

-- 10. Guardian Action: Acknowledge Emergency
CREATE OR REPLACE FUNCTION public.acknowledge_journey_emergency(p_journey_id uuid, p_guardian_name text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.safe_journeys
  SET emergency_acknowledged_at = now(),
      emergency_acknowledged_by = p_guardian_name,
      updated_at = now()
  WHERE id = p_journey_id AND status = 'emergency';

  IF FOUND THEN
    INSERT INTO public.journey_audit_logs (journey_id, event_type, details)
    VALUES (p_journey_id, 'emergency_acknowledged', jsonb_build_object('guardian', p_guardian_name, 'time', now()));
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- 11. Add to Realtime Publication
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.safe_journeys;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.journey_location_logs;
EXCEPTION WHEN duplicate_object THEN null; END $$;

