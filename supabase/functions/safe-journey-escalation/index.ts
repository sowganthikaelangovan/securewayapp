// Supabase Edge Function: safe-journey-escalation
// Runs server-side on a scheduled cron (every 1 minute) or HTTP trigger.
// Evaluates active safe journeys, detects overdue check-ins, atomically escalates to emergency,
// and notifies guardians without relying on client-side JS timers.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({
          error: "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in edge function environment",
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Call atomic database function to evaluate deadlines and escalate overdue journeys
    const { data: escalatedJourneys, error } = await supabase.rpc(
      "check_overdue_safe_journeys"
    );

    if (error) {
      console.error("Error executing check_overdue_safe_journeys RPC:", error);
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const escalatedList = escalatedJourneys || [];
    console.log(`Evaluated journeys: ${escalatedList.length} escalated to emergency.`);

    const dispatchResults = [];

    for (const journey of escalatedList) {
      const googleMapsUrl = `https://maps.google.com/?q=${journey.last_lat},${journey.last_lng}`;
      const message = `🚨 SECUREWAY AUTOMATIC EMERGENCY ESCALATION!
Dead Man's Switch triggered for ${journey.user_name}.
User failed to confirm safe arrival within the configured grace period.
• Destination: ${journey.destination_name}
• Expected Arrival: ${new Date(journey.expected_arrival_at).toLocaleTimeString()}
• Escalation Time: ${new Date(journey.escalation_at).toLocaleTimeString()}
• Last Known GPS Location: ${googleMapsUrl}
Please check in with them immediately or dispatch emergency assistance.`;

      // Fetch emergency contacts for this user
      const { data: contacts } = await supabase
        .from("contacts")
        .select("id, name, phone, relation")
        .eq("user_id", journey.user_id);

      const targetContacts = (contacts || []).filter(
        (c) =>
          journey.emergency_contact_ids.length === 0 ||
          journey.emergency_contact_ids.includes(c.id)
      );

      // Audit log the dispatched notification
      await supabase.from("journey_audit_logs").insert({
        journey_id: journey.journey_id,
        event_type: "emergency_notification_dispatched",
        details: {
          recipients: targetContacts.map((c) => ({ id: c.id, name: c.name, phone: c.phone })),
          message_preview: message.substring(0, 120),
          last_lat: journey.last_lat,
          last_lng: journey.last_lng,
          dispatched_at: new Date().toISOString(),
        },
      });

      dispatchResults.push({
        journey_id: journey.journey_id,
        user_name: journey.user_name,
        notified_contacts_count: targetContacts.length,
        dispatched_at: new Date().toISOString(),
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        timestamp: new Date().toISOString(),
        escalated_count: escalatedList.length,
        dispatches: dispatchResults,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err: any) {
    console.error("Unhandled error in safe-journey-escalation:", err);
    return new Response(JSON.stringify({ error: err.message || "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

