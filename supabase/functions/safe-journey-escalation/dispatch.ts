// Sends queued Safe Journey messages and linked-phone pushes. No Deno or npm imports, so tests can run it in Node.

export type AlertJob = {
  alert_id: string;
  phone: string;
  user_name: string | null;
  user_phone: string | null;
  destination_name: string;
  expected_arrival_at: string;
  last_lat: number;
  last_lng: number;
  last_location_at: string;
  asked_for_help: boolean;
};

export type TwilioConfig = { accountSid: string; authToken: string; from: string };

export type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
  });

// Plain text without emoji: an emoji more than doubles the number of billed SMS parts.
export function buildMessage(job: AlertJob): string {
  const name = job.user_name || "A SecureWay user";
  const who = job.user_phone ? `${name} (${job.user_phone})` : name;
  const destination = job.destination_name.slice(0, 60);
  const what = job.asked_for_help
    ? `${who} asked for help on the way to ${destination}.`
    : `${who} has not confirmed safe arrival at ${destination}, expected ${formatTime(job.expected_arrival_at)}.`;
  return (
    `SecureWay ALERT: ${what} ` +
    `Last location at ${formatTime(job.last_location_at)}: ` +
    `https://maps.google.com/?q=${job.last_lat},${job.last_lng} ` +
    `Call them now. Emergency: 112.`
  );
}

async function sendMessage(
  twilio: TwilioConfig,
  phone: string,
  body: string,
  fetchFn: typeof fetch
): Promise<string> {
  // A "whatsapp:+..." sender (e.g. the Twilio sandbox) needs the same prefix on the recipient.
  const to = twilio.from.startsWith("whatsapp:") ? `whatsapp:${phone}` : phone;
  const res = await fetchFn(
    `https://api.twilio.com/2010-04-01/Accounts/${twilio.accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${twilio.accountSid}:${twilio.authToken}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: to, From: twilio.from, Body: body }).toString(),
      signal: AbortSignal.timeout(15000),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${data.message ?? "send failed"}`);
  return data.sid;
}

export async function dispatchAlerts(
  rpc: Rpc,
  twilio: TwilioConfig,
  fetchFn: typeof fetch = fetch
): Promise<{ sent: number; failed: number }> {
  const jobs = (await rpc("claim_journey_alerts", {})) as AlertJob[];

  const results = await Promise.all(
    jobs.map(async (job) => {
      let providerId: string | null = null;
      let error: string | null = null;
      try {
        providerId = await sendMessage(twilio, job.phone, buildMessage(job), fetchFn);
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      await rpc("finish_journey_alert", {
        p_alert_id: job.alert_id,
        p_provider_id: providerId,
        p_error: error,
      });
      return error === null;
    })
  );

  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent };
}

type PushJob = { alert_id: string; sender_name: string; tokens: string[] };

// Expo's push service is free and needs no key: a push token only works for its own phone.
async function sendPush(job: PushJob, fetchFn: typeof fetch): Promise<void> {
  const res = await fetchFn("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(
      job.tokens.map((to) => ({
        to,
        title: `${job.sender_name} needs help`,
        body: "Open SecureWay to see where they are.",
        sound: "default",
        priority: "high",
        channelId: "alerts",
      }))
    ),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Expo push ${res.status}`);

  const { data } = (await res.json()) as { data: { status: string; message?: string }[] };
  const errors = data.filter((ticket) => ticket.status !== "ok");
  if (errors.length > 0) console.error("Expo push refused:", errors);
  // Trying again would repeat the push on the phones that did get it.
  if (errors.length === data.length) throw new Error("Expo push refused for every phone");
}

export async function dispatchPushes(
  rpc: Rpc,
  fetchFn: typeof fetch = fetch
): Promise<{ sent: number; failed: number }> {
  const jobs = (await rpc("claim_circle_pushes", {})) as PushJob[];

  const results = await Promise.all(
    jobs.map(async (job) => {
      let ok = true;
      try {
        if (job.tokens.length > 0) await sendPush(job, fetchFn);
      } catch (err) {
        console.error("Push failed:", err);
        ok = false;
      }
      await rpc("finish_circle_push", { p_alert_id: job.alert_id, p_ok: ok });
      return ok;
    })
  );

  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent };
}
