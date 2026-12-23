import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ExternalLink, Loader2, Mic, Navigation } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { CRIME_SOURCE, CRIME_SOURCE_URL } from "@/lib/crime-data";
import { useVoiceGuide, type GuideReport } from "@/lib/use-voice-guide";
import { distanceText, isAboveAverage, LIGHTS_UNKNOWN, LONG_WALK_KM, type MapFacts } from "@/lib/voice-guide";

export const Route = createFileRoute("/app/guide")({
  head: () => ({ meta: [{ title: "Voice guide · SecureWay" }] }),
  component: GuidePage,
});

const EXAMPLES = ["Is this area safe?", "Nearest police station", "Nearest hospital"];
const card = "rounded-3xl bg-card border border-border p-5 shadow-card";

function GuidePage() {
  const guide = useVoiceGuide((url) => !!window.open(url, "_blank"));
  const [typed, setTyped] = useState("");
  const busy = guide.status !== "idle";

  return (
    <AppShell title="Voice guide">
      <div className="space-y-5">
        <div className="grid place-items-center gap-3 pt-2">
          <button
            onClick={guide.listenAndAsk}
            disabled={!guide.hasMicrophone || busy}
            aria-label="Speak"
            className={`size-28 rounded-full grid place-items-center bg-info text-info-foreground shadow-card disabled:opacity-50 ${guide.status === "listening" ? "animate-pulse" : ""}`}
          >
            {guide.status === "thinking" ? <Loader2 className="size-10 animate-spin" /> : <Mic className="size-10" />}
          </button>
          <p className="text-sm text-muted-foreground" role="status">
            {guide.status === "listening"
              ? "Listening..."
              : guide.status === "thinking"
                ? "Checking the map and police figures..."
                : guide.hasMicrophone
                  ? "Tap and speak"
                  : "This browser cannot listen. Type below."}
          </p>
        </div>

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void guide.ask(typed);
            setTyped("");
          }}
        >
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            aria-label="Type a question"
            placeholder="Or type a question"
            className="flex-1 min-w-0 rounded-2xl border border-border bg-card px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-info/50"
          />
          <button disabled={busy || !typed.trim()} className="rounded-2xl bg-info text-info-foreground px-4 text-sm font-semibold disabled:opacity-50">
            Ask
          </button>
        </form>

        {!guide.heard && !guide.reply && (
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((text) => (
              <button key={text} onClick={() => guide.ask(text)} className="rounded-full border border-border bg-card px-3.5 py-2 text-sm">
                {text}
              </button>
            ))}
          </div>
        )}

        {guide.heard && <p className="text-sm text-muted-foreground">You: “{guide.heard}”</p>}
        {guide.reply && (
          <p className={card} aria-live="polite">
            {guide.reply}
          </p>
        )}
        {guide.report && <Report report={guide.report} />}
      </div>
    </AppShell>
  );
}

function Report({ report: { name, crime, facts, routes, newsUrl } }: { report: GuideReport }) {
  return (
    <>
      {routes.map((route) => (
        <section key={route.id} className={card}>
          <h2 className="font-semibold">{route.name}</h2>
          <p className="text-sm text-muted-foreground">
            {route.distance}
            {route.distanceKm <= LONG_WALK_KM && `, ${route.duration} on foot`}
          </p>
          {route.facts && <Facts facts={route.facts} />}
          <a
            href={route.url}
            target="_blank"
            rel="noreferrer"
            className="mt-4 flex items-center justify-center gap-2 rounded-full bg-foreground text-background py-2.5 text-sm font-medium"
          >
            <Navigation className="size-4" /> Start in Google Maps
          </a>
        </section>
      ))}
      {routes.length > 0 && (
        <Link to="/app/journey" className="block rounded-full border border-border bg-card py-3 text-center text-sm font-medium">
          Turn on Safe Journey for this trip
        </Link>
      )}

      {facts && (
        <section className={card}>
          <h2 className="font-semibold">Around {name}</h2>
          <Facts facts={facts} />
        </section>
      )}

      {crime && (
        <section className={`${card} ${isAboveAverage(crime) ? "border-emergency/50" : ""}`}>
          <h2 className="font-semibold">Crimes against women, {crime.place}</h2>
          <p className="mt-2 text-3xl font-semibold">{crime.rate}</p>
          <p className="text-sm text-muted-foreground">
            per 1 lakh women in 2023. {crime.level === "city" ? "19 big cities" : "India"} average: {crime.averageRate}.
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            For the whole {crime.level}. A higher figure can also mean that more women report crimes.{" "}
            <a href={CRIME_SOURCE_URL} target="_blank" rel="noreferrer" className="underline">
              Source: {CRIME_SOURCE}
            </a>
          </p>
        </section>
      )}

      <a href={newsUrl} target="_blank" rel="noreferrer" className={`${card} flex items-center justify-between text-sm font-medium`}>
        Crime news from the last 7 days <ExternalLink className="size-4" />
      </a>
      <p className="text-xs text-muted-foreground">
        Map facts © OpenStreetMap contributors. The map can miss places. Google Maps may change a route.
      </p>
    </>
  );
}

function Facts({ facts }: { facts: MapFacts }) {
  return (
    <dl className="mt-3 space-y-2 text-sm">
      {([["Police", facts.police], ["Hospitals", facts.hospitals]] as const).map(([label, places]) => (
        <div key={label}>
          <dt className="font-medium">{label}</dt>
          <dd className="text-muted-foreground">
            {places.length === 0
              ? "None on the map"
              : places.slice(0, 4).map((p) => `${p.name} (${distanceText(p.meters)})`).join(", ")}
            {places.length > 4 && ` and ${places.length - 4} more`}
          </dd>
        </div>
      ))}
      <div>
        <dt className="font-medium">Street lights</dt>
        <dd className="text-muted-foreground">{LIGHTS_UNKNOWN}</dd>
      </div>
    </dl>
  );
}
