export type CityMatchCandidate = {
  id: string;
  name: string;
  country?: string | null | undefined;
  start_date: string | null;
  end_date: string | null;
  lat: number | null;
  lng: number | null;
};

export type ClusterablePhoto = {
  index: number;
  capturedAt: string;
  hasExplicitExifTime: boolean;
  lat: number | null;
  lng: number | null;
  cityId: string | null;
};

export const SAME_STOP_WINDOW_MS = 30 * 60 * 1000; // 30 minutes when GPS confirms same venue
export const SAME_STOP_NO_GPS_WINDOW_MS = 5 * 60 * 1000; // 5 minutes burst window when GPS is missing
export const SAME_STOP_MAX_METERS = 60; // 60 meters (keeps separate Manhattan blocks apart)
export const CITY_GPS_MATCH_MAX_METERS = 80_000; // 80 km metro radius

const EARTH_RADIUS_M = 6_371_000;

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

function dayDiffAbs(ymdA: string, ymdB: string): number {
  const [yA, mA, dA] = ymdA.split("-").map(Number);
  const [yB, mB, dB] = ymdB.split("-").map(Number);
  const msA = Date.UTC(yA ?? 1970, (mA ?? 1) - 1, dA ?? 1);
  const msB = Date.UTC(yB ?? 1970, (mB ?? 1) - 1, dB ?? 1);
  return Math.abs(Math.round((msA - msB) / 86_400_000));
}

/**
 * Automatically assigns a photo to the right city chapter in a multi-city trip:
 * 1. Closest city within 80 km when photo & city GPS coordinates exist.
 * 2. City whose [start_date, end_date] contains the photo's EXIF date.
 * 3. Closest city date within 2 days if slightly outside stop boundaries.
 * 4. Fallback cityId or first city in trip.
 */
export function pickBestCityForPhoto(opts: {
  capturedAt: string | null;
  lat: number | null;
  lng: number | null;
  cities: CityMatchCandidate[];
  fallbackCityId?: string | null | undefined;
}): string | null {
  const { capturedAt, lat, lng, cities, fallbackCityId } = opts;
  if (!cities.length) return fallbackCityId ?? null;
  if (cities.length === 1) return cities[0]!.id;

  // 1. GPS proximity match
  if (lat != null && lng != null) {
    let bestCity: CityMatchCandidate | null = null;
    let bestMeters = Infinity;
    for (const c of cities) {
      if (c.lat == null || c.lng == null) continue;
      const dist = haversineMeters(lat, lng, Number(c.lat), Number(c.lng));
      if (dist < bestMeters) {
        bestMeters = dist;
        bestCity = c;
      }
    }
    if (bestCity && bestMeters <= CITY_GPS_MATCH_MAX_METERS) {
      return bestCity.id;
    }
  }

  // 2. Date range match (YYYY-MM-DD)
  const photoDay = capturedAt && /^\d{4}-\d{2}-\d{2}/.test(capturedAt)
    ? capturedAt.slice(0, 10)
    : null;
  if (photoDay) {
    const inRange = cities.filter((c) => {
      if (!c.start_date && !c.end_date) return false;
      const start = c.start_date ?? c.end_date!;
      const end = c.end_date ?? c.start_date!;
      return photoDay >= start && photoDay <= end;
    });
    if (inRange.length === 1) {
      return inRange[0]!.id;
    }
    if (inRange.length > 1) {
      // On transition days where two stops share a date, prefer GPS if available
      if (lat != null && lng != null) {
        let best = inRange[0]!;
        let bestDist = Infinity;
        for (const c of inRange) {
          if (c.lat == null || c.lng == null) continue;
          const d = haversineMeters(lat, lng, Number(c.lat), Number(c.lng));
          if (d < bestDist) {
            bestDist = d;
            best = c;
          }
        }
        return best.id;
      }
      return inRange[0]!.id;
    }

    // 3. Nearest city stop date within 2 days
    let nearestCity: CityMatchCandidate | null = null;
    let nearestDays = Infinity;
    for (const c of cities) {
      const candidates = [c.start_date, c.end_date].filter((d): d is string => Boolean(d));
      for (const d of candidates) {
        const diff = dayDiffAbs(photoDay, d);
        if (diff < nearestDays) {
          nearestDays = diff;
          nearestCity = c;
        }
      }
    }
    if (nearestCity && nearestDays <= 2) {
      return nearestCity.id;
    }
  }

  return fallbackCityId ?? cities[0]?.id ?? null;
}

/**
 * Groups consecutive photos from the same meal or landmark stop into one cluster
 * when they share the same city, were taken within 45 minutes of each other,
 * and (when GPS is available on both) are within 150 meters.
 */
export function clusterPhotosIntoStops<T extends ClusterablePhoto>(photos: T[]): T[][] {
  if (photos.length <= 1) return photos.length ? [photos] : [];

  const withTime = photos
    .filter((p) => p.hasExplicitExifTime && !isNaN(new Date(p.capturedAt).getTime()))
    .slice()
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  const withoutTime = photos.filter(
    (p) => !p.hasExplicitExifTime || isNaN(new Date(p.capturedAt).getTime()),
  );

  const clusters: T[][] = [];

  for (const photo of withTime) {
    const lastCluster = clusters[clusters.length - 1];
    if (!lastCluster) {
      clusters.push([photo]);
      continue;
    }

    const prev = lastCluster[lastCluster.length - 1]!;
    const sameCity =
      !photo.cityId || !prev.cityId || photo.cityId === prev.cityId;
    const deltaMs = Math.abs(
      new Date(photo.capturedAt).getTime() - new Date(prev.capturedAt).getTime(),
    );

    const bothHaveGps =
      photo.lat != null &&
      photo.lng != null &&
      prev.lat != null &&
      prev.lng != null;

    const withinTime = bothHaveGps
      ? deltaMs <= SAME_STOP_WINDOW_MS
      : deltaMs <= SAME_STOP_NO_GPS_WINDOW_MS;

    const withinDistance = bothHaveGps
      ? haversineMeters(photo.lat!, photo.lng!, prev.lat!, prev.lng!) <= SAME_STOP_MAX_METERS
      : true;

    if (sameCity && withinTime && withinDistance) {
      lastCluster.push(photo);
    } else {
      clusters.push([photo]);
    }
  }

  // Photos without EXIF capture timestamps only group if they share GPS within 150m
  for (const photo of withoutTime) {
    if (photo.lat != null && photo.lng != null) {
      const gpsMatch = clusters.find((cluster) =>
        cluster.some(
          (p) =>
            p.lat != null &&
            p.lng != null &&
            (!photo.cityId || !p.cityId || photo.cityId === p.cityId) &&
            haversineMeters(photo.lat!, photo.lng!, p.lat, p.lng) <= SAME_STOP_MAX_METERS,
        ),
      );
      if (gpsMatch) {
        gpsMatch.push(photo);
        continue;
      }
    }
    clusters.push([photo]);
  }

  return clusters;
}
