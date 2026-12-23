-- Linked phones. Members of a circle see each other's live location only while the
-- sharing person has an active alert.
--
-- The tables have no policies: every read and write goes through the functions below,
-- which only ever act for auth.uid() and the circle that user belongs to.

CREATE TABLE public.circles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE,
  code_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- The primary key keeps each phone in one circle.
CREATE TABLE public.circle_members (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  circle_id uuid NOT NULL REFERENCES public.circles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  push_token text UNIQUE,
  joined_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX circle_members_circle_idx ON public.circle_members (circle_id);

CREATE TABLE public.circle_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.circle_members(user_id) ON DELETE CASCADE,
  lat double precision,
  lng double precision,
  located_at timestamptz,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  push_status text NOT NULL DEFAULT 'pending' CHECK (push_status IN ('pending', 'sent', 'failed')),
  push_attempts integer NOT NULL DEFAULT 0,
  next_push_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX circle_alerts_one_active ON public.circle_alerts (user_id) WHERE ended_at IS NULL;

ALTER TABLE public.circles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.circle_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.circle_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.circles, public.circle_members, public.circle_alerts FROM anon, authenticated;

-- What this phone may see, or null when it is not linked.
CREATE FUNCTION public.circle_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'code', CASE WHEN c.code_expires_at > now() THEN c.code END,
    'code_expires_at', c.code_expires_at,
    'members', (
      SELECT jsonb_agg(jsonb_build_object('id', m.user_id, 'name', m.name, 'me', m.user_id = me.user_id)
                       ORDER BY m.joined_at)
      FROM circle_members m WHERE m.circle_id = c.id),
    'alerts', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', m.name, 'mine', a.user_id = me.user_id, 'lat', a.lat, 'lng', a.lng,
        'located_at', a.located_at, 'started_at', a.started_at) ORDER BY a.started_at DESC), '[]')
      FROM circle_alerts a JOIN circle_members m ON m.user_id = a.user_id
      WHERE m.circle_id = c.id AND a.ended_at IS NULL)
  )
  FROM circle_members me JOIN circles c ON c.id = me.circle_id
  WHERE me.user_id = auth.uid();
$$;

-- Creates the circle on first use, and a fresh 15 minute code every time.
CREATE FUNCTION public.create_circle_code(p_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_circle uuid;
  v_code text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  SELECT circle_id INTO v_circle FROM circle_members WHERE user_id = auth.uid();
  IF v_circle IS NULL THEN
    INSERT INTO circles DEFAULT VALUES RETURNING id INTO v_circle;
    INSERT INTO circle_members (user_id, circle_id, name) VALUES (auth.uid(), v_circle, trim(p_name));
  END IF;

  -- 8 characters from the 122 random bits of a uuid: 4 billion codes, each valid 15 minutes.
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  UPDATE circles SET code = v_code, code_expires_at = now() + interval '15 minutes' WHERE id = v_circle;
  RETURN circle_state();
END;
$$;

CREATE FUNCTION public.join_circle(p_code text, p_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_circle uuid;
  v_current uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;

  -- The row lock makes the member count below safe when two phones join at once.
  SELECT id INTO v_circle FROM circles
  WHERE code = upper(regexp_replace(p_code, '[^0-9A-Za-z]', '', 'g')) AND code_expires_at > now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This code is wrong or has expired. Ask for a new one.';
  END IF;

  SELECT circle_id INTO v_current FROM circle_members WHERE user_id = auth.uid();
  IF v_current = v_circle THEN
    RETURN circle_state();
  ELSIF v_current IS NOT NULL THEN
    RAISE EXCEPTION 'This phone is already linked. Unlink it first.';
  END IF;
  IF (SELECT count(*) FROM circle_members WHERE circle_id = v_circle) >= 5 THEN
    RAISE EXCEPTION 'This group already has 5 phones.';
  END IF;

  INSERT INTO circle_members (user_id, circle_id, name) VALUES (auth.uid(), v_circle, trim(p_name));
  RETURN circle_state();
END;
$$;

CREATE FUNCTION public.leave_circle()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_circle uuid;
BEGIN
  DELETE FROM circle_members WHERE user_id = auth.uid() RETURNING circle_id INTO v_circle;
  DELETE FROM circles c WHERE c.id = v_circle
    AND NOT EXISTS (SELECT 1 FROM circle_members m WHERE m.circle_id = c.id);
END;
$$;

-- A phone has one token. Taking it over stops alerts for a previous user of that phone.
CREATE FUNCTION public.save_push_token(p_token text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE circle_members SET push_token = NULL WHERE push_token = p_token AND user_id <> auth.uid();
  UPDATE circle_members SET push_token = p_token WHERE user_id = auth.uid();
$$;

-- Starts an alert, or moves the running one. Null coordinates keep the last known ones.
CREATE FUNCTION public.set_circle_alert(p_user_id uuid, p_lat double precision, p_lng double precision, p_located_at timestamptz)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO circle_alerts (user_id, lat, lng, located_at)
  SELECT p_user_id, p_lat, p_lng, CASE WHEN p_lat IS NOT NULL THEN p_located_at END
  WHERE EXISTS (SELECT 1 FROM circle_members WHERE user_id = p_user_id)
  ON CONFLICT (user_id) WHERE ended_at IS NULL DO UPDATE
  SET lat = COALESCE(EXCLUDED.lat, circle_alerts.lat),
      lng = COALESCE(EXCLUDED.lng, circle_alerts.lng),
      located_at = COALESCE(EXCLUDED.located_at, circle_alerts.located_at);
$$;

-- Returns how many other phones can see the alert.
CREATE FUNCTION public.raise_circle_alert(p_lat double precision, p_lng double precision)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM set_circle_alert(auth.uid(), p_lat, p_lng, now());
  RETURN (SELECT count(*) FROM circle_members me
          JOIN circle_members other ON other.circle_id = me.circle_id AND other.user_id <> me.user_id
          WHERE me.user_id = auth.uid());
END;
$$;

-- Only moves a running alert, so a late update can never restart one that was ended.
CREATE FUNCTION public.move_circle_alert(p_lat double precision, p_lng double precision)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE circle_alerts SET lat = p_lat, lng = p_lng, located_at = now()
  WHERE user_id = auth.uid() AND ended_at IS NULL;
$$;

CREATE FUNCTION public.end_circle_alert()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE circle_alerts SET ended_at = now() WHERE user_id = auth.uid() AND ended_at IS NULL;
$$;

-- A Safe Journey emergency also alerts the linked phones, even if the phone itself is off.
CREATE FUNCTION public.sync_circle_alert_from_journey()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status <> 'emergency' THEN
    UPDATE circle_alerts SET ended_at = now() WHERE user_id = NEW.user_id AND ended_at IS NULL;
  ELSIF OLD.status <> 'emergency' THEN
    PERFORM set_circle_alert(NEW.user_id, NEW.last_known_lat, NEW.last_known_lng, NEW.last_location_updated_at);
  ELSE
    -- Only moves it: an alert the user already ended stays ended.
    UPDATE circle_alerts
    SET lat = NEW.last_known_lat, lng = NEW.last_known_lng, located_at = NEW.last_location_updated_at
    WHERE user_id = NEW.user_id AND ended_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sync_circle_alert_from_journey
  AFTER UPDATE OF status, last_known_lat, last_known_lng ON public.safe_journeys
  FOR EACH ROW
  WHEN ((NEW.status = 'emergency' AND (OLD.status, OLD.last_known_lat, OLD.last_known_lng)
          IS DISTINCT FROM (NEW.status, NEW.last_known_lat, NEW.last_known_lng))
        OR (OLD.status = 'emergency' AND NEW.status IN ('completed', 'cancelled')))
  EXECUTE FUNCTION public.sync_circle_alert_from_journey();

-- Push queue for the edge function, with the same 2 minute lease as journey_alerts.
CREATE FUNCTION public.claim_circle_pushes()
RETURNS TABLE (alert_id uuid, sender_name text, tokens text[])
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH claimed AS (
    UPDATE circle_alerts a
    SET push_attempts = a.push_attempts + 1, next_push_at = now() + interval '2 minutes'
    WHERE a.id IN (
      SELECT due.id FROM circle_alerts due
      WHERE due.push_status = 'pending' AND due.ended_at IS NULL AND due.next_push_at <= now()
        AND due.push_attempts < 5
      LIMIT 20
      FOR UPDATE SKIP LOCKED)
    RETURNING a.id, a.user_id
  )
  SELECT claimed.id, me.name,
         ARRAY(SELECT other.push_token FROM circle_members other
               WHERE other.circle_id = me.circle_id AND other.user_id <> me.user_id
                 AND other.push_token IS NOT NULL)
  FROM claimed JOIN circle_members me ON me.user_id = claimed.user_id;
$$;

CREATE FUNCTION public.finish_circle_push(p_alert_id uuid, p_ok boolean)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE circle_alerts
  SET push_status = CASE WHEN p_ok THEN 'sent' WHEN push_attempts >= 5 THEN 'failed' ELSE 'pending' END,
      next_push_at = now() + interval '10 seconds'
  WHERE id = p_alert_id;
$$;

-- Same job as before, now also woken by a waiting push.
CREATE OR REPLACE FUNCTION public.run_journey_watch()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
  v_secret text;
BEGIN
  PERFORM public.check_overdue_safe_journeys();

  IF NOT EXISTS (
    SELECT 1 FROM public.journey_alerts
    WHERE status IN ('pending', 'sending') AND next_attempt_at <= now()
  ) AND NOT EXISTS (
    SELECT 1 FROM public.circle_alerts
    WHERE push_status = 'pending' AND ended_at IS NULL AND next_push_at <= now() AND push_attempts < 5
  ) THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'project_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'journey_cron_secret';
  IF v_url IS NULL OR v_secret IS NULL THEN
    -- A warning, not an error: an error would roll the escalation back.
    RAISE WARNING 'Alerts are waiting, but Vault secrets project_url / journey_cron_secret are missing';
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url || '/functions/v1/safe-journey-escalation',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION
  public.set_circle_alert(uuid, double precision, double precision, timestamptz),
  public.sync_circle_alert_from_journey(),
  public.claim_circle_pushes(),
  public.finish_circle_push(uuid, boolean)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_circle_pushes(), public.finish_circle_push(uuid, boolean) TO service_role;
REVOKE EXECUTE ON FUNCTION
  public.circle_state(), public.create_circle_code(text), public.join_circle(text, text),
  public.leave_circle(), public.save_push_token(text),
  public.raise_circle_alert(double precision, double precision),
  public.move_circle_alert(double precision, double precision),
  public.end_circle_alert()
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.circle_state(), public.create_circle_code(text), public.join_circle(text, text),
  public.leave_circle(), public.save_push_token(text),
  public.raise_circle_alert(double precision, double precision),
  public.move_circle_alert(double precision, double precision),
  public.end_circle_alert()
TO authenticated;
