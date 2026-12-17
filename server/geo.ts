// Built-in Ghana & West Africa location lookup + OpenStreetMap Nominatim / OSRM helpers (zero API key, zero billing)

export interface LatLng {
  lat: number;
  lng: number;
}

const GHANA_PLACE_COORDS: Array<{ keywords: string[]; lat: number; lng: number; label: string }> = [
  { keywords: ['east legon', 'shiashie', 'adjiringanor'], lat: 5.6358, lng: -0.1566, label: 'East Legon, Accra' },
  { keywords: ['airport residential', 'kotoka', 'airport city'], lat: 5.6052, lng: -0.1717, label: 'Airport Residential, Accra' },
  { keywords: ['osu', 'oxford street', 'labone'], lat: 5.5579, lng: -0.1816, label: 'Osu, Accra' },
  { keywords: ['cantonments'], lat: 5.5768, lng: -0.1725, label: 'Cantonments, Accra' },
  { keywords: ['spintex', 'baatsona'], lat: 5.6295, lng: -0.0956, label: 'Spintex Road, Accra' },
  { keywords: ['tema', 'community 1', 'community 11', 'sakumono', 'lashibi'], lat: 5.6698, lng: -0.0166, label: 'Tema' },
  { keywords: ['ashaiman'], lat: 5.6939, lng: -0.0329, label: 'Ashaiman' },
  { keywords: ['madina', 'zongo junction'], lat: 5.6736, lng: -0.1653, label: 'Madina, Accra' },
  { keywords: ['legon', 'university of ghana'], lat: 5.6506, lng: -0.1870, label: 'Legon, Accra' },
  { keywords: ['circle', 'kwame nkrumah circle', 'kaneshie', 'adabraka', 'kokomlemle'], lat: 5.5707, lng: -0.2143, label: 'Circle, Accra' },
  { keywords: ['makola', 'central accra', 'jamestown', 'high street', 'osu castle'], lat: 5.5453, lng: -0.2074, label: 'Central Accra' },
  { keywords: ['lapaz', 'nyamekye', 'darkuman'], lat: 5.6074, lng: -0.2463, label: 'Lapaz, Accra' },
  { keywords: ['achimota', 'mile 7', 'dome', 'taifa'], lat: 5.6225, lng: -0.2286, label: 'Achimota, Accra' },
  { keywords: ['dansoman', 'mamprobi', 'korle bu'], lat: 5.5498, lng: -0.2646, label: 'Dansoman, Accra' },
  { keywords: ['weija', 'mccarthy hill', 'mallam'], lat: 5.5742, lng: -0.3248, label: 'Weija, Accra' },
  { keywords: ['kasoa'], lat: 5.5345, lng: -0.4168, label: 'Kasoa' },
  { keywords: ['haatso', 'atomic'], lat: 5.6761, lng: -0.2089, label: 'Haatso, Accra' },
  { keywords: ['adenta'], lat: 5.7061, lng: -0.1604, label: 'Adenta, Accra' },
  { keywords: ['labadi', 'la beach', 'teshie', 'nungua'], lat: 5.5882, lng: -0.1181, label: 'Teshie / Labadi, Accra' },
  { keywords: ['dzorwulu', 'abelemkpe', 'roman ridge'], lat: 5.6077, lng: -0.2044, label: 'Dzorwulu, Accra' },
  { keywords: ['accra', 'greater accra'], lat: 5.6037, lng: -0.1870, label: 'Accra' },
  { keywords: ['adum', 'kejetia'], lat: 6.6939, lng: -1.6227, label: 'Adum, Kumasi' },
  { keywords: ['santasi', 'ahodwo', 'nhyiaeso', 'suame', 'knust', 'tech', 'ayigya'], lat: 6.6745, lng: -1.5717, label: 'Kumasi' },
  { keywords: ['kumasi', 'ashanti'], lat: 6.6885, lng: -1.6244, label: 'Kumasi' },
  { keywords: ['takoradi', 'market circle'], lat: 4.8975, lng: -1.7603, label: 'Takoradi' },
  { keywords: ['sekondi'], lat: 4.9340, lng: -1.7137, label: 'Sekondi-Takoradi' },
  { keywords: ['cape coast', 'ucc'], lat: 5.1053, lng: -1.2466, label: 'Cape Coast' },
  { keywords: ['tamale'], lat: 9.4008, lng: -0.8393, label: 'Tamale' },
  { keywords: ['koforidua'], lat: 6.0941, lng: -0.2591, label: 'Koforidua' },
  { keywords: ['sunyani'], lat: 7.3349, lng: -2.3123, label: 'Sunyani' },
  { keywords: ['ho', 'volta'], lat: 6.6008, lng: 0.4713, label: 'Ho' },
  { keywords: ['techiman'], lat: 7.5862, lng: -1.9390, label: 'Techiman' },
  { keywords: ['wa'], lat: 10.0601, lng: -2.5099, label: 'Wa' },
  { keywords: ['bolgatanga', 'bolga'], lat: 10.7856, lng: -0.8514, label: 'Bolgatanga' },
  { keywords: ['obuasi'], lat: 6.2023, lng: -1.6683, label: 'Obuasi' },
  { keywords: ['tarkwa'], lat: 5.3018, lng: -1.9886, label: 'Tarkwa' },
  { keywords: ['nkawkaw'], lat: 6.5504, lng: -0.7662, label: 'Nkawkaw' },
  { keywords: ['winneba'], lat: 5.3511, lng: -0.6231, label: 'Winneba' },
  { keywords: ['hohoe'], lat: 7.1518, lng: 0.4736, label: 'Hohoe' },
  { keywords: ['keta'], lat: 5.9179, lng: 0.9879, label: 'Keta' },
];

const DEFAULT_PICKUP: LatLng = { lat: 5.5600, lng: -0.1869 }; // Accra Central / Osu axis
const DEFAULT_DROPOFF: LatLng = { lat: 5.6358, lng: -0.1566 }; // East Legon, Accra

const geocodeCache = new Map<string, { value: LatLng | null; expiresAt: number }>();
const routeCache = new Map<string, { value: DrivingRouteResult; expiresAt: number }>();

export interface DrivingRouteResult {
  coordinates: [number, number][]; // [lng, lat][] for MapLibre GeoJSON
  distanceKm: number;
  durationMinutes: number;
  source: 'osrm' | 'direct';
}

export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLng >= -180 &&
    nLng <= 180
  );
}

export function matchKnownGhanaPlace(rawText: string | null | undefined): LatLng | null {
  const text = String(rawText || '').trim().toLowerCase();
  if (!text) return null;
  for (const entry of GHANA_PLACE_COORDS) {
    if (entry.keywords.some((kw) => text.includes(kw))) {
      return { lat: entry.lat, lng: entry.lng };
    }
  }
  return null;
}

export function resolveOrderCoordinatesSync(
  sellerLocation: string | null | undefined,
  buyerAddress: string | null | undefined
): { pickupLat: number; pickupLng: number; dropoffLat: number; dropoffLng: number } {
  const pickup = matchKnownGhanaPlace(sellerLocation) || DEFAULT_PICKUP;
  const matchedDropoff = matchKnownGhanaPlace(buyerAddress);
  let dropoff = matchedDropoff || DEFAULT_DROPOFF;

  // Ensure pickup and dropoff are visually distinct if both resolve to identical coordinates
  if (
    Math.abs(pickup.lat - dropoff.lat) < 0.002 &&
    Math.abs(pickup.lng - dropoff.lng) < 0.002
  ) {
    dropoff = {
      lat: Number((pickup.lat + 0.0185).toFixed(5)),
      lng: Number((pickup.lng + 0.0145).toFixed(5)),
    };
  }

  return {
    pickupLat: pickup.lat,
    pickupLng: pickup.lng,
    dropoffLat: dropoff.lat,
    dropoffLng: dropoff.lng,
  };
}

export async function geocodePlaceNominatim(queryText: string): Promise<LatLng | null> {
  const clean = String(queryText || '').trim().slice(0, 140);
  if (!clean) return null;

  const fast = matchKnownGhanaPlace(clean);
  if (fast) return fast;

  const cacheKey = clean.toLowerCase();
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', `${clean}, Ghana`);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');
    url.searchParams.set('countrycodes', 'gh');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'AidoomartLiveTracker/1.0',
        Accept: 'application/json',
      },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!resp.ok) {
      geocodeCache.set(cacheKey, { value: null, expiresAt: Date.now() + 5 * 60_000 });
      return null;
    }

    const data = (await resp.json()) as Array<{ lat?: string; lon?: string }>;
    const first = Array.isArray(data) ? data[0] : undefined;
    const lat = Number(first?.lat);
    const lng = Number(first?.lon);
    if (isValidLatLng(lat, lng)) {
      const value = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
      geocodeCache.set(cacheKey, { value, expiresAt: Date.now() + 60 * 60_000 });
      return value;
    }
  } catch {
    // Best-effort lookup only
  }
  geocodeCache.set(cacheKey, { value: null, expiresAt: Date.now() + 5 * 60_000 });
  return null;
}

export async function resolveOrderCoordinatesAsync(
  sellerLocation: string | null | undefined,
  buyerAddress: string | null | undefined
): Promise<{ pickupLat: number; pickupLng: number; dropoffLat: number; dropoffLng: number }> {
  const syncFallback = resolveOrderCoordinatesSync(sellerLocation, buyerAddress);
  const [pickupMatch, dropoffMatch] = await Promise.all([
    sellerLocation ? geocodePlaceNominatim(sellerLocation) : Promise.resolve(null),
    buyerAddress ? geocodePlaceNominatim(buyerAddress) : Promise.resolve(null),
  ]);

  const pickup = pickupMatch || { lat: syncFallback.pickupLat, lng: syncFallback.pickupLng };
  let dropoff = dropoffMatch || { lat: syncFallback.dropoffLat, lng: syncFallback.dropoffLng };

  if (
    Math.abs(pickup.lat - dropoff.lat) < 0.002 &&
    Math.abs(pickup.lng - dropoff.lng) < 0.002
  ) {
    dropoff = {
      lat: Number((pickup.lat + 0.0185).toFixed(5)),
      lng: Number((pickup.lng + 0.0145).toFixed(5)),
    };
  }

  return {
    pickupLat: pickup.lat,
    pickupLng: pickup.lng,
    dropoffLat: dropoff.lat,
    dropoffLng: dropoff.lng,
  };
}

export function quantizePublicCoordinate(lat: number, lng: number): LatLng {
  // Snap to ~2.2km grid so public unauthenticated order trackers show the delivery zone without leaking street-level home addresses
  return {
    lat: Number((Math.round(lat * 45) / 45).toFixed(4)),
    lng: Number((Math.round(lng * 45) / 45).toFixed(4)),
  };
}

export function haversineDistanceKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

function buildFallbackRoute(from: LatLng, to: LatLng): DrivingRouteResult {
  const distanceKm = Number(haversineDistanceKm(from, to).toFixed(2));
  const durationMinutes = Math.max(3, Math.round((distanceKm / 28) * 60));
  const midLat = (from.lat + to.lat) / 2 + (to.lng - from.lng) * 0.08;
  const midLng = (from.lng + to.lng) / 2 - (to.lat - from.lat) * 0.08;
  const coordinates: [number, number][] = [];
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const lng = inv * inv * from.lng + 2 * inv * t * midLng + t * t * to.lng;
    const lat = inv * inv * from.lat + 2 * inv * t * midLat + t * t * to.lat;
    coordinates.push([Number(lng.toFixed(6)), Number(lat.toFixed(6))]);
  }
  return {
    coordinates,
    distanceKm,
    durationMinutes,
    source: 'direct',
  };
}

export async function fetchOsrmDrivingRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<DrivingRouteResult> {
  const from = { lat: Number(fromLat.toFixed(5)), lng: Number(fromLng.toFixed(5)) };
  const to = { lat: Number(toLat.toFixed(5)), lng: Number(toLng.toFixed(5)) };

  const cacheKey = `${from.lat.toFixed(4)},${from.lng.toFixed(4)}->${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  const cached = routeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const coordsPath = `${from.lng},${from.lat};${to.lng},${to.lat}`;
    const url = new URL(`https://router.project-osrm.org/route/v1/driving/${coordsPath}`);
    url.searchParams.set('overview', 'full');
    url.searchParams.set('geometries', 'geojson');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'AidoomartLiveTracker/1.0',
        Accept: 'application/json',
      },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (resp.ok) {
      const json = (await resp.json()) as {
        code?: string;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { coordinates?: [number, number][] };
        }>;
      };
      const best = json.routes?.[0];
      const coords = best?.geometry?.coordinates;
      if (json.code === 'Ok' && Array.isArray(coords) && coords.length >= 2) {
        const result: DrivingRouteResult = {
          coordinates: coords,
          distanceKm: Number(((best?.distance || 0) / 1000).toFixed(2)),
          durationMinutes: Math.max(2, Math.round((best?.duration || 180) / 60)),
          source: 'osrm',
        };
        routeCache.set(cacheKey, { value: result, expiresAt: Date.now() + 30_000 });
        return result;
      }
    }
  } catch {
    // Fall back gracefully to direct route curve
  }

  const fallback = buildFallbackRoute(from, to);
  routeCache.set(cacheKey, { value: fallback, expiresAt: Date.now() + 20_000 });
  return fallback;
}
