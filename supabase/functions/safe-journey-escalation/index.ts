// Supabase Edge Function: safe-journey-escalation
// Called by the database job run_journey_watch() when messages or pushes are waiting.
// The database decides who is overdue; this function only delivers.

import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatchAlerts, dispatchPushes, type Rpc } from "./dispatch.ts";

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

    const supabase = createClient(
      requireEnv("SUPABASE_URL"),
      requireEnv("SUPABASE_SERVICE_ROLE_KEY")
    );
    const rpc: Rpc = async (name, args) => {
      const { data, error } = await supabase.rpc(name, args);
      if (error) throw new Error(`${name}: ${error.message}`);
      return data;
    };
    const sendMessages = async () =>
      dispatchAlerts(rpc, {
        accountSid: requireEnv("TWILIO_ACCOUNT_SID"),
        authToken: requireEnv("TWILIO_AUTH_TOKEN"),
        from: requireEnv("TWILIO_FROM"),
      });

    // Independent: a Twilio problem must not stop the pushes, nor the other way round.
    const [messages, pushes] = await Promise.allSettled([sendMessages(), dispatchPushes(rpc)]);
    for (const result of [messages, pushes]) {
      if (result.status === "rejected") console.error("safe-journey-escalation failed:", result.reason);
    }
    const ok = messages.status === "fulfilled" && pushes.status === "fulfilled";
    console.log("Journey messages:", messages, "Pushes:", pushes);
    return Response.json(
      {
        messages: messages.status === "fulfilled" ? messages.value : "failed",
        pushes: pushes.status === "fulfilled" ? pushes.value : "failed",
      },
      { status: ok ? 200 : 500 }
    );
  } catch (err) {
    console.error("safe-journey-escalation failed:", err);
    return Response.json({ error: "Alert dispatch failed" }, { status: 500 });
  }
});
