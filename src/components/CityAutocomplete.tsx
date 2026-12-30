import { useEffect, useRef, useState } from "react";

export type PlaceHit = {
  name: string;
  country: string | null;
  label: string;
  lat: number | null;
  lng: number | null;
};

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    city?: string;
    town?: string;
    village?: string;
    county?: string;
    state?: string;
    country?: string;
  };
};

type NominatimHit = {
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    state?: string;
    country?: string;
  };
};

const POPULAR_CITIES: PlaceHit[] = [
  { name: "New York", country: "United States", label: "New York, United States", lat: 40.7128, lng: -74.006 },
  { name: "Philadelphia", country: "United States", label: "Pennsylvania, United States", lat: 39.9526, lng: -75.1652 },
  { name: "Los Angeles", country: "United States", label: "California, United States", lat: 34.0522, lng: -118.2437 },
  { name: "San Francisco", country: "United States", label: "California, United States", lat: 37.7749, lng: -122.4194 },
  { name: "Chicago", country: "United States", label: "Illinois, United States", lat: 41.8781, lng: -87.6298 },
  { name: "Boston", country: "United States", label: "Massachusetts, United States", lat: 42.3601, lng: -71.0589 },
  { name: "Miami", country: "United States", label: "Florida, United States", lat: 25.7617, lng: -80.1918 },
  { name: "Seattle", country: "United States", label: "Washington, United States", lat: 47.6062, lng: -122.3321 },
  { name: "Washington", country: "United States", label: "District of Columbia, United States", lat: 38.9072, lng: -77.0369 },
  { name: "Austin", country: "United States", label: "Texas, United States", lat: 30.2672, lng: -97.7431 },
  { name: "New Orleans", country: "United States", label: "Louisiana, United States", lat: 29.9511, lng: -90.0715 },
  { name: "Honolulu", country: "United States", label: "Hawaii, United States", lat: 21.3069, lng: -157.8583 },
  { name: "Las Vegas", country: "United States", label: "Nevada, United States", lat: 36.1699, lng: -115.1398 },
  { name: "San Diego", country: "United States", label: "California, United States", lat: 32.7157, lng: -117.1611 },
  { name: "Nashville", country: "United States", label: "Tennessee, United States", lat: 36.1627, lng: -86.7816 },
  { name: "Denver", country: "United States", label: "Colorado, United States", lat: 39.7392, lng: -104.9903 },
  { name: "Portland", country: "United States", label: "Oregon, United States", lat: 45.5152, lng: -122.6784 },
  { name: "London", country: "United Kingdom", label: "England, United Kingdom", lat: 51.5072, lng: -0.1276 },
  { name: "Edinburgh", country: "United Kingdom", label: "Scotland, United Kingdom", lat: 55.9533, lng: -3.1883 },
  { name: "Paris", country: "France", label: "Île-de-France, France", lat: 48.8566, lng: 2.3522 },
  { name: "Nice", country: "France", label: "Provence-Alpes-Côte d'Azur, France", lat: 43.7102, lng: 7.262 },
  { name: "Lyon", country: "France", label: "Auvergne-Rhône-Alpes, France", lat: 45.764, lng: 4.8357 },
  { name: "Tokyo", country: "Japan", label: "Tokyo, Japan", lat: 35.6762, lng: 139.6503 },
  { name: "Kyoto", country: "Japan", label: "Kyoto Prefecture, Japan", lat: 35.0116, lng: 135.7681 },
  { name: "Osaka", country: "Japan", label: "Osaka Prefecture, Japan", lat: 34.6937, lng: 135.5023 },
  { name: "Seoul", country: "South Korea", label: "Seoul, South Korea", lat: 37.5665, lng: 126.978 },
  { name: "Busan", country: "South Korea", label: "Busan, South Korea", lat: 35.1796, lng: 129.0756 },
  { name: "Lisbon", country: "Portugal", label: "Lisbon, Portugal", lat: 38.7223, lng: -9.1393 },
  { name: "Porto", country: "Portugal", label: "Porto, Portugal", lat: 41.1579, lng: -8.6291 },
  { name: "Rome", country: "Italy", label: "Lazio, Italy", lat: 41.9028, lng: 12.4964 },
  { name: "Florence", country: "Italy", label: "Tuscany, Italy", lat: 43.7696, lng: 11.2558 },
  { name: "Venice", country: "Italy", label: "Veneto, Italy", lat: 45.4408, lng: 12.3155 },
  { name: "Milan", country: "Italy", label: "Lombardy, Italy", lat: 45.4642, lng: 9.19 },
  { name: "Naples", country: "Italy", label: "Campania, Italy", lat: 40.8518, lng: 14.2681 },
  { name: "Barcelona", country: "Spain", label: "Catalonia, Spain", lat: 41.3874, lng: 2.1686 },
  { name: "Madrid", country: "Spain", label: "Community of Madrid, Spain", lat: 40.4168, lng: -3.7038 },
  { name: "Seville", country: "Spain", label: "Andalusia, Spain", lat: 37.3891, lng: -5.9845 },
  { name: "Amsterdam", country: "Netherlands", label: "North Holland, Netherlands", lat: 52.3676, lng: 4.9041 },
  { name: "Berlin", country: "Germany", label: "Berlin, Germany", lat: 52.52, lng: 13.405 },
  { name: "Munich", country: "Germany", label: "Bavaria, Germany", lat: 48.1351, lng: 11.582 },
  { name: "Vienna", country: "Austria", label: "Vienna, Austria", lat: 48.2082, lng: 16.3738 },
  { name: "Prague", country: "Czech Republic", label: "Prague, Czech Republic", lat: 50.0755, lng: 14.4378 },
  { name: "Athens", country: "Greece", label: "Attica, Greece", lat: 37.9838, lng: 23.7275 },
  { name: "Santorini", country: "Greece", label: "South Aegean, Greece", lat: 36.3932, lng: 25.4615 },
  { name: "Dublin", country: "Ireland", label: "Leinster, Ireland", lat: 53.3498, lng: -6.2603 },
  { name: "Zurich", country: "Switzerland", label: "Zurich, Switzerland", lat: 47.3769, lng: 8.5417 },
  { name: "Copenhagen", country: "Denmark", label: "Capital Region, Denmark", lat: 55.6761, lng: 12.5683 },
  { name: "Stockholm", country: "Sweden", label: "Stockholm, Sweden", lat: 59.3293, lng: 18.0686 },
  { name: "Reykjavik", country: "Iceland", label: "Capital Region, Iceland", lat: 64.1466, lng: -21.9426 },
  { name: "Istanbul", country: "Turkey", label: "Istanbul, Turkey", lat: 41.0082, lng: 28.9784 },
  { name: "Toronto", country: "Canada", label: "Ontario, Canada", lat: 43.6532, lng: -79.3832 },
  { name: "Montreal", country: "Canada", label: "Quebec, Canada", lat: 45.5017, lng: -73.5673 },
  { name: "Vancouver", country: "Canada", label: "British Columbia, Canada", lat: 49.2827, lng: -123.1207 },
  { name: "Mexico City", country: "Mexico", label: "CDMX, Mexico", lat: 19.4326, lng: -99.1332 },
  { name: "Cancun", country: "Mexico", label: "Quintana Roo, Mexico", lat: 21.1619, lng: -86.8515 },
  { name: "Oaxaca", country: "Mexico", label: "Oaxaca, Mexico", lat: 17.0732, lng: -96.7266 },
  { name: "Buenos Aires", country: "Argentina", label: "Buenos Aires, Argentina", lat: -34.6037, lng: -58.3816 },
  { name: "Rio de Janeiro", country: "Brazil", label: "Rio de Janeiro, Brazil", lat: -22.9068, lng: -43.1729 },
  { name: "Lima", country: "Peru", label: "Lima, Peru", lat: -12.0464, lng: -77.0428 },
  { name: "Bangkok", country: "Thailand", label: "Bangkok, Thailand", lat: 13.7563, lng: 100.5018 },
  { name: "Singapore", country: "Singapore", label: "Singapore", lat: 1.3521, lng: 103.8198 },
  { name: "Hong Kong", country: "Hong Kong", label: "Hong Kong", lat: 22.3193, lng: 114.1694 },
  { name: "Taipei", country: "Taiwan", label: "Taipei, Taiwan", lat: 25.033, lng: 121.5654 },
  { name: "Sydney", country: "Australia", label: "New South Wales, Australia", lat: -33.8688, lng: 151.2093 },
  { name: "Melbourne", country: "Australia", label: "Victoria, Australia", lat: -37.8136, lng: 144.9631 },
  { name: "Dubai", country: "United Arab Emirates", label: "Dubai, United Arab Emirates", lat: 25.2048, lng: 55.2708 },
  { name: "Cape Town", country: "South Africa", label: "Western Cape, South Africa", lat: -33.9249, lng: 18.4241 },
  { name: "Marrakech", country: "Morocco", label: "Marrakesh-Safi, Morocco", lat: 31.6295, lng: -7.9811 },
];

const CITY_ALIASES: Record<string, string> = {
  nyc: "New York",
  "new york city": "New York",
  "new york, ny": "New York",
  philly: "Philadelphia",
  sf: "San Francisco",
  la: "Los Angeles",
  dc: "Washington",
  "washington dc": "Washington",
  "washington, dc": "Washington",
  cdmx: "Mexico City",
};

function normalizeQuery(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, " ");
}

export function findLocalPopularCities(q: string): PlaceHit[] {
  const norm = normalizeQuery(q);
  if (norm.length < 2) return [];
  const aliased = CITY_ALIASES[norm];
  return POPULAR_CITIES.filter((c) => {
    const cname = c.name.toLowerCase();
    if (aliased && cname === aliased.toLowerCase()) return true;
    return cname.startsWith(norm) || cname.includes(norm);
  }).slice(0, 6);
}

export function findExactCityMatch(q: string, candidates: PlaceHit[]): PlaceHit | null {
  const norm = normalizeQuery(q);
  if (!norm) return null;
  const aliased = CITY_ALIASES[norm]?.toLowerCase();
  const exact = candidates.find((c) => {
    const cname = c.name.toLowerCase();
    return cname === norm || (aliased != null && cname === aliased);
  });
  return exact ?? null;
}

async function searchPhoton(q: string, signal: AbortSignal): Promise<PlaceHit[]> {
  const url = "https://photon.komoot.io/api/?limit=6&q=" + encodeURIComponent(q);
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) return [];
  const data = (await res.json()) as { features?: PhotonFeature[] };
  const seen = new Set<string>();
  const hits: PlaceHit[] = [];
  for (const f of data.features ?? []) {
    const p = f.properties ?? {};
    const name = p.city || p.town || p.village || p.name || "";
    if (!name) continue;
    const country = p.country ?? null;
    const key = `${name.toLowerCase()}|${(country ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const region = p.state || p.county;
    const label = [name !== p.name && p.name ? p.name : null, region, country]
      .filter(Boolean)
      .join(", ");
    const coords = f.geometry?.coordinates;
    hits.push({
      name,
      country,
      label: label || name,
      lng: Array.isArray(coords) ? Number(coords[0]) : null,
      lat: Array.isArray(coords) ? Number(coords[1]) : null,
    });
  }
  return hits;
}

async function searchNominatim(q: string, signal: AbortSignal): Promise<PlaceHit[]> {
  const url =
    "https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&q=" +
    encodeURIComponent(q);
  const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!res.ok) return [];
  const data = (await res.json()) as NominatimHit[];
  const seen = new Set<string>();
  const hits: PlaceHit[] = [];
  for (const item of data ?? []) {
    const addr = item.address ?? {};
    const name =
      addr.city || addr.town || addr.village || addr.municipality || item.name || "";
    if (!name) continue;
    const country = addr.country ?? null;
    const key = `${name.toLowerCase()}|${(country ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = [addr.state, country].filter(Boolean).join(", ");
    hits.push({
      name,
      country,
      label: label || item.display_name || name,
      lat: item.lat ? Number(item.lat) : null,
      lng: item.lon ? Number(item.lon) : null,
    });
  }
  return hits;
}

async function searchPlaces(q: string, signal: AbortSignal): Promise<PlaceHit[]> {
  const local = findLocalPopularCities(q);
  let remote: PlaceHit[] = [];
  try {
    remote = await searchPhoton(q, signal);
  } catch {
    // Fall through to Nominatim
  }
  if (remote.length === 0 && !signal.aborted) {
    try {
      remote = await searchNominatim(q, signal);
    } catch {
      // Fall back to local dictionary hits
    }
  }

  const seen = new Set<string>();
  const merged: PlaceHit[] = [];
  for (const h of [...local, ...remote]) {
    const key = `${h.name.toLowerCase()}|${(h.country ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(h);
    if (merged.length >= 6) break;
  }
  return merged;
}

export function CityAutocomplete({
  value,
  onChange,
  onPick,
  onAutoFill,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onPick: (hit: PlaceHit) => void;
  onAutoFill?: ((hit: PlaceHit) => void) | undefined;
  placeholder?: string;
  className?: string;
}) {
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const skip = useRef(false);
  const onAutoFillRef = useRef(onAutoFill);
  onAutoFillRef.current = onAutoFill;

  useEffect(() => {
    if (skip.current) {
      skip.current = false;
      return;
    }
    const q = value.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }

    // Immediate local match so typing "New York" populates Country right away
    const instantLocal = findLocalPopularCities(q);
    if (instantLocal.length > 0) {
      setHits(instantLocal);
      const exactLocal = findExactCityMatch(q, instantLocal);
      if (exactLocal?.country) {
        onAutoFillRef.current?.(exactLocal);
      }
    }

    const ctrl = new AbortController();
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const found = await searchPlaces(q, ctrl.signal);
        setHits(found);
        setOpen(true);
        const exact = findExactCityMatch(q, found);
        if (exact?.country) {
          onAutoFillRef.current?.(exact);
        }
      } catch {
        /* offline or aborted — local matches still work */
      } finally {
        setLoading(false);
      }
    }, 280);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [value]);

  function handleBlur() {
    const q = value.trim();
    if (q.length >= 2 && hits.length > 0) {
      const exact = findExactCityMatch(q, hits) ?? hits[0];
      if (exact?.country) {
        onAutoFillRef.current?.(exact);
      }
    }
    setTimeout(() => setOpen(false), 150);
  }

  return (
    <div className="relative">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => hits.length && setOpen(true)}
        onBlur={handleBlur}
        placeholder={placeholder ?? ""}
        autoComplete="off"
        className={className ?? ""}
      />
      {loading && value.trim().length >= 2 && (
        <span className="absolute right-0 top-2 text-[0.62rem] uppercase tracking-[0.14em] text-muted-foreground">
          Looking…
        </span>
      )}
      {open && !!hits.length && (
        <ul className="absolute left-0 right-0 top-full z-30 mt-1 border border-rule bg-paper shadow-md">
          {hits.map((h, idx) => (
            <li key={`${h.name}-${h.country ?? ""}-${idx}`} className="hairline">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  skip.current = true;
                  onPick(h);
                  setOpen(false);
                  setHits([]);
                }}
                className="block w-full px-4 py-3 text-left transition-colors hover:bg-background"
              >
                <span className="block text-[0.95rem]">{h.name}</span>
                <span className="block text-xs text-muted-foreground">{h.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
