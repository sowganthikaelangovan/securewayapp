// Supabase Edge Function: safe-journey-escalation
// Called by the database job run_journey_watch() when Safe Journey alerts are waiting.
// The database decides who is overdue; this function only delivers the messages.

import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatchAlerts } from "./dispatch.ts";

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing secret ${name}`);
  return value;
}

Deno.serve(async (req) => {
  try {
    if (req.headers.get("x-cron-secret") !== requireEnv("JOURNEY_CRON_SECRET")) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const twilio = {
      accountSid: requireEnv("TWILIO_ACCOUNT_SID"),
      authToken: requireEnv("TWILIO_AUTH_TOKEN"),
      from: requireEnv("TWILIO_FROM"),
    };
    const supabase = createClient(
      requireEnv("SUPABASE_URL"),
      requireEnv("SUPABASE_SERVICE_ROLE_KEY")
    );

    const result = await dispatchAlerts(async (name, args) => {
      const { data, error } = await supabase.rpc(name, args);
      if (error) throw new Error(`${name}: ${error.message}`);
      return data;
    }, twilio);

    console.log(`Journey alerts: ${result.sent} sent, ${result.failed} failed`);
    return Response.json(result);
  } catch (err) {
    console.error("safe-journey-escalation failed:", err);
    return Response.json({ error: "Alert dispatch failed" }, { status: 500 });
  }
});
