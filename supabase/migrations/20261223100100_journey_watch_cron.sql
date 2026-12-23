-- Runs the Safe Journey deadline check inside the database every 10 seconds, and calls
-- the edge function only when there is an alert to send.
-- Needs two Vault secrets, project_url and journey_cron_secret (see supabase/README.md).

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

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
REVOKE EXECUTE ON FUNCTION public.run_journey_watch() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('journey-watch', '10 seconds', 'SELECT public.run_journey_watch()');
SELECT cron.schedule('journey-watch-cleanup', '0 3 * * *',
  $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '1 day'$$);
