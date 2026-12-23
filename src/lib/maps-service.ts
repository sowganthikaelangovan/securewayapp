// Place search (Photon first) and walking routes (Mapbox first), each with fallbacks.
// Routes carry no safety score: none of these services knows how safe a street is.

export type ComputedRoute = {
  id: string;
  name: string;
  distance: string;
  distanceKm: number;
  duration: string;
  durationMins: number;
  routeCoordinates: [number, number][]; // [lng, lat]
  steps: { instruction: string; distance: string }[];
  startAddress: string;
  endAddress: string;
};

type LatLng = { lat: number; lng: number };

// Opens Google Maps at a route. `via` keeps it on an alternative route instead of its own choice.
export function directionsUrl(origin: LatLng, dest: LatLng, walking = true, via?: LatLng): string {
  const params = new URLSearchParams({
    api: "1",
    origin: `${origin.lat},${origin.lng}`,
    destination: `${dest.lat},${dest.lng}`,
  });
  if (walking) params.set("travelmode", "walking");
  if (via) params.set("waypoints", `${via.lat},${via.lng}`);
  return `https://www.google.com/maps/dir/?${params}`;
}

// A small OpenStreetMap map with a pin. Needs no key, unlike the Mapbox maps.
export function mapEmbedUrl({ lat, lng }: LatLng): string {
  const bbox = [lng - 0.006, lat - 0.004, lng + 0.006, lat + 0.004].map((n) => n.toFixed(5));
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`;
}

const SEARCH_BOX_DEGREES = 0.5; // about 55 km each way

// `near` prefers places around the user: many cities have an "MG Road".
export async function searchLocationCoordinates(
  query: string,
  near?: LatLng
): Promise<{ lat: number; lng: number; formattedAddress: string } | null> {
  // 1. Photon knows Indian landmarks by their real names, where Mapbox offers a nearby address.
  try {
    const res = await fetch(
      `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=1&lang=en${near ? `&lat=${near.lat}&lon=${near.lng}` : ""}`
    );
    const [place] = (await res.json()).features;
    if (place) {
      const { name, street, district, city, state } = place.properties;
      const [lng, lat] = place.geometry.coordinates;
      const parts = [name ?? street, district, city, state].filter(Boolean);
      return { lat, lng, formattedAddress: [...new Set(parts)].join(", ") };
    }
  } catch (e) {
    console.warn("Photon search failed:", e);
  }

  const mapboxToken =
    (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_MAPBOX_ACCESS_TOKEN) ||
    (typeof import.meta !== "undefined" && (import.meta as any).env?.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN) ||
    process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN ||
    process.env.MAPBOX_ACCESS_TOKEN ||
    "";

  // 2. Mapbox, better at street addresses. It always answers, so weak matches are dropped.
  if (mapboxToken) {
    try {
      const res = await fetch(
        `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?country=in&access_token=${mapboxToken}${near ? `&proximity=${near.lng},${near.lat}` : ""}`
      );
      const data = await res.json();
      if (data.features?.[0]?.relevance >= 0.8) {
        const feat = data.features[0];
        return {
          lat: feat.center[1],
          lng: feat.center[0],
          formattedAddress: feat.place_name,
        };
      }
    } catch (e) {
      console.warn("Mapbox geocoding error:", e);
    }
  }

  const apiKey =
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY;

  if (apiKey) {
    try {
      const res = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&key=${apiKey}${
          near
            ? `&bounds=${near.lat - SEARCH_BOX_DEGREES},${near.lng - SEARCH_BOX_DEGREES}|${near.lat + SEARCH_BOX_DEGREES},${near.lng + SEARCH_BOX_DEGREES}`
            : ""
        }`
      );
      const data = await res.json();
      if (data.status === "OK" && data.results && data.results.length > 0) {
        const loc = data.results[0].geometry.location;
        return {
          lat: loc.lat,
          lng: loc.lng,
          formattedAddress: data.results[0].formatted_address,
        };
      }
    } catch (e) {
      console.warn("Google Geocoding search failed:", e);
    }
  }

  // Fallback: OpenStreetMap Nominatim. Its box is a hard limit, so search inside it first.
  const box =
    near &&
    `&bounded=1&viewbox=${near.lng - SEARCH_BOX_DEGREES},${near.lat - SEARCH_BOX_DEGREES},${near.lng + SEARCH_BOX_DEGREES},${near.lat + SEARCH_BOX_DEGREES}`;
  try {
    for (const area of box ? [box, ""] : [""]) {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=en&q=${encodeURIComponent(query)}${area}`,
        { headers: { "User-Agent": "SecureWay/1.0" } }
      );
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        return {
          lat: parseFloat(data[0].lat),
          lng: parseFloat(data[0].lon),
          formattedAddress: data[0].display_name,
        };
      }
    }
  } catch (e) {
    console.warn("OSM Search failed:", e);
  }

  return null;
}

export async function calculateSafeRoutes(
  origin: { lat: number; lng: number },
  destinationQueryOrCoords: string | { lat: number; lng: number }
): Promise<ComputedRoute[]> {
  let destCoords: { lat: number; lng: number };
  let destAddress = "Destination";

  if (typeof destinationQueryOrCoords === "string") {
    const resolved = await searchLocationCoordinates(destinationQueryOrCoords, origin);
    if (!resolved) {
      throw new Error(`Could not locate destination "${destinationQueryOrCoords}".`);
    }
    destCoords = { lat: resolved.lat, lng: resolved.lng };
    destAddress = resolved.formattedAddress;
  } else {
    destCoords = destinationQueryOrCoords;
  }

  const mapboxToken =
    (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_MAPBOX_ACCESS_TOKEN) ||
    (typeof import.meta !== "undefined" && (import.meta as any).env?.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN) ||
    process.env.EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN ||
    process.env.MAPBOX_ACCESS_TOKEN ||
    "";

  // 1. Primary: Mapbox Pedestrian Directions API
  if (mapboxToken) {
    try {
      const mapboxRoutes = await fetchMapboxDirections(origin, destCoords, mapboxToken, destAddress);
      if (mapboxRoutes.length > 0) {
        return mapboxRoutes;
      }
    } catch (e) {
      console.warn("Mapbox Directions API note, checking fallbacks:", e);
    }
  }

  const apiKey =
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY;

  if (apiKey) {
    try {
      const googleRoutes = await fetchGoogleDirections(origin, destCoords, apiKey, destAddress);
      if (googleRoutes.length > 0) {
        return googleRoutes;
      }
    } catch (e) {
      console.warn("Google Directions API failed, attempting OSRM fallback:", e);
    }
  }

  // Fallback: OpenStreetMap's walking router
  return await fetchOsrmDirections(origin, destCoords, destAddress);
}

// Mapbox Directions API
async function fetchMapboxDirections(
  origin: { lat: number; lng: number },
  dest: { lat: number; lng: number },
  token: string,
  destAddress: string
): Promise<ComputedRoute[]> {
  const url = `https://api.mapbox.com/directions/v5/mapbox/walking/${origin.lng},${origin.lat};${dest.lng},${dest.lat}?access_token=${token}&geometries=geojson&steps=true&alternatives=true`;
  const res = await fetch(url);
  const data = await res.json();
  if (data.code !== "Ok" || !data.routes || data.routes.length === 0) {
    throw new Error(data.message || "Mapbox directions error");
  }

  return data.routes.map((route: any, index: number) => {
    const distKm = parseFloat((route.distance / 1000).toFixed(1));
    const durationMins = Math.round(route.duration / 60);

    const steps = (route.legs[0]?.steps || []).map((s: any) => ({
      instruction: s.maneuver?.instruction || s.name || "Follow pedestrian path",
      distance: `${Math.round(s.distance)} m`,
    }));

    return {
      id: `mapbox-route-${index}-${Date.now()}`,
      name: routeName(index, route.legs[0]?.summary),
      distance: `${distKm} km`,
      distanceKm: distKm,
      duration: `${durationMins} mins`,
      durationMins,
      routeCoordinates: route.geometry?.coordinates as [number, number][],
      steps,
      startAddress: "Current Location",
      endAddress: destAddress,
    };
  });
}

// Google Directions API
async function fetchGoogleDirections(
  origin: { lat: number; lng: number },
  dest: { lat: number; lng: number },
  apiKey: string,
  destAddress: string
): Promise<ComputedRoute[]> {
  const url = `https://maps.googleapis.com/maps/api/directions/json?origin=${origin.lat},${origin.lng}&destination=${dest.lat},${dest.lng}&alternatives=true&mode=walking&key=${apiKey}`;

  const res = await fetch(url);
  const data = await res.json();

  if (data.status !== "OK" || !data.routes || data.routes.length === 0) {
    throw new Error(data.error_message || `Google Maps status: ${data.status}`);
  }

  return data.routes.map((route: any, index: number) => {
    const leg = route.legs[0];
    const distMeters = leg.distance.value;
    const distKm = parseFloat((distMeters / 1000).toFixed(1));
    const durationMins = Math.round(leg.duration.value / 60);

    const steps = leg.steps.map((s: any) => ({
      instruction: stripHtml(s.html_instructions),
      distance: s.distance.text,
    }));

    return {
      id: `google-route-${index}-${Date.now()}`,
      name: routeName(index, route.summary),
      distance: leg.distance.text,
      distanceKm: distKm,
      duration: leg.duration.text,
      durationMins,
      routeCoordinates: [leg.start_location, ...leg.steps.map((s: any) => s.end_location)].map(
        (p: LatLng): [number, number] => [p.lng, p.lat]
      ),
      steps,
      startAddress: leg.start_address,
      endAddress: leg.end_address || destAddress,
    };
  });
}

// OSRM. The better known router.project-osrm.org only knows cars, whatever the URL says,
// so its times were driving times.
async function fetchOsrmDirections(
  origin: { lat: number; lng: number },
  dest: { lat: number; lng: number },
  destAddress: string
): Promise<ComputedRoute[]> {
  const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${origin.lng},${origin.lat};${dest.lng},${dest.lat}?overview=full&geometries=geojson&steps=true&alternatives=true`;

  const res = await fetch(url);
  const data = await res.json();

  if (data.code !== "Ok" || !data.routes || data.routes.length === 0) {
    throw new Error("Unable to calculate route to target location.");
  }

  return data.routes.map((route: any, index: number) => {
    const distMeters = route.distance;
    const distKm = parseFloat((distMeters / 1000).toFixed(1));
    const durationMins = Math.round(route.duration / 60);

    const steps = (route.legs[0]?.steps || []).map((s: any) => ({
      instruction: s.name ? `Walk on ${s.name}` : `Continue along path`,
      distance: `${Math.round(s.distance)} m`,
    }));

    return {
      id: `osrm-route-${index}-${Date.now()}`,
      name: routeName(index, route.legs[0]?.summary),
      distance: `${distKm} km`,
      distanceKm: distKm,
      duration: `${durationMins} mins`,
      durationMins,
      routeCoordinates: route.geometry.coordinates as [number, number][],
      steps,
      startAddress: "Current Location",
      endAddress: destAddress,
    };
  });
}

const routeName = (index: number, via?: string) => `Route ${index + 1}${via ? ` via ${via}` : ""}`;

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>?/gm, "");
}
