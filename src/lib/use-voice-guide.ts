// The voice guide's conversation, shared by the web page and the phone screen.
import { useEffect, useRef, useState } from "react";
import { describePlace, findMapFacts, type LatLng } from "./area-facts";
import type { CrimeFigure } from "./crime-data";
import { getCurrentLiveLocation } from "./location-service";
import { calculateSafeRoutes, directionsUrl, searchLocationCoordinates, type ComputedRoute } from "./maps-service";
import { canListen, listen, speak, stopSpeaking } from "./speech";
import {
  areaReply,
  EMERGENCY_REPLY,
  LONG_WALK_KM,
  nearestStation,
  parseCommand,
  routeReply,
  UNKNOWN_REPLY,
  type MapFacts,
} from "./voice-guide";

export type GuideRoute = ComputedRoute & { facts: MapFacts | null; url: string };
export type GuideReport = {
  name: string;
  crime: CrimeFigure | null;
  facts: MapFacts | null; // around one place; short routes carry their own
  routes: GuideRoute[];
  newsUrl: string;
};
type Status = "idle" | "listening" | "thinking";

const AREA_RADIUS = 2000;
const PATH_RADIUS = 300;
const MAX_ROUTES = 2;

const newsUrl = (name: string) =>
  `https://news.google.com/search?${new URLSearchParams({ q: `${name} crime when:7d`, hl: "en-IN", gl: "IN", ceid: "IN:en" })}`;

async function locate(): Promise<LatLng> {
  const here = await getCurrentLiveLocation();
  if (!here) throw new Error("I cannot find your location. Turn on location, then ask again.");
  return here;
}

async function find(place: string, near?: LatLng) {
  const found = await searchLocationCoordinates(place, near);
  if (!found) throw new Error(`I could not find ${place} on the map. Try a fuller name, with the city.`);
  return found;
}

const placeOrFallback = (point: LatLng, name: string) =>
  describePlace(point).catch((err) => {
    console.warn("Address lookup failed:", err);
    return { name, crime: null };
  });

async function reportArea(place: string | null): Promise<[string, GuideReport]> {
  // A named place can be reported without knowing where the user is.
  const near = place ? ((await getCurrentLiveLocation()) ?? undefined) : await locate();
  const point = place ? await find(place, near) : near!;
  const [{ name, crime }, facts] = await Promise.all([
    placeOrFallback(point, place ?? "this place"),
    findMapFacts([point], AREA_RADIUS),
  ]);
  return [areaReply(name, crime, facts), { name, crime, facts, routes: [], newsUrl: newsUrl(name) }];
}

async function reportRoute(origin: LatLng, dest: LatLng, title: string): Promise<[string, GuideReport]> {
  const [computed, { name, crime }] = await Promise.all([
    calculateSafeRoutes(origin, dest),
    placeOrFallback(dest, title),
  ]);
  const isLong = computed[0].distanceKm > LONG_WALK_KM;
  const [facts, routes] = await Promise.all([
    isLong ? findMapFacts([dest], AREA_RADIUS) : null,
    Promise.all(
      computed.slice(0, MAX_ROUTES).map(async (route, index): Promise<GuideRoute> => {
        const path = route.routeCoordinates.map(([lng, lat]) => ({ lat, lng }));
        const middle = path[Math.floor(path.length / 2)];
        return {
          ...route,
          facts: isLong ? null : await findMapFacts(path, PATH_RADIUS),
          url: directionsUrl(origin, dest, !isLong, index > 0 ? middle : undefined),
        };
      })
    ),
  ]);
  return [
    routeReply(title, routes, crime, facts),
    { name: title, crime, facts, routes, newsUrl: newsUrl(name) },
  ];
}

// `open` shows a link and says whether it could: browsers block pop-ups without a click.
export function useVoiceGuide(open: (url: string) => boolean) {
  const [status, setStatus] = useState<Status>("idle");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [report, setReport] = useState<GuideReport | null>(null);
  const [hasMicrophone, setHasMicrophone] = useState(false);
  const turn = useRef(0); // only the newest question may answer

  useEffect(() => {
    void canListen().then(setHasMicrophone);
    return () => {
      turn.current++;
      stopSpeaking();
    };
  }, []);

  const say = (text: string) => {
    setReply(text);
    speak(text.replaceAll("112", "1 1 2"));
  };

  const answer = async (text: string): Promise<[string, GuideReport | null]> => {
    const command = parseCommand(text);
    switch (command.kind) {
      case "emergency":
        return [EMERGENCY_REPLY, null];
      case "unknown":
        return [UNKNOWN_REPLY, report];
      case "start": {
        const route = report?.routes[0];
        if (!route) return ["Tell me where to go first. Say, take me to, and a place name.", report];
        return [open(route.url) ? "Opening the map." : "Press start on route 1 to open the map.", report];
      }
      case "area":
        return reportArea(command.place);
      case "nearest": {
        const origin = await locate();
        const facts = await findMapFacts([origin], AREA_RADIUS);
        if (!facts) throw new Error("I could not check the map just now. Try again, or call 112 if you need help.");
        const target = command.what === "police" ? nearestStation(facts.police) : facts.hospitals[0];
        if (!target) throw new Error(`The map shows no ${command.what} within 2 kilometres. Call 112 if you need help.`);
        return reportRoute(origin, target, target.name);
      }
      case "route": {
        if (/^(my )?(home|house|office|work)$/.test(command.place)) {
          throw new Error(`I do not know where your ${command.place.replace("my ", "")} is. Say the street or area.`);
        }
        const origin = await locate();
        const dest = await find(command.place, origin);
        return reportRoute(origin, dest, dest.formattedAddress.split(",").slice(0, 2).join(","));
      }
    }
  };

  const ask = async (text: string) => {
    if (!text.trim()) return;
    const mine = ++turn.current;
    stopSpeaking();
    setHeard(text);
    setReply("");
    setStatus("thinking");
    try {
      const [spoken, nextReport] = await answer(text);
      if (mine !== turn.current) return;
      setReport(nextReport);
      say(spoken);
    } catch (err) {
      if (mine !== turn.current) return;
      setReport(null);
      say(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      if (mine === turn.current) setStatus("idle");
    }
  };

  const listenAndAsk = async () => {
    const mine = ++turn.current;
    stopSpeaking(); // or it would hear itself
    setStatus("listening");
    try {
      const text = await listen();
      if (mine === turn.current) await ask(text);
    } catch (err) {
      if (mine !== turn.current) return;
      setReply((err as Error).message);
      setStatus("idle");
    }
  };

  return { status, heard, reply, report, hasMicrophone, ask, listenAndAsk };
}
