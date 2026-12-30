import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  Images,
  Landmark,
  Loader2,
  MapPin,
  Scissors,
  SkipForward,
  Sparkles,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import { Photo } from "@/components/Photo";
import { supabase } from "@/integrations/supabase/client";
import { fetchGoogleRatings } from "@/lib/ai.functions";
import {
  deleteGuestEntries,
  updateGuestEntriesStatus,
  updateGuestEntry,
} from "@/lib/guestStore";
import { ensureEnrichment, findOrCreateLandmark } from "@/lib/landmarks";
import { PRICE_LABEL, fmtTime, type Entry, type Kind } from "@/lib/touri";
import { inferFoodSpotType } from "@/lib/uploadQueue";
import { cn } from "@/lib/utils";

const QUICK_SCORES = [5, 6, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const;
const FOOD_SPOT_TYPES = ["Restaurant", "Café", "Bakery", "Bar", "Dessert"] as const;

function getCityGroundedAi(entry: Entry) {
  const tripCityLabel = entry.cities?.name
    ? [entry.cities.name, entry.cities.country].filter(Boolean).join(", ")
    : null;
  const aiPlaceMismatchesCity =
    Boolean(tripCityLabel) &&
    Boolean(entry.ai_place) &&
    !entry.ai_place!.toLowerCase().includes(entry.cities!.name.trim().toLowerCase());

  // Cross-city landmark guess (e.g. Bonhams · London on a New York trip): reject hallucination
  const isCrossCityLandmark =
    aiPlaceMismatchesCity && entry.kind === "landmark" && !entry.title;

  return {
    tripCityLabel,
    displayPlace: tripCityLabel ?? entry.ai_place ?? entry.place_name ?? null,
    suggestion: isCrossCityLandmark ? null : entry.ai_suggestion,
    isCrossCityLandmark,
  };
}

export function QuickRateInboxDeck({ entries }: { entries: Entry[] }) {
  const qc = useQueryClient();
  const [cursor, setCursor] = useState(0);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [busy, setBusy] = useState(false);

  const safeIndex = entries.length > 0 ? cursor % entries.length : 0;
  const entry = entries[safeIndex] ?? null;

  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Kind>("photo");
  const [spotType, setSpotType] = useState<string>("");
  const [rating, setRating] = useState<number | null>(null);
  const [priceTier, setPriceTier] = useState<number | null>(null);
  const [body, setBody] = useState("");

  useEffect(() => {
    if (!entry) return;
    const grounded = getCityGroundedAi(entry);
    setActivePhotoIdx(0);
    setTitle(entry.title ?? grounded.suggestion ?? "");
    const inferredKind: Kind = grounded.isCrossCityLandmark
      ? "photo"
      : entry.kind === "restaurant" || entry.kind === "landmark"
        ? entry.kind
        : grounded.suggestion
          ? "landmark"
          : "photo";
    setKind(inferredKind);
    const inferredSpot =
      entry.cuisine_type ??
      (inferredKind === "restaurant"
        ? (inferFoodSpotType(entry.title ?? grounded.suggestion, entry.ai_explanation) ?? "")
        : "");
    setSpotType(inferredSpot);
    setRating(entry.personal_rating != null ? Number(entry.personal_rating) : null);
    setPriceTier(entry.price_tier ?? null);
    setBody(entry.body ?? "");
  }, [entry?.id]);

  if (!entry) return null;

  const grounded = getCityGroundedAi(entry);
  const photos = entry.entry_photos ?? [];
  const shownPhoto = photos[activePhotoIdx] ?? photos[0] ?? null;
  const isRateable = kind === "restaurant" || kind === "landmark";

  async function handleConfirmAndNext() {
    if (!entry || busy) return;
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      const cleanTitle = title.trim() || grounded.suggestion || null;
      const cleanBody = body.trim() || null;

      if (!uid || entry.id.startsWith("guest-")) {
        updateGuestEntry(entry.id, {
          title: cleanTitle,
          kind,
          body: cleanBody,
          cuisine_type: kind === "restaurant" ? (spotType || null) : null,
          personal_rating: isRateable ? rating : null,
          price_tier: kind === "restaurant" ? priceTier : null,
        });
        updateGuestEntriesStatus([entry.id], "confirmed");
        toast.success(cleanTitle ? `Logged "${cleanTitle}"` : "Memory confirmed.");
        await qc.invalidateQueries();
        return;
      }

      let landmarkId = entry.landmark_id;
      if (kind === "landmark" && cleanTitle) {
        const lm = await findOrCreateLandmark({
          userId: uid,
          name: cleanTitle,
          placeName: grounded.displayPlace,
          tripId: entry.trip_id,
          cityId: entry.city_id,
        });
        landmarkId = lm.id;
        void ensureEnrichment(lm).then(() => qc.invalidateQueries());
      }

      const { error } = await supabase
        .from("entries")
        .update({
          title: cleanTitle,
          kind,
          body: cleanBody,
          status: "confirmed",
          landmark_id: landmarkId,
          place_name: grounded.displayPlace,
          cuisine_type: kind === "restaurant" ? (spotType || null) : null,
          personal_rating: isRateable ? rating : null,
          price_tier: kind === "restaurant" ? priceTier : null,
        })
        .eq("id", entry.id);
      if (error) throw error;

      if (kind === "restaurant" && cleanTitle && entry.google_rating == null) {
        void fetchGoogleRatings({ data: { entryIds: [entry.id] } })
          .then(() => qc.invalidateQueries())
          .catch(() => {});
      }

      toast.success(
        cleanTitle
          ? `Logged "${cleanTitle}"${isRateable && rating != null ? ` · ${rating.toFixed(1)}/10` : ""}`
          : "Memory confirmed.",
      );
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not confirm memory.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDiscard() {
    if (!entry || busy) return;
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      if (!uid || entry.id.startsWith("guest-")) {
        deleteGuestEntries([entry.id]);
      } else {
        const { error } = await supabase.from("entries").delete().eq("id", entry.id);
        if (error) throw error;
      }
      toast.success("Discarded.");
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not discard memory.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSplitCurrentPhoto() {
    if (!entry || !shownPhoto || photos.length <= 1 || busy) return;
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      if (!uid || entry.id.startsWith("guest-")) {
        toast.info("Splitting grouped photos is available for signed-in cloud trips.");
        return;
      }

      const { data: newEntry, error: createErr } = await supabase
        .from("entries")
        .insert({
          user_id: uid,
          trip_id: entry.trip_id,
          city_id: entry.city_id,
          kind: "photo",
          status: "pending",
          ai_status: "none",
          occurred_at: entry.occurred_at,
        })
        .select("id")
        .single();
      if (createErr || !newEntry) throw createErr ?? new Error("Could not create separate stop.");

      const { error: moveErr } = await supabase
        .from("entry_photos")
        .update({ entry_id: newEntry.id })
        .eq("id", shownPhoto.id);
      if (moveErr) throw moveErr;

      setActivePhotoIdx(0);
      toast.success("Split photo into its own stop in your Inbox.");
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not split photo.");
    } finally {
      setBusy(false);
    }
  }

  const capturedDateLabel = new Date(entry.occurred_at).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return (
    <div className="px-6 pt-5 pb-10">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="eyebrow text-accent">
          Quick Review · {safeIndex + 1} of {entries.length}
        </span>
        <span className="timecode text-xs text-muted-foreground">
          {capturedDateLabel} · {fmtTime(entry.occurred_at)}
          {photos.length > 1 ? ` · ${photos.length} photos grouped` : ""}
        </span>
      </div>

      <div className="overflow-hidden border border-rule bg-paper md:grid md:grid-cols-12">
        {/* Left: Photo preview + grouped thumbnails */}
        <div className="border-b border-rule bg-muted/40 md:col-span-5 md:border-b-0 md:border-r">
          {shownPhoto ? (
            <div className="relative aspect-[4/3] w-full md:aspect-[4/4]">
              <Photo
                path={shownPhoto.storage_path}
                alt={title || "Uploaded memory"}
                className="h-full w-full"
              />
              {photos.length > 1 && (
                <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 bg-black/70 px-2 py-0.5 text-[0.65rem] font-medium text-white">
                  <Images className="size-3" />
                  {activePhotoIdx + 1}/{photos.length}
                </span>
              )}
            </div>
          ) : (
            <div className="flex aspect-[4/3] w-full items-center justify-center">
              <span className="eyebrow">No photo</span>
            </div>
          )}

          {photos.length > 1 && (
            <div className="border-t border-rule bg-background p-2">
              <div className="flex items-center justify-between gap-2 pb-1.5">
                <span className="timecode text-[0.62rem] uppercase tracking-[0.12em] text-muted-foreground">
                  {photos.length} grouped photos
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSplitCurrentPhoto()}
                  className="inline-flex items-center gap-1 text-[0.62rem] font-medium uppercase tracking-[0.12em] text-accent hover:underline disabled:opacity-40"
                >
                  <Scissors className="size-3" />
                  <span>Separate this photo</span>
                </button>
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {photos.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActivePhotoIdx(idx)}
                    className={cn(
                      "size-12 shrink-0 overflow-hidden border transition-all",
                      idx === activePhotoIdx
                        ? "border-accent ring-1 ring-accent"
                        : "border-rule opacity-70 hover:opacity-100",
                    )}
                  >
                    <Photo path={p.storage_path} alt="" className="h-full w-full" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Rapid-Fire Name, Kind, 1-Tap Rating & Confirm */}
        <div className="flex flex-col p-5 md:col-span-7 md:p-6">
          {grounded.suggestion && (
            <div className="mb-3 inline-flex items-center gap-1.5 self-start border border-accent/40 bg-accent/10 px-2.5 py-1 text-[0.65rem] uppercase tracking-[0.12em] text-accent">
              <Sparkles className="size-3" />
              <span>
                {entry.ai_explanation?.includes("GPS")
                  ? "Matched via GPS"
                  : "AI Suggested"}
                {grounded.displayPlace ? ` · ${grounded.displayPlace}` : ""}
              </span>
            </div>
          )}

          <label className="eyebrow block text-[0.62rem]">Place or Memory Name</label>
          <input
            value={title}
            onChange={(ev) => setTitle(ev.target.value)}
            placeholder="Name this spot (optional)…"
            className="display mt-1 w-full border-b border-rule bg-transparent pb-2 text-2xl outline-none transition-colors focus:border-accent placeholder:text-muted-foreground/45"
          />

          {/* Kind pills */}
          <div className="mt-4 flex flex-wrap gap-2">
            {(
              [
                { k: "restaurant", label: "Food & Drink", icon: UtensilsCrossed },
                { k: "landmark", label: "Sight & Culture", icon: Landmark },
                { k: "photo", label: "Just a Photo", icon: MapPin },
              ] as const
            ).map(({ k, label, icon: Icon }) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cn(
                  "inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs uppercase tracking-[0.12em] transition-colors",
                  kind === k
                    ? "border-accent bg-accent text-accent-foreground"
                    : "border-rule bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* 1-Tap Spot Type Row for Food & Drink */}
          {kind === "restaurant" && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="eyebrow mr-1 text-[0.6rem]">Spot Type</span>
              {FOOD_SPOT_TYPES.map((t) => {
                const active = spotType.toLowerCase() === t.toLowerCase();
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSpotType(active ? "" : t)}
                    className={cn(
                      "border px-2.5 py-1 text-[0.68rem] uppercase tracking-[0.1em] transition-colors",
                      active
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-rule bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          )}

          {/* 1-Tap Quick Rating Row */}
          {isRateable && (
            <div className="mt-5">
              <div className="flex items-baseline justify-between">
                <span className="eyebrow text-[0.62rem]">1-Tap Rating (Out of 10)</span>
                {rating != null && (
                  <button
                    type="button"
                    onClick={() => setRating(null)}
                    className="text-[0.65rem] uppercase tracking-[0.12em] text-muted-foreground underline"
                  >
                    Clear ({rating.toFixed(1)})
                  </button>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_SCORES.map((score) => {
                  const active = rating === score;
                  return (
                    <button
                      key={score}
                      type="button"
                      onClick={() => setRating(active ? null : score)}
                      className={cn(
                        "min-w-[2.5rem] border px-2 py-1.5 text-xs font-medium tabular-nums transition-colors",
                        active
                          ? "border-accent bg-accent text-accent-foreground"
                          : "border-rule bg-background text-foreground hover:border-accent",
                      )}
                    >
                      {score}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quick Price Pills for Restaurants */}
          {kind === "restaurant" && (
            <div className="mt-4 flex items-center gap-2">
              <span className="eyebrow mr-1 text-[0.62rem]">Price</span>
              {[1, 2, 3, 4].map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setPriceTier(priceTier === tier ? null : tier)}
                  className={cn(
                    "border px-2.5 py-1 text-xs transition-colors",
                    priceTier === tier
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-rule bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {PRICE_LABEL[tier]}
                </button>
              ))}
            </div>
          )}

          {/* Optional 1-line note */}
          <input
            value={body}
            onChange={(ev) => setBody(ev.target.value)}
            placeholder="Optional quick thought (e.g. best matcha latte)…"
            className="mt-4 w-full border-b border-rule bg-transparent pb-2 text-sm outline-none transition-colors focus:border-accent placeholder:text-muted-foreground/45"
          />

          {/* Rapid-Fire Action Bar */}
          <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-6">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDiscard()}
              className="inline-flex h-11 items-center justify-center gap-1.5 border border-rule px-3.5 text-xs uppercase tracking-[0.13em] text-muted-foreground transition-colors hover:border-destructive hover:text-destructive disabled:opacity-40"
            >
              <Trash2 className="size-3.5" />
              <span>Discard</span>
            </button>
            {entries.length > 1 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setCursor((c) => c + 1)}
                className="inline-flex h-11 items-center justify-center gap-1.5 border border-rule px-3.5 text-xs uppercase tracking-[0.13em] text-foreground transition-colors hover:border-accent disabled:opacity-40"
              >
                <SkipForward className="size-3.5" />
                <span>Skip</span>
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleConfirmAndNext()}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 bg-primary px-5 text-xs font-medium uppercase tracking-[0.15em] text-primary-foreground disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              <span>
                {entries.length > 1 ? "Confirm & Next" : "Confirm Memory"}
              </span>
              {entries.length > 1 && !busy && <ArrowRight className="size-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
