// What the voice guide understands and says. Plain functions, so tests can run them in Node.
// It only repeats facts it was given: it never calls a street or a route "safe".
import type { CrimeFigure } from "./crime-data";

export type Command =
  | { kind: "route"; place: string }
  | { kind: "nearest"; what: "police" | "hospital" }
  | { kind: "area"; place: string | null } // null: where the user is
  | { kind: "start" }
  | { kind: "emergency" }
  | { kind: "unknown" };

const HERE = /^(here|my (area|place|location|region)|(this|the|our) (area|place|region|street|road|location)|me)$/;

const cleanPlace = (text: string) =>
  text
    .replace(/\b(please|right now|now|tonight|today|safely|from here|on foot|by walk(ing)?)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^the /, "");

export function parseCommand(speech: string): Command {
  const text = speech
    .toLowerCase()
    .replace(/[?!.,]+(?=\s|$)/g, " ")
    .replace(/\b(at night|in the (night|evening|morning)|after dark|late night)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (/\b(emergency|sos|being followed|attacked|(following|attacking|harassing|touching|chasing) me)\b/.test(text)) {
    return { kind: "emergency" };
  }
  if (/^(ok(ay)? |yes )?(start|go|let'?s go|take me( there)?|start (walking|navigation|the route))( now| please)*$/.test(text)) {
    return { kind: "start" };
  }

  const nearest = /\b(nearest|closest|nearby|near me)\b/.test(text) && /\b(police|hospital)\b/.exec(text);
  if (nearest) return { kind: "nearest", what: nearest[1] as "police" | "hospital" };

  if (/\b(take|bring|drop|get|guide) me (back )?home\b|^(i want to )?go (back )?home$/.test(text)) {
    return { kind: "route", place: "home" };
  }

  const asksAboutArea = /\b(safe|unsafe|safety|danger|dangerous|crimes?|happening|report|sensitive|risky?)\b/.test(text);
  const route =
    /\b(?:take|guide|bring|drop|walk|get|navigate|directions?|route|routes|way|go|going|path) (?:me )?(?:to|towards|for) (.+)$/.exec(text);
  if (route) {
    // "is it safe to go to X" asks for the way there too, and the answer includes the area.
    const place = cleanPlace(route[1]);
    if (place) return { kind: "route", place };
  }

  if (asksAboutArea || /^(tell me )?(about|what about|how is)\b/.test(text)) {
    const named =
      /\b(?:in|at|near|around|about|of|for) (.+?)(?: (?:is )?(?:safe|unsafe|dangerous|risky|sensitive).*)?$/.exec(text) ??
      /\b(?:is|how safe is|how is) (.+?)(?: (?:a )?(?:very )?(?:safe|unsafe|dangerous|risky|sensitive).*)?$/.exec(text);
    const place = named ? cleanPlace(named[1]) : "";
    const isHere = !place || HERE.test(place) || /^(it|there|that)\b/.test(place) || /\bhere\b/.test(place);
    return { kind: "area", place: isHere ? null : place };
  }
  if (/\bhelp\b/.test(text)) return { kind: "emergency" };
  return { kind: "unknown" };
}

export type Place = { name: string; meters: number; lat: number; lng: number };
// What OpenStreetMap knows. "Not on the map" does not mean "not there".
export type MapFacts = { police: Place[]; hospitals: Place[] };

export const EMERGENCY_REPLY =
  "If you are in danger, call 112 now, or press the red SOS button. I cannot call for you.";
export const UNKNOWN_REPLY =
  "I did not get that. Say, take me to, and a place name. Or, is this area safe?";

const number = (n: number) => n.toLocaleString("en-IN");
export const distanceText = (meters: number) =>
  meters < 950 ? `${Math.max(10, Math.round(meters / 10) * 10)} m` : `${(meters / 1000).toFixed(1)} km`;
const spokenDistance = (meters: number) =>
  distanceText(meters).replace(" km", " kilometres").replace(" m", " metres");

export const isAboveAverage = (crime: CrimeFigure) => crime.rate > crime.averageRate;

export function crimeText(crime: CrimeFigure | null): string {
  if (!crime) return "I have no official crime figures for this place.";
  const compare =
    crime.rate > crime.averageRate * 1.1
      ? "higher than"
      : crime.rate < crime.averageRate * 0.9
        ? "lower than"
        : "close to";
  const average = crime.level === "city" ? "the average of 19 big cities" : "the average for India";
  const trend =
    crime.cases2023 > crime.cases2022 ? "up from" : crime.cases2023 < crime.cases2022 ? "down from" : "the same as";
  return (
    `In 2023, police in ${crime.place} recorded ${number(crime.cases2023)} crimes against women, ` +
    `${trend} ${number(crime.cases2022)} the year before. ` +
    `That is ${Math.round(crime.rate)} for every 1 lakh women, ${compare} ${average}, ${Math.round(crime.averageRate)}. ` +
    `This is for the whole ${crime.level}, not for one street.`
  );
}

export const LIGHTS_UNKNOWN = "Not known. Maps have almost no street light data for India.";

const nearestText = (what: string, places: Place[]) =>
  places.length > 0
    ? `Nearest ${what} on the map: ${places[0].name}, ${spokenDistance(places[0].meters)} away.`
    : `The map shows no ${what} close by.`;

const NO_MAP_FACTS = "I could not check the map for police and hospitals just now.";

// Mapped police places include offices, where nobody may be at the door.
export const nearestStation = (police: Place[]): Place | undefined =>
  police.find((p) => /station|chowk[iy]|outpost|thana/i.test(p.name)) ?? police[0];

export function areaReply(name: string, crime: CrimeFigure | null, facts: MapFacts | null): string {
  const help = facts
    ? [nearestText("police", facts.police), nearestText("hospital", facts.hospitals)].join(" ")
    : NO_MAP_FACTS;
  return `About ${name}. ${crimeText(crime)} ${help}`;
}

export const LONG_WALK_KM = 5;

export function routeReply(
  name: string,
  routes: { distanceKm: number; durationMins: number; facts: MapFacts | null }[],
  crime: CrimeFigure | null,
  destFacts: MapFacts | null = null // for a long way, where the path itself is not checked
): string {
  const [first, ...others] = routes;
  const count = (n: number, what: string) => `${n === 0 ? "no" : n} ${what}${n === 1 ? "" : "s"}`;
  const isLong = first.distanceKm > LONG_WALK_KM;
  const parts = [
    `${name} is ${first.distanceKm} kilometres away` +
      (isLong ? ". That is a long walk. A cab or bus is better." : `, about ${first.durationMins} minutes on foot.`),
  ];
  const facts = first.facts ?? destFacts;
  if (facts) {
    parts.push(
      `${first.facts ? "Close to route 1" : `Near ${name}`}, I found ` +
        `${count(facts.police.length, "police point")} and ${count(facts.hospitals.length, "hospital")} on the map.`
    );
    const better = others.findIndex((r) => r.facts && r.facts.police.length > facts.police.length);
    if (better >= 0) parts.push(`Route ${better + 2} passes more police points.`);
  } else {
    parts.push(NO_MAP_FACTS);
  }
  parts.push(crimeText(crime), "Say start, or press start, to open the map.");
  return parts.join(" ");
}
