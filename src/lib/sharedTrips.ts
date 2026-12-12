import { supabase } from "@/integrations/supabase/client";
import type { City, Entry, Kind, Trip } from "./touri";

export type ShareScope = "trip" | "city" | "album";

export type SharedPhoto = {
  id: string;
  storage_path: string;
  sha256: string | null;
};

export type SharedEntry = {
  id: string;
  city_id: string | null;
  city_name: string | null;
  city_country: string | null;
  kind: Kind;
  title: string | null;
  body: string | null;
  place_name: string | null;
  occurred_at: string;
  cuisine_type: string | null;
  price_tier: number | null;
  personal_rating: number | null;
  google_rating: number | null;
  google_review_count: number | null;
  entry_photos: SharedPhoto[];
};

export type SharedCity = {
  id: string;
  name: string;
  country: string | null;
  start_date: string | null;
  end_date: string | null;
  sort_order: number;
};

export type SharedTripManifest = {
  version: 1;
  shareId: string;
  scope: ShareScope;
  ownerDisplayName: string;
  guideTitle: string;
  trip: {
    id: string;
    title: string;
    subtitle: string | null;
    start_date: string | null;
    end_date: string | null;
  };
  cities: SharedCity[];
  entries: SharedEntry[];
  coverPhotoUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StoredShareRecord = {
  shareId: string;
  scopeKey: string;
  scope: ShareScope;
  tripId: string | null;
  cityId: string | null;
  storagePath: string;
  accessKey: string;
  enabled: boolean;
  guideTitle: string;
  ownerDisplayName: string;
  selectedPlaceIds: string[];
  updatedAt: string;
};

export type SavedSourceAttribution = {
  label: string;
  href: string;
  ownerName: string;
  guideTitle: string;
  sourceEntryId: string;
};

const SOURCE_PREFIX = "touri-source::";

export function encodeSavedSourceAttribution(attr: SavedSourceAttribution): string {
  return `${SOURCE_PREFIX}${JSON.stringify(attr)}`;
}

export function parseSavedSourceAttribution(
  raw: string | null | undefined,
): SavedSourceAttribution | null {
  if (!raw || !raw.startsWith(SOURCE_PREFIX)) return null;
  try {
    const parsed = JSON.parse(raw.slice(SOURCE_PREFIX.length)) as Partial<SavedSourceAttribution>;
    if (!parsed || typeof parsed.label !== "string" || typeof parsed.href !== "string") {
      return null;
    }
    return {
      label: parsed.label,
      href: parsed.href,
      ownerName: typeof parsed.ownerName === "string" ? parsed.ownerName : "a friend",
      guideTitle: typeof parsed.guideTitle === "string" ? parsed.guideTitle : "Shared trip",
      sourceEntryId: typeof parsed.sourceEntryId === "string" ? parsed.sourceEntryId : "",
    };
  } catch {
    return null;
  }
}

/**
 * Pure helper creating a recipient's Saved Idea payload from a shared restaurant or landmark.
 * Strictly omits the sharer's personal photos, personal diary prose (body), and personal rating.
 */
export function buildSanitizedSavedIdeaInsert(opts: {
  recipientUserId: string;
  targetTripId: string | null;
  targetCityId: string | null;
  sharedEntry: Pick<
    SharedEntry,
    | "id"
    | "kind"
    | "title"
    | "place_name"
    | "city_name"
    | "city_country"
    | "cuisine_type"
    | "price_tier"
    | "google_rating"
    | "google_review_count"
  >;
  ownerDisplayName: string;
  guideTitle: string;
  shareHref: string;
}) {
  const { sharedEntry } = opts;
  if (sharedEntry.kind !== "restaurant" && sharedEntry.kind !== "landmark") {
    throw new Error("Only restaurants and landmarks can be saved to a trip.");
  }

  const locationFallback = [sharedEntry.city_name, sharedEntry.city_country]
    .filter(Boolean)
    .join(", ");
  const resolvedPlaceName =
    sharedEntry.place_name && locationFallback && !sharedEntry.place_name.includes(sharedEntry.city_name ?? "")
      ? `${sharedEntry.place_name} · ${locationFallback}`
      : (sharedEntry.place_name ?? (locationFallback || null));

  const ownerClean = opts.ownerDisplayName.trim() || "Touri traveler";
  const guideClean = opts.guideTitle.trim() || "Shared Guide";
  const attribution = encodeSavedSourceAttribution({
    label: `From ${ownerClean}’s ${guideClean}`,
    href: opts.shareHref,
    ownerName: ownerClean,
    guideTitle: guideClean,
    sourceEntryId: sharedEntry.id,
  });

  return {
    user_id: opts.recipientUserId,
    trip_id: opts.targetTripId,
    city_id: opts.targetCityId,
    kind: sharedEntry.kind,
    title: sharedEntry.title ?? "Saved Place",
    body: null,
    personal_rating: null,
    place_name: resolvedPlaceName,
    cuisine_type: sharedEntry.kind === "restaurant" ? sharedEntry.cuisine_type : null,
    price_tier: sharedEntry.kind === "restaurant" ? sharedEntry.price_tier : null,
    google_rating: sharedEntry.google_rating ?? null,
    google_review_count: sharedEntry.google_review_count ?? null,
    status: "planned" as const,
    date_unknown: true,
    ai_explanation: attribution,
  };
}

/**
 * Pure helper building the shared manifest while enforcing scope (trip / city / album)
 * and filtering restaurants/landmarks strictly to the owner's checked selections.
 */
export function buildCuratedSharedEntries(opts: {
  entries: Entry[];
  scope: ShareScope;
  selectedCityId?: string | null | undefined;
  selectedPlaceIds: Set<string>;
  signedPhotoUrlByPath: Map<string, string>;
  cityById: Map<string, Pick<City, "id" | "name" | "country">>;
}): SharedEntry[] {
  const {
    entries,
    scope,
    selectedCityId,
    selectedPlaceIds,
    signedPhotoUrlByPath,
    cityById,
  } = opts;

  return entries
    .filter((e) => e.status === "confirmed")
    .filter((e) => {
      if (scope === "city" && selectedCityId) {
        return e.city_id === selectedCityId;
      }
      return true;
    })
    .filter((e) => {
      if (e.kind === "restaurant" || e.kind === "landmark") {
        // Respect owner's recommendation checklist selections
        return selectedPlaceIds.has(e.id);
      }
      return true;
    })
    .slice()
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
    .map((e) => {
      const cityInfo =
        e.cities ?? (e.city_id ? (cityById.get(e.city_id) ?? null) : null);
      const photos: SharedPhoto[] = (e.entry_photos ?? [])
        .map((p) => {
          const signed = signedPhotoUrlByPath.get(p.storage_path);
          if (!signed) return null;
          return {
            id: p.id,
            storage_path: signed,
            sha256: p.sha256,
          };
        })
        .filter((p): p is SharedPhoto => p !== null);

      return {
        id: e.id,
        city_id: e.city_id,
        city_name: cityInfo?.name ?? null,
        city_country: cityInfo?.country ?? null,
        kind: e.kind,
        title: e.title,
        body: e.body,
        place_name: e.place_name,
        occurred_at: e.occurred_at,
        cuisine_type: e.cuisine_type,
        price_tier: e.price_tier,
        personal_rating: e.personal_rating,
        google_rating: e.google_rating ?? null,
        google_review_count: e.google_review_count ?? null,
        entry_photos: photos,
      };
    });
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const jsonStr =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf-8");
    return JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Extracts and validates the object path inside a Supabase Storage signed JWT
 * so the server only fetches `memories/<ownerUuid>/shares/<shareId>.json`.
 */
export function extractValidatedShareObjectPath(
  shareId: string,
  accessKey: string,
): string | null {
  if (!/^[a-z0-9]{6,32}$/i.test(shareId)) return null;
  const parts = accessKey.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  const payload = decodeBase64UrlJson(parts[1]);
  const rawUrl = typeof payload?.["url"] === "string" ? payload["url"] : null;
  if (!rawUrl) return null;

  // Expected format: "memories/<uuid>/shares/<shareId>.json"
  const expectedSuffix = `/shares/${shareId}.json`;
  if (!rawUrl.startsWith("memories/") || !rawUrl.endsWith(expectedSuffix)) {
    return null;
  }
  return rawUrl;
}

export function buildSharedTripUrl(opts: {
  origin: string;
  shareId: string;
  accessKey: string;
  guideTitle: string;
  ownerDisplayName: string;
  scope: ShareScope;
}): string {
  const params = new URLSearchParams();
  params.set("k", opts.accessKey);
  if (opts.guideTitle.trim()) params.set("t", opts.guideTitle.trim());
  if (opts.ownerDisplayName.trim()) params.set("by", opts.ownerDisplayName.trim());
  if (opts.scope !== "city") params.set("s", opts.scope);
  return `${opts.origin.replace(/\/$/, "")}/shared/${opts.shareId}?${params.toString()}`;
}

export function makeShareScopeKey(opts: {
  scope: ShareScope;
  tripId?: string | null | undefined;
  cityId?: string | null | undefined;
}): string {
  if (opts.scope === "city" && opts.cityId) return `city:${opts.cityId}`;
  if (opts.scope === "album" && opts.tripId) return `album:${opts.tripId}`;
  return `trip:${opts.tripId ?? opts.cityId ?? "default"}`;
}

const LOCAL_SHARES_STORAGE_KEY = "touri_owner_shares_v1";

function readLocalShareMap(userId: string): Record<string, StoredShareRecord> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`${LOCAL_SHARES_STORAGE_KEY}:${userId}`);
    return raw ? (JSON.parse(raw) as Record<string, StoredShareRecord>) : {};
  } catch {
    return {};
  }
}

function writeLocalShareMap(userId: string, map: Record<string, StoredShareRecord>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${LOCAL_SHARES_STORAGE_KEY}:${userId}`, JSON.stringify(map));
  } catch {
    // Ignore localStorage quota errors
  }
}

export function getOwnerShareRecord(
  userId: string | null | undefined,
  scopeKey: string,
  userMetadata?: Record<string, unknown> | null,
): StoredShareRecord | null {
  if (!userId) return null;
  const local = readLocalShareMap(userId)[scopeKey];
  const metaShares = (userMetadata?.["touri_shares"] as Record<string, StoredShareRecord> | undefined) ?? {};
  const remote = metaShares[scopeKey];
  if (local && remote) {
    return local.updatedAt >= remote.updatedAt ? local : remote;
  }
  return local ?? remote ?? null;
}

function generateShareId(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export async function publishOrUpdateShareLink(opts: {
  userId: string;
  ownerDisplayName: string;
  scope: ShareScope;
  trip: Pick<Trip, "id" | "title" | "subtitle" | "start_date" | "end_date"> | null;
  cities: City[];
  entries: Entry[];
  selectedCityId?: string | null | undefined;
  selectedPlaceIds: Set<string>;
  guideTitle: string;
  existingRecord?: StoredShareRecord | null | undefined;
}): Promise<StoredShareRecord> {
  const scopeKey = makeShareScopeKey({
    scope: opts.scope,
    tripId: opts.trip?.id ?? null,
    cityId: opts.selectedCityId ?? null,
  });

  // Reuse shareId if already active so updating selected places keeps existing shared links working!
  const shareId =
    opts.existingRecord?.enabled && opts.existingRecord.shareId
      ? opts.existingRecord.shareId
      : generateShareId();

  const cityById = new Map<string, Pick<City, "id" | "name" | "country">>();
  for (const c of opts.cities) {
    cityById.set(c.id, { id: c.id, name: c.name, country: c.country });
  }
  for (const e of opts.entries) {
    if (e.city_id && e.cities && !cityById.has(e.city_id)) {
      cityById.set(e.city_id, {
        id: e.city_id,
        name: e.cities.name,
        country: e.cities.country,
      });
    }
  }

  // Collect all photo paths that will appear in the curated share scope and pre-sign them
  const candidatePhotoPaths = Array.from(
    new Set(
      opts.entries
        .filter((e) => e.status === "confirmed")
        .filter((e) =>
          opts.scope === "city" && opts.selectedCityId ? e.city_id === opts.selectedCityId : true,
        )
        .filter((e) =>
          e.kind === "restaurant" || e.kind === "landmark" ? opts.selectedPlaceIds.has(e.id) : true,
        )
        .flatMap((e) => (e.entry_photos ?? []).map((p) => p.storage_path))
        .filter((p) => Boolean(p) && !p.startsWith("guest://")),
    ),
  );

  const signedPhotoUrlByPath = new Map<string, string>();
  if (candidatePhotoPaths.length > 0) {
    const { data: signedList } = await supabase.storage
      .from("memories")
      .createSignedUrls(candidatePhotoPaths, ONE_YEAR_SECONDS);
    for (const row of signedList ?? []) {
      if (row.path && row.signedUrl) {
        signedPhotoUrlByPath.set(row.path, row.signedUrl);
      }
    }
  }

  const sharedEntries = buildCuratedSharedEntries({
    entries: opts.entries,
    scope: opts.scope,
    selectedCityId: opts.selectedCityId,
    selectedPlaceIds: opts.selectedPlaceIds,
    signedPhotoUrlByPath,
    cityById,
  });

  const scopedCities: SharedCity[] = (
    opts.scope === "city" && opts.selectedCityId
      ? opts.cities.filter((c) => c.id === opts.selectedCityId)
      : opts.cities
  ).map((c) => ({
    id: c.id,
    name: c.name,
    country: c.country,
    start_date: c.start_date,
    end_date: c.end_date,
    sort_order: c.sort_order,
  }));

  if (scopedCities.length === 0 && opts.selectedCityId && cityById.has(opts.selectedCityId)) {
    const fallback = cityById.get(opts.selectedCityId)!;
    scopedCities.push({
      id: fallback.id,
      name: fallback.name,
      country: fallback.country,
      start_date: opts.trip?.start_date ?? null,
      end_date: opts.trip?.end_date ?? null,
      sort_order: 0,
    });
  }

  const firstPhotoUrl =
    sharedEntries.find((e) => e.entry_photos.length > 0)?.entry_photos[0]?.storage_path ?? null;

  const nowIso = new Date().toISOString();
  const manifest: SharedTripManifest = {
    version: 1,
    shareId,
    scope: opts.scope,
    ownerDisplayName: opts.ownerDisplayName,
    guideTitle: opts.guideTitle,
    trip: {
      id: opts.trip?.id ?? shareId,
      title: opts.trip?.title ?? opts.guideTitle,
      subtitle: opts.trip?.subtitle ?? null,
      start_date: opts.trip?.start_date ?? null,
      end_date: opts.trip?.end_date ?? null,
    },
    cities: scopedCities,
    entries: sharedEntries,
    coverPhotoUrl: firstPhotoUrl,
    createdAt: opts.existingRecord?.updatedAt ?? nowIso,
    updatedAt: nowIso,
  };

  const storagePath = `${opts.userId}/shares/${shareId}.json`;
  const blob = new Blob([JSON.stringify(manifest)], { type: "application/json" });
  const { error: uploadErr } = await supabase.storage
    .from("memories")
    .upload(storagePath, blob, {
      upsert: true,
      contentType: "application/json",
      cacheControl: "0",
    });
  if (uploadErr) throw uploadErr;

  const { data: signedManifest, error: signErr } = await supabase.storage
    .from("memories")
    .createSignedUrl(storagePath, ONE_YEAR_SECONDS);
  if (signErr || !signedManifest?.signedUrl) {
    throw signErr ?? new Error("Could not generate share link.");
  }

  const tokenParam = new URL(signedManifest.signedUrl).searchParams.get("token");
  if (!tokenParam) throw new Error("Missing signed share token.");

  const record: StoredShareRecord = {
    shareId,
    scopeKey,
    scope: opts.scope,
    tripId: opts.trip?.id ?? null,
    cityId: opts.selectedCityId ?? null,
    storagePath,
    accessKey: tokenParam,
    enabled: true,
    guideTitle: opts.guideTitle,
    ownerDisplayName: opts.ownerDisplayName,
    selectedPlaceIds: [...opts.selectedPlaceIds],
    updatedAt: nowIso,
  };

  // Persist locally and in user_metadata (plus trip_shares table if migration applied)
  const nextLocal = { ...readLocalShareMap(opts.userId), [scopeKey]: record };
  writeLocalShareMap(opts.userId, nextLocal);

  try {
    const { data: authData } = await supabase.auth.getUser();
    const prevMeta = (authData.user?.user_metadata?.["touri_shares"] as Record<string, StoredShareRecord> | undefined) ?? {};
    await supabase.auth.updateUser({
      data: {
        touri_shares: { ...prevMeta, [scopeKey]: record },
      },
    });
  } catch {
    // Non-blocking metadata sync
  }

  try {
    await supabase
      .from("trip_shares" as never)
      .upsert(
        {
          share_token: shareId,
          owner_id: opts.userId,
          trip_id: opts.trip?.id ?? null,
          city_id: opts.selectedCityId ?? null,
          scope: opts.scope,
          is_enabled: true,
          selected_entry_ids: [...opts.selectedPlaceIds],
          manifest_path: storagePath,
        } as never,
        { onConflict: "share_token" },
      );
  } catch {
    // Optional if trip_shares SQL migration has not run on remote DB yet
  }

  return record;
}

export async function disableShareLink(opts: {
  userId: string;
  record: StoredShareRecord;
}): Promise<StoredShareRecord> {
  const { userId, record } = opts;

  // Deleting the manifest object immediately revokes access for all link holders
  await supabase.storage.from("memories").remove([record.storagePath]);

  const disabledRecord: StoredShareRecord = {
    ...record,
    enabled: false,
    updatedAt: new Date().toISOString(),
  };

  const nextLocal = { ...readLocalShareMap(userId), [record.scopeKey]: disabledRecord };
  writeLocalShareMap(userId, nextLocal);

  try {
    const { data: authData } = await supabase.auth.getUser();
    const prevMeta = (authData.user?.user_metadata?.["touri_shares"] as Record<string, StoredShareRecord> | undefined) ?? {};
    await supabase.auth.updateUser({
      data: {
        touri_shares: { ...prevMeta, [record.scopeKey]: disabledRecord },
      },
    });
  } catch {
    // Non-blocking metadata sync
  }

  try {
    await supabase
      .from("trip_shares" as never)
      .update({ is_enabled: false } as never)
      .eq("share_token", record.shareId);
  } catch {
    // Optional if trip_shares SQL migration has not run on remote DB yet
  }

  return disabledRecord;
}
