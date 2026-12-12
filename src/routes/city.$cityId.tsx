import { createFileRoute, Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Lock, Share2, Trash2 } from "lucide-react";
import { AddCityDialog } from "@/components/AddCityDialog";
import { AppShell } from "@/components/AppShell";
import { DeleteTripDialog } from "@/components/DeleteTripDialog";
import { Require } from "@/components/Require";
import { PhotoGrid } from "@/components/PhotoGrid";
import { RankedPlaceCard } from "@/components/RankedPlaceCard";
import { GhostEntry, ItineraryImporter, SavedIdeas } from "@/components/Planned";
import { ShareCityGuideDialog } from "@/components/ShareCityGuideDialog";
import { TripPhotoStrip } from "@/components/TripPhotoStrip";
import { TripSwitcherDropdown } from "@/components/TripSwitcherDropdown";
import {
  TripTimelineFilterBar,
  type TimelineCategoryFilter,
} from "@/components/TripTimelineFilterBar";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { supabase } from "@/integrations/supabase/client";
import { activateGuestTrip } from "@/lib/guestStore";
import { useSession } from "@/lib/session";
import {
  buildPromotionalShareSnippet,
  formatDayChipLabel,
  formatTimelineDayHeading,
  pickFirstTripPhotoPath,
} from "@/lib/share";
import { TIER_LIMITS, useTierAccess } from "@/lib/tiers";
import {
  fmtRange,
  fmtTime,
  useActiveTrip,
  useCities,
  useCity,
  useEntries,
  usePendingCount,
  useTrips,
  type Entry,
  type Trip,
} from "@/lib/touri";
import { useOpenGraphMeta } from "@/lib/useOpenGraphMeta";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/city/$cityId")({
  head: () => ({
    meta: [
      { title: "City chapter — Touri" },
      {
        name: "description",
        content:
          "Explore my curated travel itinerary, favorite restaurants, landmarks, and photos on Touri.",
      },
      { property: "og:title", content: "City chapter — Touri" },
      {
        property: "og:description",
        content:
          "Explore my curated travel itinerary, favorite restaurants, landmarks, and photos on Touri.",
      },
      { property: "og:image", content: "/icon-512.png" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "/icon-512.png" },
    ],
  }),
  component: () => (
    <Require>
      <AppShell>
        <CityPage />
      </AppShell>
    </Require>
  ),
});

function CityPage() {
  const { cityId } = Route.useParams();
  const { user } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const city = useCity(cityId);
  const { trip: activeTrip } = useActiveTrip();
  const allTrips = useTrips();
  const tripId = city.data?.trip_id ?? activeTrip?.id;
  const tripForCity =
    (allTrips.data ?? []).find((t) => t.id === tripId) ?? activeTrip ?? null;
  const tripCities = useCities(tripId);
  const access = useTierAccess(tripId);
  const entries = useEntries({ cityId });
  const pending = usePendingCount();

  const [categoryFilter, setCategoryFilter] = useState<TimelineCategoryFilter>("all");
  const [dayFilter, setDayFilter] = useState<string | "all">("all");
  const [shareOpen, setShareOpen] = useState(false);
  const [addCityOpen, setAddCityOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  const [tripToDelete, setTripToDelete] = useState<Pick<Trip, "id" | "title"> | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const scrolledKeyRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const hash = useLocation({ select: (l) => l.hash });

  const isSingleCityTrip = (tripCities.data?.length ?? 0) === 1;

  // Reset filters when navigating to a different city chapter
  useEffect(() => {
    setCategoryFilter("all");
    setDayFilter("all");
  }, [cityId]);

  // Keep global '+' quick-add context aligned with the trip currently being viewed
  useEffect(() => {
    if (!tripForCity || tripForCity.is_active) return;
    const targetTripId = tripForCity.id;
    let cancelled = false;
    async function syncActive() {
      if (!user || targetTripId.startsWith("guest-")) {
        activateGuestTrip(targetTripId);
        if (!cancelled) await qc.invalidateQueries();
        return;
      }
      try {
        await supabase.from("trips").update({ is_active: false }).eq("user_id", user.id);
        await supabase.from("trips").update({ is_active: true }).eq("id", targetTripId);
        if (!cancelled) await qc.invalidateQueries();
      } catch {
        // Ignore background sync errors
      }
    }
    void syncActive();
    return () => {
      cancelled = true;
    };
  }, [tripForCity, user, qc]);

  const confirmedEntriesWithCity = useMemo(
    () =>
      (entries.data ?? [])
        .filter((e) => e.status === "confirmed")
        .map((e) => ({
          ...e,
          cities: city.data
            ? { id: city.data.id, name: city.data.name, country: city.data.country }
            : (e.cities ?? null),
        })),
    [entries.data, city.data],
  );

  const baseTimelineEntries = useMemo(
    () =>
      (entries.data ?? [])
        .filter((e) => e.status !== "pending" && !(e.status === "planned" && e.date_unknown))
        .slice()
        .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)),
    [entries.data],
  );

  const earliestStopStart =
    (tripCities.data ?? [])
      .map((c) => c.start_date)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? null;
  const firstTimelineDay = baseTimelineEntries[0]?.occurred_at.slice(0, 10) ?? null;
  const tripAnchorStart =
    tripForCity?.start_date ??
    earliestStopStart ??
    city.data?.start_date ??
    firstTimelineDay ??
    null;
  const tripTitle = tripForCity?.title ?? city.data?.trips?.title ?? "Trip";
  const shareGuideName = isSingleCityTrip
    ? tripTitle
    : (city.data?.name ?? tripTitle);

  const coverPhotoPath = useMemo(
    () => pickFirstTripPhotoPath(entries.data ?? []),
    [entries.data],
  );

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/city/${cityId}`
      : undefined;

  const promoMeta = useMemo(
    () =>
      buildPromotionalShareSnippet({
        tripName: shareGuideName,
        shareUrl: shareUrl ?? "",
      }),
    [shareGuideName, shareUrl],
  );

  useOpenGraphMeta({
    title: promoMeta.ogTitle,
    description: promoMeta.ogDescription,
    imageStoragePath: coverPhotoPath,
    url: shareUrl,
  });

  const dayChipOptions = useMemo(() => {
    const uniqueDays = Array.from(
      new Set(baseTimelineEntries.map((e) => e.occurred_at.slice(0, 10))),
    ).sort();
    return uniqueDays.map((ymd) => ({
      ymd,
      label: formatDayChipLabel(ymd, tripAnchorStart),
    }));
  }, [baseTimelineEntries, tripAnchorStart]);

  const items = useMemo(
    () =>
      baseTimelineEntries
        .filter((e) => categoryFilter === "all" || e.kind === categoryFilter)
        .filter((e) => dayFilter === "all" || e.occurred_at.slice(0, 10) === dayFilter),
    [baseTimelineEntries, categoryFilter, dayFilter],
  );

  const triggerHighlightAndScroll = useCallback((entryId: string) => {
    const el = document.getElementById(`entry-${entryId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightedId(entryId);
      if (highlightTimerRef.current != null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedId((curr) => (curr === entryId ? null : curr));
      }, 2600);
    }
  }, []);

  const handleJumpToEntry = useCallback(
    (entry: Entry) => {
      const hiddenByCategory =
        categoryFilter !== "all" && entry.kind !== categoryFilter;
      const hiddenByDay =
        dayFilter !== "all" && entry.occurred_at.slice(0, 10) !== dayFilter;
      if (hiddenByCategory) setCategoryFilter("all");
      if (hiddenByDay) setDayFilter("all");
      window.setTimeout(() => {
        triggerHighlightAndScroll(entry.id);
      }, hiddenByCategory || hiddenByDay ? 80 : 10);
    },
    [categoryFilter, dayFilter, triggerHighlightAndScroll],
  );

  const cleanHash = hash.replace(/^#/, "");
  const targetEntryId = cleanHash.startsWith("entry-") ? cleanHash.slice("entry-".length) : null;
  const targetExistsInCity =
    !!targetEntryId && baseTimelineEntries.some((e) => e.id === targetEntryId);
  const targetVisibleInTimeline =
    !!targetEntryId && items.some((e) => e.id === targetEntryId);

  useEffect(() => {
    if (!targetEntryId) {
      scrolledKeyRef.current = null;
      return;
    }
    if (targetExistsInCity && !targetVisibleInTimeline) {
      if (categoryFilter !== "all") setCategoryFilter("all");
      if (dayFilter !== "all") setDayFilter("all");
    }
  }, [targetEntryId, targetExistsInCity, targetVisibleInTimeline, categoryFilter, dayFilter]);

  useEffect(() => {
    if (!targetEntryId || !targetVisibleInTimeline) return;
    const scrollKey = `${cityId}:${targetEntryId}`;
    if (scrolledKeyRef.current === scrollKey) return;

    const timer = window.setTimeout(() => {
      const el = document.getElementById(`entry-${targetEntryId}`);
      if (el) {
        scrolledKeyRef.current = scrollKey;
        triggerHighlightAndScroll(targetEntryId);
      }
    }, 80);

    return () => {
      window.clearTimeout(timer);
    };
  }, [cityId, targetEntryId, targetVisibleInTimeline, triggerHighlightAndScroll]);

  const ideas = (entries.data ?? []).filter((e) => e.status === "planned" && e.date_unknown);
  const days = new Map<string, Entry[]>();
  for (const e of items) {
    const k = e.occurred_at.slice(0, 10);
    days.set(k, [...(days.get(k) ?? []), e]);
  }

  const cityChipOptions = useMemo(
    () => (tripCities.data ?? []).map((c) => ({ id: c.id, name: c.name })),
    [tripCities.data],
  );

  const hasActiveFilter = categoryFilter !== "all" || dayFilter !== "all";

  return (
    <div>
      <header className="px-6 pt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {isSingleCityTrip ? (
            <Link to="/trip" className="eyebrow inline-flex items-center gap-1.5 hover:text-accent">
              ← All Trips
            </Link>
          ) : tripForCity ? (
            <Link
              to="/trip/$tripId"
              params={{ tripId: tripForCity.id }}
              className="eyebrow inline-flex items-center gap-1.5 hover:text-accent"
            >
              ← Back to {tripTitle}
            </Link>
          ) : (
            <Link to="/trip" className="eyebrow inline-flex items-center gap-1.5 hover:text-accent">
              ← All Trips
            </Link>
          )}
          <TripSwitcherDropdown currentTrip={tripForCity} />
        </div>
        <h1 className="display mt-6 text-[3.4rem]">{city.data?.name ?? ""}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {city.data?.country ? `${city.data.country} · ` : ""}
          {fmtRange(city.data?.start_date, city.data?.end_date)}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2.5">
          <Link
            to="/add/photos"
            search={{
              cityId,
              returnTo: `/city/${cityId}`,
            }}
            className="inline-block text-xs uppercase tracking-[0.14em] text-accent"
          >
            + Add photos here
          </Link>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-accent"
          >
            <Share2 className="size-3.5" /> Share {city.data?.name ?? "Guide"}
          </button>
          {isSingleCityTrip && tripForCity && (
            <>
              <ItineraryImporter
                trip={tripForCity}
                cities={tripCities.data ?? (city.data ? [city.data] : [])}
                label="Paste Itinerary"
                className="mt-0 tracking-[0.14em]"
              />
              <Link
                to="/trip/$tripId/export"
                params={{ tripId: tripForCity.id }}
                className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-accent"
              >
                Export Album
              </Link>
              <button
                type="button"
                onClick={() => {
                  if (access.canAddCity) {
                    setAddCityOpen(true);
                  } else {
                    setUpgradeReason(
                      !access.isAuthenticated
                        ? "Guest preview includes 1 city chapter. Create a free account or unlock a Trip Pass to plan multi-city journeys."
                        : `Free Explorer includes ${TIER_LIMITS.free.maxCitiesPerTrip} city chapter per trip. Unlock a Single Trip Pass ($9) or Touri Pro ($29/yr) to add unlimited cities.`,
                    );
                    setUpgradeOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-accent"
              >
                + Add City
                {!access.canAddCity && <Lock className="size-3" />}
              </button>
              <button
                type="button"
                onClick={() => setTripToDelete({ id: tripForCity.id, title: tripForCity.title })}
                className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-destructive sm:ml-auto"
              >
                <Trash2 className="size-3.5" />
                <span>Delete trip</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Interactive Picture-First Thumbnail Strip directly beneath header */}
      <TripPhotoStrip
        entries={confirmedEntriesWithCity}
        anchorStartDate={tripAnchorStart}
        onJumpToEntry={handleJumpToEntry}
      />

      {/* Sticky Top Filter Bar directly below thumbnail strip */}
      <TripTimelineFilterBar
        category={categoryFilter}
        onCategoryChange={setCategoryFilter}
        day={dayFilter}
        onDayChange={setDayFilter}
        days={dayChipOptions}
        cities={cityChipOptions}
        selectedCityId={cityChipOptions.length > 1 ? cityId : "all"}
        onCityChange={(nextCityId) => {
          if (nextCityId === "all") {
            if (tripForCity) {
              navigate({
                to: "/trip/$tripId",
                params: { tripId: tripForCity.id },
                search: { overview: "1" },
              });
            }
          } else if (nextCityId !== cityId) {
            navigate({ to: "/city/$cityId", params: { cityId: nextCityId } });
          }
        }}
        onResetAll={() => {
          setCategoryFilter("all");
          setDayFilter("all");
        }}
      />

      {!hasActiveFilter && !!pending.data && (
        <Link
          to="/memories"
          search={{ tab: "inbox" }}
          className="mx-6 mt-6 flex items-baseline justify-between border-y border-rule py-4 transition-colors hover:border-accent"
        >
          <span className="display text-xl">
            {pending.data} new {pending.data === 1 ? "memory" : "memories"} waiting
          </span>
          <span className="eyebrow text-accent">Sort →</span>
        </Link>
      )}

      {!hasActiveFilter && <SavedIdeas entries={ideas} />}

      <DeleteTripDialog
        open={tripToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setTripToDelete(null);
        }}
        trip={tripToDelete}
        onDeleted={() => {
          navigate({ to: "/trip" });
        }}
      />

      <ShareCityGuideDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        entries={confirmedEntriesWithCity}
        initialCityId={cityId}
        tripTitle={shareGuideName}
        shareUrl={shareUrl}
        coverPhotoPath={coverPhotoPath}
        scope={isSingleCityTrip ? "trip" : "city"}
        trip={tripForCity}
        cities={tripCities.data ?? (city.data ? [city.data] : [])}
      />

      <AddCityDialog
        open={addCityOpen}
        onOpenChange={setAddCityOpen}
        trip={tripForCity}
      />

      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={(next) => {
          setUpgradeOpen(next);
          if (!next) setUpgradeReason(null);
        }}
        tripId={tripForCity?.id}
        tripTitle={tripForCity?.title}
        reason={upgradeReason}
      />

      {[...days.entries()].map(([day, list]) => (
        <section
          key={day}
          className="mt-8 lg:mt-10 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-6"
        >
          <h2 className="eyebrow px-6 lg:sticky lg:top-32 lg:px-0 lg:pt-3.5">
            {formatTimelineDayHeading(day, tripAnchorStart)}
          </h2>
          <ol className="mt-2 lg:mt-0">
            {list.map((e) => (
              <li
                key={e.id}
                id={`entry-${e.id}`}
                className={cn(
                  "scroll-mt-28 px-6 transition-all duration-500 lg:px-0",
                  highlightedId === e.id &&
                    "bg-accent/5 ring-2 ring-inset ring-accent/70",
                )}
              >
                {e.status === "planned" ? (
                  <GhostEntry entry={e} />
                ) : e.kind === "restaurant" || e.kind === "landmark" ? (
                  <div className="py-3">
                    <RankedPlaceCard entry={e} />
                  </div>
                ) : (
                  <Link
                    to="/entry/$entryId"
                    params={{ entryId: e.id }}
                    className="flex gap-4 border-t border-rule py-5"
                  >
                    <span className="timecode w-12 shrink-0 pt-1">{fmtTime(e.occurred_at)}</span>
                    <div className="min-w-0 flex-1">
                      {e.kind === "jot" ? (
                        <span className="eyebrow mb-1 block">Note</span>
                      ) : (
                        <h3 className="display text-[1.75rem] leading-tight">
                          {e.title ?? "Untitled"}
                        </h3>
                      )}
                      {e.place_name && (
                        <p className="mt-0.5 text-xs uppercase tracking-[0.14em] text-muted-foreground">
                          {e.place_name}
                        </p>
                      )}
                      {e.body && (
                        <p
                          className={cn(
                            "text-sm leading-relaxed",
                            e.kind === "jot"
                              ? "font-[var(--font-display)] text-lg italic leading-snug"
                              : "mt-2 text-muted-foreground",
                          )}
                        >
                          {e.kind === "jot" ? `“${e.body}”` : e.body}
                        </p>
                      )}
                      {!!e.entry_photos?.length && (
                        <PhotoGrid
                          photos={e.entry_photos}
                          alt={e.title ?? "Memory"}
                          className="mt-3"
                        />
                      )}
                    </div>
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}

      {!items.length && (
        <div className="px-6 py-16 text-sm text-muted-foreground">
          {hasActiveFilter ? (
            <div>
              <p>No memories match the selected filter.</p>
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter("all");
                  setDayFilter("all");
                }}
                className="mt-3 text-xs uppercase tracking-[0.14em] text-accent"
              >
                Reset filters →
              </button>
            </div>
          ) : (
            <p>
              This chapter is still blank. Tap + to add photos, a note, a landmark or a meal.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
