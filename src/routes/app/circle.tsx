import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { MapPin, Navigation, Smartphone } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useSecureway } from "@/lib/secureway-store";
import {
  createCircleCode,
  describeAlertLocation,
  endCircleAlert,
  formatCode,
  joinCircle,
  leaveCircle,
  useCircle,
  type CircleAlert,
} from "@/lib/circle-store";
import { mapEmbedUrl } from "@/lib/maps-service";

export const Route = createFileRoute("/app/circle")({
  head: () => ({ meta: [{ title: "Linked phones · SecureWay" }] }),
  component: CirclePage,
});

const card = "rounded-3xl bg-card border border-border p-5 shadow-card";
const input = "w-full rounded-2xl border border-border bg-background px-4 py-3 focus:outline-none focus:ring-2 focus:ring-info/50";
const primary = "w-full rounded-full bg-foreground text-background py-3 font-medium disabled:opacity-50";
const secondary = "w-full rounded-full border border-border bg-card py-3 font-medium disabled:opacity-50";

function CirclePage() {
  const { user } = useSecureway();
  const { circle, offline } = useCircle();
  const [name, setName] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const myName = (name ?? user?.name ?? "").trim();
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell title="Linked phones">
      <div className="space-y-5">
        {circle?.alerts.map((a) => (
          <AlertCard key={a.id} alert={a} offline={offline} onStop={() => run(endCircleAlert)} />
        ))}

        {error && (
          <p role="alert" className="rounded-2xl bg-destructive/15 border border-destructive/30 p-3.5 text-sm text-destructive">
            {error}
          </p>
        )}
        {offline && <p className="text-sm text-muted-foreground">No connection to the server. Trying again.</p>}

        {circle ? (
          <>
            <div className={card}>
              <p className="font-semibold">Phones in your group</p>
              <ul className="mt-3 space-y-2">
                {circle.members.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 rounded-2xl bg-muted/60 px-4 py-3">
                    <Smartphone className="size-4 text-muted-foreground" />
                    {m.name}
                    {m.me && <span className="text-sm text-muted-foreground">(this phone)</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-muted-foreground">
                They see your location only while your alert is on.
              </p>
            </div>

            <div className={card}>
              {circle.code && (
                <div className="mb-4 text-center">
                  <p className="text-sm text-muted-foreground">Type this code on the other phone. It works for 15 minutes.</p>
                  <p className="mt-2 font-mono text-3xl font-bold tracking-widest">{formatCode(circle.code)}</p>
                </div>
              )}
              <button disabled={busy} onClick={() => run(() => createCircleCode(myName))} className={circle.code ? secondary : primary}>
                {circle.code ? "Make a new code" : "Add a phone"}
              </button>
            </div>

            <button
              disabled={busy}
              onClick={() => confirm("Unlink this phone? The others will no longer get your alerts.") && run(leaveCircle)}
              className="w-full py-2 text-sm text-destructive"
            >
              Unlink this phone
            </button>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Link up to 5 phones. When one presses SOS, the others get an alert and see where that person is.
            </p>
            <label className="block text-sm font-medium">
              Your name, as the others will see it
              <input className={`${input} mt-2`} value={name ?? user?.name ?? ""} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className={card}>
              <p className="font-semibold">First phone</p>
              <button disabled={busy || !myName} onClick={() => run(() => createCircleCode(myName))} className={`${primary} mt-3`}>
                Make a code
              </button>
            </div>
            <form
              className={card}
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => joinCircle(code, myName));
              }}
            >
              <label className="block font-semibold">
                Other phones
                <input
                  className={`${input} mt-3 font-mono uppercase tracking-widest`}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="AB12-CD34"
                  autoComplete="off"
                />
              </label>
              <button disabled={busy || !myName || !code.trim()} className={`${primary} mt-3`}>
                Link this phone
              </button>
            </form>
          </>
        )}
      </div>
    </AppShell>
  );
}

function AlertCard({ alert, offline, onStop }: { alert: CircleAlert; offline: boolean; onStop: () => void }) {
  const { lat, lng } = alert;
  return (
    <section className="rounded-3xl overflow-hidden border-2 border-emergency bg-card shadow-card">
      <div className="bg-emergency text-emergency-foreground px-5 py-3 font-semibold">
        {alert.mine ? "Your alert is on" : `${alert.name} needs help`}
      </div>
      {lat !== null && lng !== null && (
        <iframe title={`Map of where ${alert.name} is`} src={mapEmbedUrl({ lat, lng })} className="h-64 w-full border-0" />
      )}
      <div className="p-5 space-y-3">
        <p className="flex items-center gap-2 text-sm">
          <MapPin className="size-4 shrink-0" /> {describeAlertLocation(alert)}
          {offline && " No connection, so this may be old."}
        </p>
        {alert.mine ? (
          <button onClick={onStop} className={secondary}>I'm safe, stop the alert</button>
        ) : (
          <div className="flex gap-2">
            {lat !== null && (
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`}
                target="_blank"
                rel="noreferrer"
                className={`${primary} inline-flex items-center justify-center gap-2`}
              >
                <Navigation className="size-4" /> Go there
              </a>
            )}
            <a href="tel:112" className={`${secondary} text-center`}>Call 112</a>
          </div>
        )}
      </div>
    </section>
  );
}
