import assert from "node:assert/strict";
import { test } from "node:test";
import { findCrimeFigure } from "../src/lib/crime-data.ts";
import { areaReply, crimeText, nearestStation, parseCommand, routeReply } from "../src/lib/voice-guide.ts";

const route = (place) => ({ kind: "route", place });
const area = (place) => ({ kind: "area", place });

test("understands what people say", () => {
  const cases = {
    "Take me to MG Road": route("mg road"),
    "safe route to Cubbon Park please": route("cubbon park"),
    "How do I get to the railway station from here?": route("railway station"),
    "I want to go to Koramangala": route("koramangala"),
    "is it safe to walk to St. Mary's Church": route("st mary's church"),
    "help me go to Chennai Central": route("chennai central"),
    "Is this area safe?": area(null),
    "is it safe here": area(null),
    "what's happening around me": area(null),
    "what is happening in this region": area(null),
    "Is Indiranagar safe at night?": area("indiranagar"),
    "crime in T Nagar": area("t nagar"),
    "tell me about Anna Nagar": area("anna nagar"),
    "is there harassment crime in Whitefield": area("whitefield"),
    "take me to the nearest police station": { kind: "nearest", what: "police" },
    "hospital near me": { kind: "nearest", what: "hospital" },
    "please take me home": route("home"),
    "Start": { kind: "start" },
    "take me there": { kind: "start" },
    "someone is following me": { kind: "emergency" },
    "help me": { kind: "emergency" },
    "sing a song": { kind: "unknown" },
    "": { kind: "unknown" },
  };
  for (const [speech, expected] of Object.entries(cases)) {
    assert.deepEqual(parseCommand(speech), expected, speech);
  }
});

test("finds the official figure for the right place only", () => {
  const bengaluru = findCrimeFigure({ city: "Bengaluru", state: "Karnataka" });
  assert.deepEqual([bengaluru.level, bengaluru.cases2023, bengaluru.rate], ["city", 4870, 120]);
  assert.equal(findCrimeFigure({ city: "New Delhi", state: "Delhi" }).cases2023, 13366);
  const salem = findCrimeFigure({ state: "Tamil Nadu" });
  assert.deepEqual([salem.place, salem.level, salem.rate], ["Tamil Nadu", "state", 23.2]);
  assert.equal(findCrimeFigure({ city: "Hyderabad", state: "Sindh" }), null);
  assert.equal(findCrimeFigure({}), null);
});

test("compares with the average and names the level", () => {
  const text = crimeText(findCrimeFigure({ city: "Bengaluru", state: "Karnataka" }));
  assert.match(text, /4,870 crimes against women, up from 3,924/);
  assert.match(text, /120 for every 1 lakh women, higher than the average of 19 big cities, 95/);
  assert.match(text, /whole city, not for one street/);
  assert.match(crimeText(findCrimeFigure({ state: "Tamil Nadu" })), /down from 9,207.*lower than the average for India/);
  assert.match(crimeText(null), /no official crime figures/);
});

test("says what it could not check, and never calls a place safe", () => {
  const facts = { police: [], hospitals: [] };
  const police = [{ name: "Ashok Nagar", meters: 420 }];
  const said = [
    areaReply("Here", null, facts),
    areaReply("Here", null, null),
    routeReply("MG Road", [
      { distanceKm: 1.2, durationMins: 15, facts },
      { distanceKm: 1.3, durationMins: 17, facts: { ...facts, police } },
    ], null),
    routeReply("Airport", [{ distanceKm: 32, durationMins: 400, facts: null }], null, facts),
  ];
  assert.match(said[0], /shows no police close by/);
  assert.match(said[1], /could not check the map/);
  assert.match(said[2], /1\.2 kilometres away, about 15 minutes on foot.*no police points.*Route 2 passes more police/);
  assert.match(said[3], /long walk.*Near Airport, I found no police points/);
  for (const text of said) assert.doesNotMatch(text, /\bsafe(st|r)?\b/i);
});

test("prefers a police station over a nearer office", () => {
  const [office, station] = [{ name: "Director General of Police" }, { name: "Ashok Nagar Police Station" }];
  assert.equal(nearestStation([office, station]), station);
  assert.equal(nearestStation([office]), office);
  assert.equal(nearestStation([]), undefined);
});
