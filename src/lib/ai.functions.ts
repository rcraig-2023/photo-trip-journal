import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  dedupeItinerary,
  getUserAccessState,
  TIER_LIMITS,
  type ItineraryItem,
} from "@/lib/tiers";
import { z } from "zod";

export { dedupeItinerary, getUserAccessState, type ItineraryItem };

const MODEL = "google/gemini-3.8-flash";

async function askGemini(body: unknown) {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new Error("AI is not configured yet.");

  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const message = await res.text();
    if (res.status === 429) throw new Error("Too many requests — try again in a moment.");
    if (res.status === 402) throw new Error("AI credits are used up for this workspace.");
    throw new Error(message.slice(0, 200) || "AI request failed");
  }

  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return json.choices?.[0]?.message?.content ?? "";
}

function parseJson<T>(raw: string): T | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as T;
  } catch {
    return null;
  }
}

const IdentifyInput = z.object({
  imageDataUrl: z.string().min(32).max(6_000_000),
  cityHint: z.string().max(200).optional(),
  gpsPlaceHint: z.string().max(250).optional(),
});

export const identifyLandmark = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => IdentifyInput.parse(d))
  .handler(async ({ data, context }) => {
    const access = await getUserAccessState(
      context.supabase,
      context.userId,
      context.claims as Record<string, unknown>,
    );
    if (!access.isPaid) {
      const { count } = await context.supabase
        .from("ai_image_results")
        .select("id", { count: "exact", head: true })
        .eq("user_id", context.userId);
      if ((count ?? 0) >= TIER_LIMITS.free.maxAiScans) {
        throw new Error(
          `Free accounts include ${TIER_LIMITS.free.maxAiScans} AI place recognitions. Unlock a Trip Pass or Touri Pro for unlimited recognition.`,
        );
      }
    }

    const locationContext = [
      data.cityHint ? `The traveler's trip destination is: ${data.cityHint}.` : null,
      data.gpsPlaceHint ? `The photo's GPS coordinates point near: ${data.gpsPlaceHint}.` : null,
    ]
      .filter(Boolean)
      .join(" ");

    const raw = await askGemini({
      model: MODEL,
      messages: [
        {
          role: "system",
          content: `You identify places in travel photos. ${locationContext} Reply with strict JSON only: {"name": string, "kind": "landmark"|"restaurant"|"photo", "spotType": "Restaurant"|"Café"|"Bakery"|"Bar"|"Dessert"|"", "place": string, "confidence": number between 0 and 1, "explanation": string}. "place" is "City, Country". "explanation" is one short sentence starting "This photo appears to show".
Rules:
- Use kind "restaurant" for ALL food & drink spots (restaurants, cafés, coffee shops, bakeries, bars, dessert/ice cream/frozen yogurt shops) and set "spotType" to the best fit: "Café" for coffee/tea/matcha shops, "Bakery" for bakeries/pastries, "Bar" for cocktail/wine bars/pubs, "Dessert" for ice cream/gelato/frozen yogurt/sweets, or "Restaurant" for meals. For non-food spots, set "spotType" to "".
- ALWAYS set "place" to the traveler's trip destination (${data.cityHint ?? "City, Country"}) when provided — even if a coffee cup, bag, or brand logo mentions another city (for example, "Canyon Coffee LA" has a New York location).
- NEVER guess a landmark or gallery in a different city or country than the traveler's trip destination.
- If the photo shows food, drinks, or an art exhibition without clear signage confirming a venue in ${data.cityHint ?? "the trip city"} and no GPS hint confirms the venue name, return name "", kind "photo" (or "restaurant" with appropriate "spotType" only if clearly a meal/cafe/dessert), confidence 0, and place "${data.cityHint ?? ""}". Never guess.`,
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: data.cityHint
                ? `What place in ${data.cityHint} is this? JSON only.`
                : "What place is this? JSON only.",
            },
            { type: "image_url", image_url: { url: data.imageDataUrl } },
          ],
        },
      ],
    });

    const parsed = parseJson<{
      name?: string;
      kind?: string;
      spotType?: string;
      place?: string;
      confidence?: number;
      explanation?: string;
    }>(raw);

    const empty = {
      name: "",
      kind: "photo" as const,
      spotType: "",
      place: "",
      confidence: 0,
      explanation: "",
    };
    if (!parsed) return empty;

    const confidence = Math.max(0, Math.min(1, Number(parsed.confidence ?? 0)));
    let name = parsed.name ?? "";
    let kind = (parsed.kind === "restaurant"
      ? "restaurant"
      : parsed.kind === "landmark"
        ? "landmark"
        : "photo") as "restaurant" | "landmark" | "photo";
    const validSpotTypes = new Set(["Restaurant", "Café", "Bakery", "Bar", "Dessert"]);
    let spotType =
      kind === "restaurant" && parsed.spotType && validSpotTypes.has(parsed.spotType)
        ? parsed.spotType
        : "";
    let place = parsed.place ?? "";
    let explanation = parsed.explanation ?? "";
    let finalConfidence = confidence;

    // Enforce server-side trip-city grounding so wrong-city landmarks/places are never returned
    if (data.cityHint) {
      const targetCity = data.cityHint.split(",")[0]?.trim().toLowerCase() ?? "";
      const placeMatches = !place || !targetCity || place.toLowerCase().includes(targetCity);
      if (!placeMatches) {
        if (kind === "landmark") {
          name = "";
          kind = "photo";
          spotType = "";
          finalConfidence = 0;
          explanation = "";
        }
        place = data.cityHint;
      } else if (!place) {
        place = data.cityHint;
      }
    }

    return {
      name,
      kind,
      spotType,
      place,
      confidence: finalConfidence,
      explanation,
    };
  });

const EnrichInput = z.object({
  name: z.string().min(1).max(200),
  place: z.string().max(200).optional(),
});

/** Runs once per landmark, after the traveller confirms it. */
export const enrichLandmark = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => EnrichInput.parse(d))
  .handler(async ({ data, context }) => {
    const access = await getUserAccessState(
      context.supabase,
      context.userId,
      context.claims as Record<string, unknown>,
    );
    if (!access.isPaid) {
      const { count } = await context.supabase
        .from("landmarks")
        .select("id", { count: "exact", head: true })
        .eq("user_id", context.userId)
        .not("enriched_at", "is", null);
      if ((count ?? 0) >= TIER_LIMITS.free.maxAiScans) {
        throw new Error(
          "Free landmark notes limit reached. Unlock a Trip Pass or Touri Pro for unlimited notes.",
        );
      }
    }

    const raw = await askGemini({
      model: MODEL,
      messages: [
        {
          role: "system",
          content:
            'You write short, warm travel-journal notes. Reply with strict JSON only: {"description": string, "history": string, "culture": string, "fun_fact": string, "caption": string}. Each field is one or two plain sentences, no markdown, no lists. "caption" is a short first-person caption a traveller could use.',
        },
        {
          role: "user",
          content: `Write notes about ${data.name}${data.place ? ` in ${data.place}` : ""}. JSON only.`,
        },
      ],
    });

    const parsed = parseJson<{
      description?: string;
      history?: string;
      culture?: string;
      fun_fact?: string;
      caption?: string;
    }>(raw);
    if (!parsed) throw new Error("Could not write notes for this place.");

    return {
      description: parsed.description ?? "",
      history: parsed.history ?? "",
      culture: parsed.culture ?? "",
      fun_fact: parsed.fun_fact ?? "",
      caption: parsed.caption ?? "",
    };
  });

const ItineraryInput = z.object({
  text: z.string().min(3).max(20_000),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  cities: z.array(z.string().max(120)).max(50),
});

/** Turns messy pasted itinerary text into planned entries anchored to the trip dates. */
export const parseItinerary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => ItineraryInput.parse(d))
  .handler(async ({ data, context }) => {
    const access = await getUserAccessState(
      context.supabase,
      context.userId,
      context.claims as Record<string, unknown>,
    );
    if (!access.isPaid) {
      throw new Error(
        "AI Itinerary Import is a Trip Pass / Touri Pro feature. Upgrade to turn pasted notes into a timeline.",
      );
    }

    const raw = await askGemini({
      model: MODEL,
      messages: [
        {
          role: "system",
          content: `You turn unstructured travel itineraries into structured plans. The text may be out of order, abbreviated or missing dates.
Trip start date: ${data.startDate ?? "unknown"}. Trip end date: ${data.endDate ?? "unknown"}.
Cities on this trip: ${data.cities.join(", ") || "unknown"}.
Reply with strict JSON only: {"items": [{"title": string, "kind": "landmark"|"restaurant"|"jot", "place": string, "city": string, "note": string, "occurred_at": string|null}]}.
Rules:
- One item per distinct place or activity. "restaurant" for food/drink places, "landmark" for sights/museums/places, "jot" for anything else (transfers, reminders).
- Anchor relative terms ("Day 1", "Friday", "the next morning", "last night") to the trip dates. Day 1 = trip start date. Weekdays refer to the first matching day within the trip range.
- occurred_at is local time as "YYYY-MM-DDTHH:MM". If a day is implied but no time, use a sensible time (breakfast 09:00, lunch 13:00, dinner 20:00, sights 11:00).
- If no date is implied at all, occurred_at MUST be null. Never invent dates.
- "city" must be one of the listed cities when it clearly matches, otherwise "".
- "note" is a short plain sentence from the source text, or "".
- You must never create duplicate events. If a location or activity is mentioned multiple times for the same day, consolidate it into a single entry.`,
        },
        { role: "user", content: data.text },
      ],
    });

    const parsed = parseJson<{ items?: Partial<ItineraryItem>[] }>(raw);
    if (!parsed?.items) throw new Error("Could not read that itinerary. Try pasting it again.");

    const items = parsed.items
      .filter((i) => i.title && typeof i.title === "string")
      .slice(0, 80)
      .map<ItineraryItem>((i) => ({
        title: String(i.title).slice(0, 200),
        kind: i.kind === "restaurant" || i.kind === "landmark" ? i.kind : "jot",
        place: String(i.place ?? "").slice(0, 200),
        city: String(i.city ?? ""),
        note: String(i.note ?? "").slice(0, 500),
        occurred_at:
          typeof i.occurred_at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(i.occurred_at)
            ? i.occurred_at.slice(0, 16)
            : null,
      }));

    return dedupeItinerary(items);
  });

const RatingsInput = z.object({ entryIds: z.array(z.string().uuid()).min(1).max(80) });

/**
 * Looks up Google rating + review count for restaurant entries and saves them.
 * Reuses cached ratings first and enforces Free tier lookup limits.
 */
export const fetchGoogleRatings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => RatingsInput.parse(d))
  .handler(async ({ data, context }) => {
    const key = process.env["GOOGLE_PLACES_API_KEY"];
    if (!key) return { updated: 0, skipped: "missing_key" as const };

    const access = await getUserAccessState(
      context.supabase,
      context.userId,
      context.claims as Record<string, unknown>,
    );

    let usedLookups = 0;
    if (!access.isPaid) {
      const { count } = await context.supabase
        .from("entries")
        .select("id", { count: "exact", head: true })
        .eq("user_id", context.userId)
        .not("google_rating", "is", null);
      usedLookups = count ?? 0;
      if (usedLookups >= TIER_LIMITS.free.maxGoogleLookups) {
        return { updated: 0, skipped: "quota_exceeded" as const };
      }
    }

    const { data: rows, error } = await context.supabase
      .from("entries")
      .select("id, kind, title, place_name, cities(name, country)")
      .in("id", data.entryIds)
      .eq("kind", "restaurant");
    if (error) throw new Error(error.message);

    let updated = 0;
    for (const row of rows ?? []) {
      if (!access.isPaid && usedLookups >= TIER_LIMITS.free.maxGoogleLookups) {
        break;
      }

      const r = row as unknown as {
        id: string;
        title: string | null;
        place_name: string | null;
        cities: { name: string; country: string | null } | null;
      };
      if (!r.title) continue;

      // 1. Check existing cached ratings in the user's entries first ($0 API cost)
      const { data: cached } = await context.supabase
        .from("entries")
        .select("google_rating, google_review_count")
        .ilike("title", r.title)
        .not("google_rating", "is", null)
        .limit(1)
        .maybeSingle();

      if (cached?.google_rating != null) {
        const { error: cacheUpErr } = await context.supabase
          .from("entries")
          .update({
            google_rating: cached.google_rating,
            google_review_count: cached.google_review_count ?? 0,
          })
          .eq("id", r.id);
        if (!cacheUpErr) updated++;
        continue;
      }

      const query = [r.title, r.place_name, r.cities?.name, r.cities?.country]
        .filter(Boolean)
        .join(", ");
      if (!query) continue;

      try {
        const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask": "places.rating,places.userRatingCount",
          },
          body: JSON.stringify({ textQuery: query, includedType: "restaurant", pageSize: 1 }),
        });
        if (!res.ok) {
          console.error(`Places lookup failed [${res.status}]: ${await res.text()}`);
          continue;
        }
        const json = (await res.json()) as {
          places?: { rating?: number; userRatingCount?: number }[];
        };
        const place = json.places?.[0];
        if (!place || place.rating == null) continue;
        const { error: upErr } = await context.supabase
          .from("entries")
          .update({
            google_rating: place.rating,
            google_review_count: place.userRatingCount ?? 0,
          })
          .eq("id", r.id);
        if (!upErr) {
          updated++;
          usedLookups++;
        }
      } catch (e) {
        console.error("Places lookup error", e);
      }
    }
    return { updated, skipped: null };
  });

const GpsPlaceInput = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export type GpsPlaceSuggestion = {
  name: string;
  kind: "restaurant" | "landmark" | "photo";
  place: string;
  cuisineType: string | null;
  priceTier: number | null;
  googleRating: number | null;
  googleReviewCount: number | null;
  source: "google_gps" | "osm_gps";
};

const GOOGLE_PRICE_TO_TIER: Record<string, number> = {
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

const FOOD_TYPES = new Set([
  "restaurant",
  "cafe",
  "bakery",
  "bar",
  "coffee_shop",
  "fast_food_restaurant",
  "brunch_restaurant",
  "pizza_restaurant",
  "ramen_restaurant",
  "sushi_restaurant",
  "steak_house",
  "seafood_restaurant",
  "ice_cream_shop",
  "dessert_shop",
  "wine_bar",
  "pub",
  "bistro",
  "meal_takeaway",
]);

/**
 * Uses photo EXIF GPS coordinates to identify the restaurant, cafe, or landmark
 * right where the traveler took the photo (especially helpful for close-up food shots).
 */
export const lookupNearbyPlaceByGps = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => GpsPlaceInput.parse(d))
  .handler(async ({ data }): Promise<GpsPlaceSuggestion | null> => {
    const key = process.env["GOOGLE_PLACES_API_KEY"];

    if (key) {
      try {
        const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask":
              "places.displayName,places.primaryType,places.primaryTypeDisplayName,places.formattedAddress,places.rating,places.userRatingCount,places.priceLevel",
          },
          body: JSON.stringify({
            includedTypes: [
              "restaurant",
              "cafe",
              "bakery",
              "bar",
              "coffee_shop",
              "museum",
              "tourist_attraction",
              "art_gallery",
              "historical_landmark",
            ],
            maxResultCount: 3,
            rankPreference: "DISTANCE",
            locationRestriction: {
              circle: {
                center: { latitude: data.lat, longitude: data.lng },
                radius: 85,
              },
            },
          }),
        });

        if (res.ok) {
          const json = (await res.json()) as {
            places?: {
              displayName?: { text?: string };
              primaryType?: string;
              primaryTypeDisplayName?: { text?: string };
              formattedAddress?: string;
              rating?: number;
              userRatingCount?: number;
              priceLevel?: string;
            }[];
          };
          const best = json.places?.[0];
          if (best?.displayName?.text) {
            const pType = (best.primaryType ?? "").toLowerCase();
            const isFood =
              FOOD_TYPES.has(pType) ||
              pType.includes("restaurant") ||
              pType.includes("cafe") ||
              pType.includes("bar") ||
              pType.includes("bakery") ||
              pType.includes("coffee");
            return {
              name: best.displayName.text,
              kind: isFood ? "restaurant" : "landmark",
              place: best.formattedAddress ?? "",
              cuisineType: isFood ? (best.primaryTypeDisplayName?.text ?? null) : null,
              priceTier: best.priceLevel ? (GOOGLE_PRICE_TO_TIER[best.priceLevel] ?? null) : null,
              googleRating: best.rating ?? null,
              googleReviewCount: best.userRatingCount ?? null,
              source: "google_gps",
            };
          }
        }
      } catch (e) {
        console.error("Google GPS nearby lookup failed", e);
      }
    }

    // Fallback: OpenStreetMap Nominatim reverse geocode for named restaurants/cafes/landmarks
    try {
      const osmRes = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${data.lat}&lon=${data.lng}&zoom=18&addressdetails=1`,
        {
          headers: {
            Accept: "application/json",
            "User-Agent": "TouriTravelJournal/1.0",
          },
        },
      );
      if (!osmRes.ok) return null;
      const osm = (await osmRes.json()) as {
        name?: string;
        category?: string;
        type?: string;
        address?: {
          city?: string;
          town?: string;
          village?: string;
          suburb?: string;
          country?: string;
          road?: string;
        };
      };
      const name = osm.name?.trim();
      if (!name) return null;
      const cat = (osm.category ?? "").toLowerCase();
      const typ = (osm.type ?? "").toLowerCase();
      const isFood =
        cat === "amenity" &&
        ["restaurant", "cafe", "bar", "pub", "bakery", "fast_food", "ice_cream", "biergarten"].includes(
          typ,
        );
      const isLandmark =
        cat === "tourism" || cat === "historic" || (cat === "amenity" && ["arts_centre", "theatre"].includes(typ));

      if (!isFood && !isLandmark) return null;
      const cityLabel = osm.address?.city ?? osm.address?.town ?? osm.address?.village ?? "";
      const place = [osm.address?.road, cityLabel, osm.address?.country]
        .filter(Boolean)
        .join(", ");
      return {
        name,
        kind: isFood ? "restaurant" : "landmark",
        place,
        cuisineType: isFood && typ !== "restaurant" ? typ.replace(/_/g, " ") : null,
        priceTier: null,
        googleRating: null,
        googleReviewCount: null,
        source: "osm_gps",
      };
    } catch {
      return null;
    }
  });
