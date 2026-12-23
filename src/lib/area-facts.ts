// Live facts from OpenStreetMap data: the address of a place, and the police and hospitals near a
// point or a path. Street lights are left out: in five big Indian cities the map knew them for
// 0 to 7% of streets (checked December 2026).
import { findCrimeFigure, type CrimeFigure } from "./crime-data";
import type { MapFacts, Place } from "./voice-guide";

export type LatLng = { lat: number; lng: number };

export async function describePlace(point: LatLng): Promise<{ name: string; crime: CrimeFigure | null }> {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=json&accept-language=en&zoom=16&lat=${point.lat}&lon=${point.lng}`,
    { headers: { "User-Agent": "SecureWay/1.0" }, signal: timeout(10000) }
  );
  if (!res.ok) throw new Error(`Address lookup failed (${res.status})`);
  const { address = {} } = await res.json();
  const local = address.neighbourhood ?? address.suburb ?? address.village ?? address.town;
  const names = [local, address.city ?? address.state_district].filter(Boolean);
  return {
    name: [...new Set(names)].join(", ") || "this place",
    crime: address.country_code === "in" ? findCrimeFigure(address) : null,
  };
}

const STEP = 100; // meters between the points a path is measured from
const REACH = 1000; // of one search along a path; more would hit the service's limit of 50 results

// Null when the map service cannot be reached.
export async function findMapFacts(path: LatLng[], radius: number): Promise<MapFacts | null> {
  const points = densify(path);
  // Every 1.4 km plus the end, so that the circles overlap along the whole path.
  const centers = points.filter((_, i) => i % 14 === 7 || i === points.length - 1);
  try {
    const found = [];
    // One after the other: the free service refuses many searches at once.
    for (const center of centers) found.push(await searchPlaces(center, points.length > 1 ? REACH : radius));
    const byName = new Map<string, Place & { kind: string }>(); // one hospital can be many buildings
    for (const place of found.flat()) {
      const meters = Math.min(...points.map((p) => distance(p, place)));
      const key = `${place.kind} ${place.name}`;
      if (meters <= radius && meters < (byName.get(key)?.meters ?? Infinity)) {
        byName.set(key, { ...place, meters });
      }
    }
    const nearestFirst = [...byName.values()].sort((a, b) => a.meters - b.meters);
    return {
      police: nearestFirst.filter((p) => p.kind === "police"),
      hospitals: nearestFirst.filter((p) => p.kind === "hospital"),
    };
  } catch (err) {
    console.warn("Map facts not available:", err);
    return null;
  }
}

async function searchPlaces({ lat, lng }: LatLng, radius: number) {
  const res = await fetch(
    `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&radius=${radius / 1000}&limit=50&lang=en` +
      `&osm_tag=amenity:police&osm_tag=amenity:hospital`,
    { signal: timeout(10000) }
  );
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  const { features } = await res.json();
  return (features as any[]).map(({ properties, geometry }) => ({
    kind: properties.osm_value as string,
    name: (properties.name ?? (properties.osm_value === "police" ? "Police point" : "Hospital")) as string,
    lat: geometry.coordinates[1] as number,
    lng: geometry.coordinates[0] as number,
  }));
}

// Routes have few points on straight roads, too few to measure a distance from.
function densify(path: LatLng[]): LatLng[] {
  const points = path.slice(0, 1);
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const parts = Math.ceil(distance(a, b) / STEP);
    for (let n = 1; n <= parts; n++) {
      points.push({ lat: a.lat + ((b.lat - a.lat) * n) / parts, lng: a.lng + ((b.lng - a.lng) * n) / parts });
    }
  }
  return points;
}

export function distance(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371000;
}

// React Native has no AbortSignal.timeout.
function timeout(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}
