# Backend setup

How a missed check-in becomes a message:

1. The app saves the journey, with its guardians, in `safe_journeys`.
2. Every 10 seconds a database job (`run_journey_watch`) looks for journeys past their deadline.
3. A late journey becomes an `emergency`, which queues one row per guardian in `journey_alerts`.
4. The job calls the `safe-journey-escalation` function, which sends the messages through Twilio.
   A failed send is tried again, up to 5 times.

The phone can be off or broken after step 1.

## Steps

1. Create a project at supabase.com. In **Authentication > Sign In / Providers**, turn on
   **Anonymous sign-ins**.
2. Put its URL and publishable key in `.env`, both as `VITE_SUPABASE_URL` /
   `VITE_SUPABASE_PUBLISHABLE_KEY` and `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
3. Set `project_id` in `supabase/config.toml` to the new project, then:

   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   npx supabase functions deploy safe-journey-escalation
   ```

4. Create a Twilio account. In **Edge Functions > Secrets**, add:

   | Name | Value |
   |---|---|
   | `TWILIO_ACCOUNT_SID` | from the Twilio console |
   | `TWILIO_AUTH_TOKEN` | from the Twilio console |
   | `TWILIO_FROM` | your Twilio number, or `whatsapp:+...` for the WhatsApp sandbox |
   | `JOURNEY_CRON_SECRET` | any long random text |

   A Twilio trial account sends SMS only to numbers you have verified in its console. With the
   WhatsApp sandbox, each guardian must first send the join code to the sandbox number.

5. In the **SQL Editor**, give the database job the same address and secret:

   ```sql
   select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co', 'project_url');
   select vault.create_secret('SAME_TEXT_AS_JOURNEY_CRON_SECRET', 'journey_cron_secret');
   ```

## Linked phones

Steps 1 to 3 are enough for codes, alerts and live location while the app is open on the other
phone. It asks the server every 5 seconds. Twilio is not needed.

An alert on a phone where the app is **closed** needs a push, which Expo Go on Android cannot get:

1. `npx eas-cli init` (free Expo account) adds the EAS project id to `app.json`.
2. Android: upload the Firebase service account key with `npx eas-cli credentials` (FCM V1).
   iPhone: needs a paid Apple developer account.
3. Do step 5 above, so that the database job can call the function that sends the push.
4. Install a development build: `npm run android`. It also turns on the voice guide's microphone.

```sql
select started_at, ended_at, push_status, push_attempts from circle_alerts order by started_at desc limit 10;
```

## If no message arrives

```sql
select contact_name, status, attempts, last_error from journey_alerts order by created_at desc limit 10;
select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
select status_code, content, error_msg from net._http_response order by created desc limit 5;
```

## Tests

`npm run test:alert` runs the migrations in a temporary local PostgreSQL and checks the whole path
with a fake Twilio, and the linked phones with a fake push service. It needs PostgreSQL 14 or newer
and Node 22.18 or newer. `npm run test:guide` checks what the voice guide understands and says.
