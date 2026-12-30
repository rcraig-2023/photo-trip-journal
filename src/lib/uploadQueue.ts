import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchGoogleRatings,
  identifyLandmark,
  lookupNearbyPlaceByGps,
} from "@/lib/ai.functions";
import { blobToDataUrl, optimizePhoto } from "@/lib/images";
import { ensureEnrichment, findOrCreateLandmark } from "@/lib/landmarks";
import {
  clusterPhotosIntoStops,
  pickBestCityForPhoto,
  type CityMatchCandidate,
} from "@/lib/photoAutomation";
import {
  addGuestPhotoEntry,
  clearGuestState,
  getGuestBlob,
  getGuestState,
} from "@/lib/guestStore";
import {
  findBestPlannedMatch,
  namesMatch,
  TIER_LIMITS,
  type PlannedMatchCandidate,
} from "@/lib/tiers";

export { findBestPlannedMatch, namesMatch, type PlannedMatchCandidate };

export type ItemStatus = "waiting" | "optimizing" | "uploading" | "uploaded" | "duplicate" | "failed";
export type AiStatus = "waiting" | "running" | "done" | "failed" | "skipped";

export type QueueItem = {
  id: string;
  name: string;
  status: ItemStatus;
  ai: AiStatus;
  error?: string;
};

export type QueueState = {
  running: boolean;
  phase: "idle" | "preparing" | "optimizing" | "uploading" | "thinking" | "done";
  items: QueueItem[];
  total: number;
  uploaded: number;
  failed: number;
};

let state: QueueState = {
  running: false,
  phase: "idle",
  items: [],
  total: 0,
  uploaded: 0,
  failed: 0,
};

const listeners = new Set<() => void>();
let onChanged: (() => void) | null = null;

function set(next: Partial<QueueState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function patch(id: string, next: Partial<QueueItem>) {
  set({ items: state.items.map((i) => (i.id === id ? { ...i, ...next } : i)) });
}

export function onQueueChange(cb: () => void) {
  onChanged = cb;
}

export function useUploadQueue() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

export function clearQueue() {
  if (state.running) return;
  set({ items: [], total: 0, uploaded: 0, failed: 0, phase: "idle" });
}

function placeMatchesCityHint(
  place: string | null | undefined,
  cityHint: string | undefined,
): boolean {
  if (!cityHint) return true;
  if (!place) return false;
  const targetCity = cityHint.split(",")[0]?.trim().toLowerCase() ?? "";
  if (!targetCity) return true;
  return place.toLowerCase().includes(targetCity);
}

export function inferFoodSpotType(
  name: string | null | undefined,
  explanation?: string | null | undefined,
): string | null {
  const haystack = `${name ?? ""} ${explanation ?? ""}`.toLowerCase();
  if (!haystack.trim()) return null;
  if (/\b(coffee|caf[eé]|espresso|latte|matcha|roaster|roasters|tea house|boba)\b/.test(haystack)) {
    return "Café";
  }
  if (/\b(bakery|boulangerie|p[aâ]tisserie|croissant|pastry|bagel|donut|doughnut)\b/.test(haystack)) {
    return "Bakery";
  }
  if (/\b(gelato|ice cream|frozen yogurt|froyo|yogurt|sorbet|dessert|chocolate|sweets|crepe|churro)\b/.test(haystack)) {
    return "Dessert";
  }
  if (/\b(bar|pub|cocktail|wine bar|brewery|taproom|speakeasy|izakaya|lounge)\b/.test(haystack)) {
    return "Bar";
  }
  return null;
}

async function runAi(
  entryId: string,
  hash: string,
  userId: string,
  dataUrl: string,
  coords?: { lat: number | null; lng: number | null } | undefined,
  cityHint?: string | undefined,
  cityId?: string | null | undefined,
) {
  // Always ensure cityHint is resolved from the database if not already provided
  let resolvedCityHint = cityHint;
  if (!resolvedCityHint && cityId) {
    const { data: cityRow } = await supabase
      .from("cities")
      .select("name, country")
      .eq("id", cityId)
      .maybeSingle();
    if (cityRow?.name) {
      resolvedCityHint = [cityRow.name, cityRow.country].filter(Boolean).join(", ");
    }
  }

  let gpsPlace: Awaited<ReturnType<typeof lookupNearbyPlaceByGps>> = null;
  if (coords?.lat != null && coords?.lng != null) {
    try {
      gpsPlace = await lookupNearbyPlaceByGps({
        data: { lat: coords.lat, lng: coords.lng },
      });
    } catch {
      // Non-blocking GPS lookup
    }
  }

  const { data: cached } = await supabase
    .from("ai_image_results")
    .select("*")
    .eq("image_hash", hash)
    .maybeSingle();

  // Only reuse cached AI result if it matches the current trip's city (prevents stale wrong-city cache!)
  const cacheValidForCity =
    cached && (!resolvedCityHint || placeMatchesCityHint(cached.place_name, resolvedCityHint));

  let result: {
    name: string;
    kind: "photo" | "landmark" | "restaurant";
    spotType?: string;
    place: string;
    confidence: number;
    explanation: string;
  } | null = cacheValidForCity
    ? {
        name: cached.name ?? "",
        kind: (cached.kind ?? "photo") as "photo" | "landmark" | "restaurant",
        spotType:
          cached.kind === "restaurant"
            ? (inferFoodSpotType(cached.name, cached.explanation) ?? "")
            : "",
        place: cached.place_name ?? "",
        confidence: Number(cached.confidence ?? 0),
        explanation: cached.explanation ?? "",
      }
    : null;

  if (!result) {
    const gpsPlaceHint = gpsPlace?.name
      ? [gpsPlace.name, gpsPlace.place].filter(Boolean).join(" — ")
      : undefined;
    const fresh = await identifyLandmark({
      data: {
        imageDataUrl: dataUrl,
        ...(resolvedCityHint ? { cityHint: resolvedCityHint } : {}),
        ...(gpsPlaceHint ? { gpsPlaceHint } : {}),
      },
    });
    result = fresh;

    // Ground the result to the traveler's trip city:
    // - Reject cross-city landmark hallucinations (e.g. guessing London when trip is New York).
    // - Keep brand/restaurant names (e.g. Canyon Coffee) while pinning place to the trip city!
    if (
      resolvedCityHint &&
      result.place &&
      !placeMatchesCityHint(result.place, resolvedCityHint)
    ) {
      if (result.kind === "landmark") {
        result = {
          name: "",
          kind: "photo",
          place: resolvedCityHint,
          confidence: 0,
          explanation: "",
        };
      } else {
        result = { ...result, place: resolvedCityHint };
      }
    } else if (resolvedCityHint && !result.place) {
      result = { ...result, place: resolvedCityHint };
    }

    await supabase.from("ai_image_results").upsert(
      {
        user_id: userId,
        image_hash: hash,
        name: result.name || null,
        kind: result.kind,
        place_name: result.place || null,
        confidence: result.confidence,
        explanation: result.explanation || null,
      },
      { onConflict: "user_id,image_hash" },
    );
  }

  let gpsCuisine: string | null = null;
  let gpsPriceTier: number | null = null;
  let gpsGoogleRating: number | null = null;
  let gpsGoogleReviews: number | null = null;

  // Automation #2: If AI vision couldn't identify a close-up food/interior photo
  // (or returned low confidence), use the GPS-matched restaurant/landmark!
  const needsGpsHelp =
    !result.name || result.kind === "photo" || result.confidence < 0.65;
  if (needsGpsHelp && gpsPlace?.name) {
    result = {
      name: gpsPlace.name,
      kind: gpsPlace.kind,
      place: gpsPlace.place || result.place,
      confidence: 0.85,
      explanation: "Identified automatically from your photo’s GPS location.",
    };
    gpsCuisine = gpsPlace.cuisineType;
    gpsPriceTier = gpsPlace.priceTier;
    gpsGoogleRating = gpsPlace.googleRating;
    gpsGoogleReviews = gpsPlace.googleReviewCount;
  } else if (gpsPlace && result.kind === "restaurant") {
    gpsCuisine = gpsPlace.cuisineType;
    gpsPriceTier = gpsPlace.priceTier;
    gpsGoogleRating = gpsPlace.googleRating;
    gpsGoogleReviews = gpsPlace.googleReviewCount;
  }

  const resolvedCuisine =
    gpsCuisine ||
    (result.kind === "restaurant"
      ? result.spotType || inferFoodSpotType(result.name, result.explanation) || null
      : null);

  await supabase
    .from("entries")
    .update({
      ai_status: "done",
      ai_processed_at: new Date().toISOString(),
      ai_suggestion: result.name || null,
      ai_place: result.place || null,
      ai_confidence: result.confidence,
      ai_explanation: result.explanation || null,
      ai_error: null,
      ...(result.kind === "restaurant" || result.kind === "landmark"
        ? { kind: result.kind }
        : {}),
      ...(resolvedCuisine ? { cuisine_type: resolvedCuisine } : {}),
      ...(gpsPriceTier != null ? { price_tier: gpsPriceTier } : {}),
      ...(gpsGoogleRating != null ? { google_rating: gpsGoogleRating } : {}),
      ...(gpsGoogleReviews != null ? { google_review_count: gpsGoogleReviews } : {}),
    })
    .eq("id", entryId);

  // Smart Match: attach to a matching planned entry (restaurant or landmark/museum)
  // by AI-recognised place name or by EXIF timestamp window on the same day.
  const matchedPlan = await attachToPlannedMatch(entryId, result.name, result.kind);
  if (matchedPlan) {
    if (matchedPlan.kind === "restaurant") {
      try {
        await fetchGoogleRatings({ data: { entryIds: [matchedPlan.id] } });
      } catch (e) {
        console.error("Google rating lookup failed", e);
      }
    } else if (matchedPlan.kind === "landmark" && (result.name || matchedPlan.title)) {
      try {
        const lm = await findOrCreateLandmark({
          userId,
          name: result.name || matchedPlan.title!,
          placeName: result.place || null,
          tripId: matchedPlan.trip_id,
          cityId: matchedPlan.city_id,
        });
        await supabase
          .from("entries")
          .update({ landmark_id: lm.id })
          .eq("id", matchedPlan.id);
        void ensureEnrichment(lm).catch(() => {});
      } catch {
        // Ignore enrichment errors
      }
    }
    return;
  }

  // Unmatched photo recognised as a restaurant: name this entry and fetch Google rating.
  if (result.kind === "restaurant" && result.name) {
    await supabase
      .from("entries")
      .update({ kind: "restaurant", title: result.name, place_name: result.place || null })
      .eq("id", entryId);
    try {
      await fetchGoogleRatings({ data: { entryIds: [entryId] } });
    } catch (e) {
      console.error("Google rating lookup failed", e);
    }
  }
}

/**
 * Moves the photo onto a planned entry in the same trip whose name matches OR
 * whose scheduled timestamp falls within 3 hours on the same day, confirms it,
 * and removes the temporary photo entry.
 */
async function attachToPlannedMatch(
  photoEntryId: string,
  name: string,
  detectedKind: "photo" | "landmark" | "restaurant",
): Promise<{
  id: string;
  kind: "photo" | "landmark" | "restaurant" | "jot";
  title: string | null;
  trip_id: string | null;
  city_id: string | null;
} | null> {
  const { data: src } = await supabase
    .from("entries")
    .select("id, trip_id, city_id, occurred_at")
    .eq("id", photoEntryId)
    .maybeSingle();
  if (!src?.trip_id) return null;

  const { data: plans } = await supabase
    .from("entries")
    .select("id, title, place_name, city_id, kind, occurred_at, date_unknown")
    .eq("trip_id", src.trip_id)
    .eq("status", "planned");
  if (!plans?.length) return null;

  const match = findBestPlannedMatch({
    plans: plans as PlannedMatchCandidate[],
    name,
    detectedKind,
    photoOccurredAt: src.occurred_at,
    photoCityId: src.city_id,
  });

  if (!match) return null;

  const { error: moveErr } = await supabase
    .from("entry_photos")
    .update({ entry_id: match.id })
    .eq("entry_id", photoEntryId);
  if (moveErr) return null;

  const resolvedKind = (
    match.kind === "restaurant" || match.kind === "landmark"
      ? match.kind
      : detectedKind !== "photo"
        ? detectedKind
        : match.kind
  ) as "photo" | "landmark" | "restaurant" | "jot";
  const resolvedCityId = match.city_id ?? src.city_id;

  await supabase
    .from("entries")
    .update({
      status: "confirmed",
      date_unknown: false,
      kind: resolvedKind,
      trip_id: src.trip_id,
      city_id: resolvedCityId,
    })
    .eq("id", match.id);
  await supabase.from("entries").delete().eq("id", photoEntryId);
  return {
    id: match.id,
    kind: resolvedKind,
    title: match.title,
    trip_id: src.trip_id,
    city_id: resolvedCityId,
  };
}

/** Re-run recognition for a single already-uploaded photo. */
export async function retryRecognition(entryId: string, storagePath: string, hash: string | null) {
  if (storagePath.startsWith("guest://")) {
    toast.info("Create a free account to run AI place recognition on your photos.");
    return;
  }
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) return;
  await supabase.from("entries").update({ ai_status: "processing", ai_error: null }).eq("id", entryId);
  try {
    const { data: file, error } = await supabase.storage.from("memories").download(storagePath);
    if (error || !file) throw error ?? new Error("Photo unavailable");
    const dataUrl = await blobToDataUrl(file);
    await runAi(entryId, hash ?? storagePath, uid, dataUrl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Recognition failed";
    await supabase
      .from("entries")
      .update({
        ai_status: "failed",
        ai_processed_at: new Date().toISOString(),
        ai_error: msg,
      })
      .eq("id", entryId);
    toast.error(msg);
  }
  onChanged?.();
}

type BatchContext = {
  userId: string | null; // null = Guest mode (saved locally in IndexedDB)
  tripId: string | null;
  cityId: string | null;
  cities?: CityMatchCandidate[] | undefined;
  autoSortCities?: boolean | undefined;
  maxAiAllowed?: number;
};

type PreparedUploadPhoto = {
  index: number;
  file: File;
  item: QueueItem;
  opt: Awaited<ReturnType<typeof optimizePhoto>>;
  capturedAt: string;
  hasExplicitExifTime: boolean;
  lat: number | null;
  lng: number | null;
  cityId: string | null;
};

/**
 * Optimize -> dedupe -> auto-sort city -> auto-group same-meal/stop clusters ->
 * upload -> (async) AI vision + GPS restaurant recognition.
 * Keeps running after the user navigates away; a failed AI call never fails the upload.
 */
export async function enqueuePhotos(files: File[], ctx: BatchContext) {
  if (!files.length || state.running) return;

  const items: QueueItem[] = files.map((f, i) => ({
    id: `${Date.now()}-${i}`,
    name: f.name,
    status: "waiting",
    ai: "waiting",
  }));
  set({ running: true, phase: "preparing", items, total: files.length, uploaded: 0, failed: 0 });

  const prepared: PreparedUploadPhoto[] = [];
  const seenHashesInBatch = new Set<string>();
  const CONCURRENCY = 3;
  let prepCursor = 0;

  // Phase 1: Optimize, extract EXIF time/GPS, dedupe, and auto-assign city chapter
  async function prepWorker() {
    while (prepCursor < files.length) {
      const index = prepCursor++;
      const file = files[index]!;
      const item = items[index]!;
      try {
        patch(item.id, { status: "optimizing" });
        set({ phase: "optimizing" });
        const opt = await optimizePhoto(file);

        if (seenHashesInBatch.has(opt.hash)) {
          patch(item.id, { status: "duplicate", ai: "skipped" });
          continue;
        }
        seenHashesInBatch.add(opt.hash);

        if (ctx.userId) {
          const { data: dupe } = await supabase
            .from("entry_photos")
            .select("id")
            .eq("sha256", opt.hash)
            .limit(1)
            .maybeSingle();
          if (dupe) {
            patch(item.id, { status: "duplicate", ai: "skipped" });
            continue;
          }
        }

        const hasExplicitExifTime = Boolean(opt.meta.capturedAt);
        const capturedAt = opt.meta.capturedAt ?? new Date().toISOString();
        const resolvedCityId =
          ctx.autoSortCities && ctx.cities && ctx.cities.length > 0
            ? pickBestCityForPhoto({
                capturedAt: opt.meta.capturedAt,
                lat: opt.meta.lat,
                lng: opt.meta.lng,
                cities: ctx.cities,
                fallbackCityId: ctx.cityId,
              })
            : ctx.cityId;

        prepared.push({
          index,
          file,
          item,
          opt,
          capturedAt,
          hasExplicitExifTime,
          lat: opt.meta.lat,
          lng: opt.meta.lng,
          cityId: resolvedCityId,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Could not prepare photo";
        patch(item.id, { status: "failed", ai: "skipped", error: message });
        set({ failed: state.failed + 1 });
        toast.error(`Couldn't add “${file.name}”`, { description: message });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, prepWorker));

  // Phase 2: Auto-group photos from the same meal or stop into one memory cluster
  const clusters = clusterPhotosIntoStops(prepared);
  const aiJobs: {
    entryId: string;
    hash: string;
    dataUrl: string;
    itemId: string;
    lat: number | null;
    lng: number | null;
    cityHint?: string | undefined;
    cityId?: string | null | undefined;
  }[] = [];
  let aiBudgetRemaining = ctx.userId ? (ctx.maxAiAllowed ?? TIER_LIMITS.free.maxAiScans) : 0;

  let clusterCursor = 0;
  async function uploadClusterWorker() {
    while (clusterCursor < clusters.length) {
      const cluster = clusters[clusterCursor++]!;
      const lead = cluster[0]!;
      const firstCoords = cluster.find((p) => p.lat != null && p.lng != null);

      try {
        set({ phase: "uploading" });
        for (const p of cluster) patch(p.item.id, { status: "uploading" });

        // Guest Mode -> Save locally in browser IndexedDB (grouped into one entry!)
        if (!ctx.userId) {
          let sharedEntryId: string | undefined;
          for (const p of cluster) {
            const res = await addGuestPhotoEntry({
              tripId: ctx.tripId,
              cityId: p.cityId,
              existingEntryId: sharedEntryId,
              blob: p.opt.blob,
              mime: p.opt.mime,
              width: p.opt.width,
              height: p.opt.height,
              hash: p.opt.hash,
              capturedAt: p.capturedAt,
              lat: p.lat,
              lng: p.lng,
            });
            if ("duplicate" in res) {
              patch(p.item.id, { status: "duplicate", ai: "skipped" });
              continue;
            }
            if (!sharedEntryId) sharedEntryId = res.entry.id;
            patch(p.item.id, { status: "uploaded", ai: "skipped" });
            set({ uploaded: state.uploaded + 1 });
          }
          onChanged?.();
          continue;
        }

        // Cloud Mode -> Create 1 pending entry for the cluster and attach all its photos
        const shouldRunAi = aiBudgetRemaining > 0;
        if (shouldRunAi) aiBudgetRemaining--;

        const { data: entry, error: entryErr } = await supabase
          .from("entries")
          .insert({
            user_id: ctx.userId,
            trip_id: ctx.tripId,
            city_id: lead.cityId,
            kind: "photo",
            status: "pending",
            ai_status: shouldRunAi ? "processing" : "none",
            occurred_at: lead.capturedAt,
          })
          .select("id")
          .single();
        if (entryErr || !entry) throw entryErr ?? new Error("Could not save memory");

        let uploadedInCluster = 0;
        for (const p of cluster) {
          const path = `${ctx.userId}/${crypto.randomUUID()}.${p.opt.ext}`;
          const { error: upErr } = await supabase.storage
            .from("memories")
            .upload(path, p.opt.blob, { contentType: p.opt.mime, upsert: false });
          if (upErr) throw upErr;

          await supabase.from("entry_photos").insert({
            user_id: ctx.userId,
            entry_id: entry.id,
            storage_path: path,
            sha256: p.opt.hash,
            width: p.opt.width,
            height: p.opt.height,
            bytes: p.opt.blob.size,
            mime: p.opt.mime,
            captured_at: p.opt.meta.capturedAt,
            lat: p.lat,
            lng: p.lng,
          });
          uploadedInCluster++;
          patch(p.item.id, { status: "uploaded" });
          set({ uploaded: state.uploaded + 1 });
        }

        if (uploadedInCluster > 0 && shouldRunAi) {
          const matchedCity = ctx.cities?.find((c) => c.id === lead.cityId);
          const cityHint = matchedCity
            ? [matchedCity.name, matchedCity.country].filter(Boolean).join(", ")
            : undefined;
          aiJobs.push({
            entryId: entry.id,
            hash: lead.opt.hash,
            dataUrl: await blobToDataUrl(lead.opt.blob),
            itemId: lead.item.id,
            lat: firstCoords?.lat ?? null,
            lng: firstCoords?.lng ?? null,
            cityHint,
            cityId: lead.cityId,
          });
        } else {
          for (const p of cluster) patch(p.item.id, { ai: "skipped" });
        }
        onChanged?.();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Upload failed";
        for (const p of cluster) {
          patch(p.item.id, { status: "failed", ai: "skipped", error: message });
          set({ failed: state.failed + 1 });
        }
        toast.error(`Couldn't add “${lead.file.name}”`, { description: message });
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, clusters.length) }, uploadClusterWorker),
  );
  onChanged?.();

  if (prepared.length > clusters.length && clusters.length > 0) {
    toast.success(
      `Auto-grouped ${prepared.length} photos into ${clusters.length} ${clusters.length === 1 ? "stop" : "stops"} in your Inbox.`,
    );
  }

  // Phase 3: AI vision + GPS restaurant lookup (one per grouped stop)
  set({ phase: aiJobs.length ? "thinking" : "done" });
  let aiCursor = 0;

  async function aiWorker() {
    while (aiCursor < aiJobs.length) {
      const index = aiCursor++;
      const job = aiJobs[index]!;
      patch(job.itemId, { ai: "running" });
      try {
        await runAi(
          job.entryId,
          job.hash,
          ctx.userId!,
          job.dataUrl,
          {
            lat: job.lat,
            lng: job.lng,
          },
          job.cityHint,
          job.cityId,
        );
        patch(job.itemId, { ai: "done" });
      } catch (err) {
        await supabase
          .from("entries")
          .update({
            ai_status: "failed",
            ai_processed_at: new Date().toISOString(),
            ai_error: err instanceof Error ? err.message : "Recognition failed",
          })
          .eq("id", job.entryId);
        patch(job.itemId, { ai: "failed" });
      }
      onChanged?.();
    }
  }

  if (ctx.userId && aiJobs.length) {
    await Promise.all(Array.from({ length: Math.min(2, aiJobs.length) }, aiWorker));
  }
  set({ running: false, phase: "done" });
  onChanged?.();
}

/**
 * Automatically flushes any Guest local trip, city, entries, and IndexedDB photo blobs
 * into the user's permanent Supabase account right after they sign up or sign in.
 */
export async function syncGuestToSupabase(userId: string): Promise<number> {
  const guest = getGuestState();
  if (!guest.trips.length && !guest.entries.length && !guest.photos.length) {
    return 0;
  }

  let syncedEntries = 0;
  try {
    const tripIdMap = new Map<string, string>();
    const cityIdMap = new Map<string, string>();

    for (const gTrip of guest.trips) {
      const { data: createdTrip } = await supabase
        .from("trips")
        .insert({
          user_id: userId,
          title: gTrip.title,
          subtitle: gTrip.subtitle?.includes("Guest preview") ? null : gTrip.subtitle,
          start_date: gTrip.start_date,
          end_date: gTrip.end_date,
          is_active: gTrip.is_active,
        })
        .select("id")
        .single();
      if (createdTrip) {
        tripIdMap.set(gTrip.id, createdTrip.id);
      }
    }

    for (const gCity of guest.cities) {
      const mappedTripId = tripIdMap.get(gCity.trip_id);
      if (!mappedTripId) continue;
      const { data: createdCity } = await supabase
        .from("cities")
        .insert({
          user_id: userId,
          trip_id: mappedTripId,
          name: gCity.name,
          country: gCity.country,
          start_date: gCity.start_date,
          end_date: gCity.end_date,
          sort_order: gCity.sort_order,
          lat: gCity.lat,
          lng: gCity.lng,
        })
        .select("id")
        .single();
      if (createdCity) {
        cityIdMap.set(gCity.id, createdCity.id);
      }
    }

    let aiRemaining: number = TIER_LIMITS.free.maxAiScans;

    for (const gEntry of guest.entries) {
      const mappedTripId = gEntry.trip_id ? (tripIdMap.get(gEntry.trip_id) ?? null) : null;
      const mappedCityId = gEntry.city_id ? (cityIdMap.get(gEntry.city_id) ?? null) : null;
      const attachedPhotos = guest.photos.filter((p) => p.entry_id === gEntry.id);
      const shouldAi = attachedPhotos.length > 0 && aiRemaining > 0;
      if (shouldAi) aiRemaining--;

      const { data: createdEntry } = await supabase
        .from("entries")
        .insert({
          user_id: userId,
          trip_id: mappedTripId,
          city_id: mappedCityId,
          kind: gEntry.kind,
          title: gEntry.title,
          body: gEntry.body,
          place_name: gEntry.place_name,
          occurred_at: gEntry.occurred_at,
          status: gEntry.status,
          ai_status: shouldAi ? "processing" : "none",
          cuisine_type: gEntry.cuisine_type,
          price_tier: gEntry.price_tier,
          personal_rating: gEntry.personal_rating,
          date_unknown: gEntry.date_unknown ?? false,
        })
        .select("id")
        .single();

      if (!createdEntry) continue;
      syncedEntries++;

      for (const gPhoto of attachedPhotos) {
        const blob = await getGuestBlob(gPhoto.storage_path);
        if (!blob) continue;
        const ext = gPhoto.mime === "image/webp" ? "webp" : "jpg";
        const cloudPath = `${userId}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("memories")
          .upload(cloudPath, blob, { contentType: gPhoto.mime, upsert: false });
        if (upErr) continue;

        await supabase.from("entry_photos").insert({
          user_id: userId,
          entry_id: createdEntry.id,
          storage_path: cloudPath,
          sha256: gPhoto.sha256,
          width: gPhoto.width,
          height: gPhoto.height,
          bytes: gPhoto.bytes,
          mime: gPhoto.mime,
          captured_at: gPhoto.captured_at,
          lat: gPhoto.lat,
          lng: gPhoto.lng,
        });

        if (shouldAi) {
          const dataUrl = await blobToDataUrl(blob);
          void runAi(
            createdEntry.id,
            gPhoto.sha256 ?? cloudPath,
            userId,
            dataUrl,
          ).catch(() => {});
        }
      }
    }

    await clearGuestState();
    onChanged?.();
  } catch (e) {
    console.error("Failed to sync guest state to Supabase:", e);
  }
  return syncedEntries;
}
