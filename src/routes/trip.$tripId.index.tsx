import {
  createFileRoute,
  ClientOnly,
  Link,
  useLocation,
  useNavigate,
} from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Lock, MapPin, Plus, Share2, Trash2 } from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AddCityDialog } from "@/components/AddCityDialog";
import { AppShell } from "@/components/AppShell";
import { DeleteTripDialog } from "@/components/DeleteTripDialog";
import type { MapPoint } from "@/components/JourneyMap";
import { Photo } from "@/components/Photo";
import { PhotoGrid } from "@/components/PhotoGrid";
import { GhostEntry, ItineraryImporter, SavedIdeas } from "@/components/Planned";
import { RankedPlaceCard } from "@/components/RankedPlaceCard";
import { Require } from "@/components/Require";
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
  useCities,
  useEntries,
  usePendingCount,
  useTrip,
  type Entry,
  type Trip,
} from "@/lib/touri";
import { useOpenGraphMeta } from "@/lib/useOpenGraphMeta";
import { cn } from "@/lib/utils";

const JourneyMap = lazy(() => import("@/components/JourneyMap"));

export const Route = createFileRoute("/trip/$tripId/")({
  validateSearch: (search: Record<string, unknown>): { overview?: "1" | undefined } =>
    search["overview"] === "1" || search["overview"] === 1 || search["overview"] === true
      ? { overview: "1" }
      : {},
  head: () => ({
    meta: [
      { title: "Trip — Touri" },
      {
        name: "description",
        content:
          "Explore my curated travel itinerary, favorite restaurants, landmarks, and photos on Touri.",
      },
      { property: "og:title", content: "Trip — Touri" },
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
        <TripDetailPage />
      </AppShell>
    </Require>
  ),
});

function TripDetailPage() {
  const { tripId } = Route.useParams();
  const { overview } = Route.useSearch();
  const { user } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const hash = useLocation({ select: (l) => l.hash });

  const { trip, isLoading } = useTrip(tripId);
  const cities = useCities(tripId);
  const entries = useEntries({ tripId, limit: 300 });
  const pending = usePendingCount();
  const access = useTierAccess(tripId);

  const [categoryFilter, setCategoryFilter] = useState<TimelineCategoryFilter>("all");
  const [dayFilter, setDayFilter] = useState<string | "all">("all");
  const [cityFilter, setCityFilter] = useState<string | "all">("all");
  const [shareOpen, setShareOpen] = useState(false);
  const [addCityOpen, setAddCityOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  const [tripToDelete, setTripToDelete] = useState<Pick<Trip, "id" | "title"> | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const scrolledKeyRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const singleCity = !overview && cities.data?.length === 1 ? cities.data[0] : null;

  useEffect(() => {
    setCategoryFilter("all");
    setDayFilter("all");
    setCityFilter("all");
  }, [tripId]);

  // Keep global '+' quick-add context aligned with whichever trip the user is currently viewing
  useEffect(() => {
    if (!trip || trip.is_active) return;
    let cancelled = false;
    async function syncActive() {
      if (!user || tripId.startsWith("guest-")) {
        activateGuestTrip(tripId);
        if (!cancelled) await qc.invalidateQueries();
        return;
      }
      try {
        await supabase.from("trips").update({ is_active: false }).eq("user_id", user.id);
        await supabase.from("trips").update({ is_active: true }).eq("id", tripId);
        if (!cancelled) await qc.invalidateQueries();
      } catch {
        // Ignore background sync errors
      }
    }
    void syncActive();
    return () => {
      cancelled = true;
    };
  }, [trip, tripId, user, qc]);

  useEffect(() => {
    if (singleCity) {
      navigate({
        to: "/city/$cityId",
        params: { cityId: singleCity.id },
        replace: true,
      });
    }
  }, [singleCity, navigate]);

  const cityById = useMemo(() => {
    const map = new Map<string, { id: string; name: string; country: string | null }>();
    for (const c of cities.data ?? []) {
      map.set(c.id, { id: c.id, name: c.name, country: c.country });
    }
    return map;
  }, [cities.data]);

  const cityNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cities.data ?? []) map.set(c.id, c.name);
    return map;
  }, [cities.data]);

  const allEntriesWithCities = useMemo(
    () =>
      (entries.data ?? []).map((e) => ({
        ...e,
        cities:
          e.cities ??
          (e.city_id && cityById.has(e.city_id) ? cityById.get(e.city_id)! : null),
      })),
    [entries.data, cityById],
  );

  const confirmedEntries = useMemo(
    () => allEntriesWithCities.filter((e) => e.status === "confirmed"),
    [allEntriesWithCities],
  );

  const baseTimelineEntries = useMemo(
    () =>
      allEntriesWithCities
        .filter((e) => e.status !== "pending" && !(e.status === "planned" && e.date_unknown))
        .slice()
        .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at)),
    [allEntriesWithCities],
  );

  const earliestStopStart =
    (cities.data ?? [])
      .map((c) => c.start_date)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? null;
  const firstTimelineDay = baseTimelineEntries[0]?.occurred_at.slice(0, 10) ?? null;
  const tripAnchorStart =
    trip?.start_date ?? earliestStopStart ?? firstTimelineDay ?? null;

  const coverPhotoPath = useMemo(
    () => pickFirstTripPhotoPath(allEntriesWithCities),
    [allEntriesWithCities],
  );

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/trip/${tripId}`
      : undefined;

  const promoMeta = useMemo(
    () =>
      buildPromotionalShareSnippet({
        tripName: trip?.title ?? "Trip",
        shareUrl: shareUrl ?? "",
      }),
    [trip?.title, shareUrl],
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

  const cityChipOptions = useMemo(
    () => (cities.data ?? []).map((c) => ({ id: c.id, name: c.name })),
    [cities.data],
  );

  const filteredItems = useMemo(
    () =>
      baseTimelineEntries
        .filter((e) => cityFilter === "all" || e.city_id === cityFilter)
        .filter((e) => categoryFilter === "all" || e.kind === categoryFilter)
        .filter((e) => dayFilter === "all" || e.occurred_at.slice(0, 10) === dayFilter),
    [baseTimelineEntries, cityFilter, categoryFilter, dayFilter],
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
      const hiddenByCity = cityFilter !== "all" && entry.city_id !== cityFilter;
      const hiddenByCategory =
        categoryFilter !== "all" && entry.kind !== categoryFilter;
      const hiddenByDay =
        dayFilter !== "all" && entry.occurred_at.slice(0, 10) !== dayFilter;
      if (hiddenByCity) setCityFilter("all");
      if (hiddenByCategory) setCategoryFilter("all");
      if (hiddenByDay) setDayFilter("all");
      window.setTimeout(
        () => {
          triggerHighlightAndScroll(entry.id);
        },
        hiddenByCity || hiddenByCategory || hiddenByDay ? 80 : 10,
      );
    },
    [cityFilter, categoryFilter, dayFilter, triggerHighlightAndScroll],
  );

  const cleanHash = hash.replace(/^#/, "");
  const targetEntryId = cleanHash.startsWith("entry-") ? cleanHash.slice("entry-".length) : null;
  const targetExists =
    !!targetEntryId && baseTimelineEntries.some((e) => e.id === targetEntryId);
  const targetVisible =
    !!targetEntryId && filteredItems.some((e) => e.id === targetEntryId);

  useEffect(() => {
    if (!targetEntryId) {
      scrolledKeyRef.current = null;
      return;
    }
    if (targetExists && !targetVisible) {
      if (cityFilter !== "all") setCityFilter("all");
      if (categoryFilter !== "all") setCategoryFilter("all");
      if (dayFilter !== "all") setDayFilter("all");
    }
  }, [targetEntryId, targetExists, targetVisible, cityFilter, categoryFilter, dayFilter]);

  useEffect(() => {
    if (!targetEntryId || !targetVisible) return;
    const scrollKey = `${tripId}:${targetEntryId}`;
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
  }, [tripId, targetEntryId, targetVisible, triggerHighlightAndScroll]);

  if (isLoading) {
    return <div className="px-6 py-12 eyebrow">Opening trip…</div>;
  }

  if (!trip) {
    return (
      <div className="px-6 pt-10 pb-16">
        <Link to="/trip" className="eyebrow inline-flex items-center gap-1.5 hover:text-accent">
          ← All Trips
        </Link>
        <h1 className="display mt-10 text-4xl">Trip not found</h1>
      </div>
    );
  }

  if (singleCity) {
    return <div className="px-6 py-12 eyebrow">Opening {singleCity.name}…</div>;
  }

  const memories = allEntriesWithCities.filter((e) => e.status !== "planned" && e.status !== "pending");
  const ideas = allEntriesWithCities.filter((e) => e.status === "planned" && e.date_unknown);

  const coverFor = (cId: string) =>
    allEntriesWithCities.find((e) => e.city_id === cId && e.entry_photos?.length)?.entry_photos?.[0]
      ?.storage_path;

  const points: MapPoint[] = (cities.data ?? [])
    .filter((c) => c.lat != null && c.lng != null)
    .map((c) => ({ id: c.id, name: c.name, lat: Number(c.lat), lng: Number(c.lng) }));

  function handleAddCityClick() {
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
  }

  const days = new Map<string, Entry[]>();
  for (const e of filteredItems) {
    const k = e.occurred_at.slice(0, 10);
    days.set(k, [...(days.get(k) ?? []), e]);
  }

  const hasActiveFilter =
    categoryFilter !== "all" || dayFilter !== "all" || cityFilter !== "all";

  return (
    <div className="pb-12">
      {points.length > 0 && (
        <div className="h-64 w-full overflow-hidden border-b border-rule md:mx-6 md:mt-6 md:h-80 md:w-auto md:border">
          <ClientOnly fallback={<div className="h-full w-full bg-muted/30" />}>
            <Suspense fallback={<div className="h-full w-full bg-muted/30" />}>
              <JourneyMap points={points} />
            </Suspense>
          </ClientOnly>
        </div>
      )}

      <header className="px-6 pt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/trip" className="eyebrow inline-flex items-center gap-1.5 hover:text-accent">
            ← All Trips
          </Link>
          <TripSwitcherDropdown currentTrip={trip} />
        </div>

        <h1 className="display mt-6 text-[3rem]">{trip.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {fmtRange(trip.start_date, trip.end_date) ? `${fmtRange(trip.start_date, trip.end_date)} · ` : ""}
          {cities.data?.length ?? 0} {(cities.data?.length ?? 0) === 1 ? "city" : "cities"} ·{" "}
          {memories.length} {memories.length === 1 ? "memory" : "memories"}
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2.5">
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-accent"
          >
            <Share2 className="size-3.5" /> Share Trip
          </button>
          <ItineraryImporter
            trip={trip}
            cities={cities.data ?? []}
            label="Paste Itinerary"
            className="mt-0 tracking-[0.14em]"
          />
          <Link
            to="/trip/$tripId/export"
            params={{ tripId: trip.id }}
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-accent"
          >
            Export Album
          </Link>
          <button
            type="button"
            onClick={handleAddCityClick}
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-accent"
          >
            + Add City
            {!access.canAddCity && <Lock className="size-3" />}
          </button>
          <button
            type="button"
            onClick={() => setTripToDelete({ id: trip.id, title: trip.title })}
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-destructive sm:ml-auto"
          >
            <Trash2 className="size-3.5" />
            <span>Delete trip</span>
          </button>
        </div>
      </header>

      {/* Interactive Picture-First Thumbnail Strip directly beneath header */}
      <TripPhotoStrip
        entries={confirmedEntries}
        anchorStartDate={tripAnchorStart}
        cityNameById={cityNameById}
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
        selectedCityId={cityFilter}
        onCityChange={setCityFilter}
        onResetAll={() => {
          setCategoryFilter("all");
          setDayFilter("all");
          setCityFilter("all");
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

      {/* Compact Destination Chapters Strip when viewing unfiltered multi-city overview */}
      {!hasActiveFilter && (cities.data?.length ?? 0) > 0 && (
        <section className="mt-8 px-6">
          <h2 className="eyebrow">Destination Chapters</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cities.data?.map((c, i) => {
              const cover = coverFor(c.id);
              return (
                <Link
                  key={c.id}
                  to="/city/$cityId"
                  params={{ cityId: c.id }}
                  className="group flex items-center gap-3.5 border border-rule bg-paper p-3.5 transition-colors hover:border-accent"
                >
                  {cover ? (
                    <Photo
                      path={cover}
                      alt={c.name}
                      className="size-16 shrink-0"
                    />
                  ) : (
                    <div className="flex size-16 shrink-0 items-center justify-center bg-muted/50">
                      <span className="timecode">{String(i + 1).padStart(2, "0")}</span>
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <span className="timecode text-[0.65rem]">
                      Chapter {String(i + 1).padStart(2, "0")}
                    </span>
                    <h3 className="display truncate text-2xl leading-tight group-hover:text-accent">
                      {c.name}
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {[c.country, fmtRange(c.start_date, c.end_date)]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {(cities.data?.length ?? 0) === 0 && (
        <div className="mx-6 mt-10 border border-dashed border-rule bg-paper/60 p-6">
          <p className="text-sm text-muted-foreground">
            No destination chapters added to this trip yet.
          </p>
          <button
            type="button"
            onClick={handleAddCityClick}
            className="mt-4 inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.16em] text-accent"
          >
            <Plus className="size-3.5" />
            <span>Add First City Chapter</span>
          </button>
        </div>
      )}

      {/* Sequential Day-by-Day Timeline across the multi-city trip */}
      {[...days.entries()].map(([day, list]) => (
        <section
          key={day}
          className="mt-9 lg:mt-10 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-6"
        >
          <h2 className="eyebrow px-6 lg:sticky lg:top-32 lg:px-0 lg:pt-3.5">
            {formatTimelineDayHeading(day, tripAnchorStart)}
          </h2>
          <ol className="mt-2 lg:mt-0">
            {list.map((e) => {
              const entryCityName = e.city_id ? cityNameById.get(e.city_id) : null;
              return (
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
                      {entryCityName && (
                        <span className="eyebrow mb-1.5 inline-flex items-center gap-1 text-[0.6rem] text-accent">
                          <MapPin className="size-2.5" />
                          {entryCityName}
                        </span>
                      )}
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
                        {entryCityName && (
                          <span className="eyebrow mb-1 inline-flex items-center gap-1 text-[0.6rem] text-accent">
                            <MapPin className="size-2.5" />
                            {entryCityName}
                          </span>
                        )}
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
              );
            })}
          </ol>
        </section>
      ))}

      {filteredItems.length === 0 && hasActiveFilter && (
        <div className="px-6 py-12 text-sm text-muted-foreground">
          <p>No memories match the selected filter.</p>
          <button
            type="button"
            onClick={() => {
              setCategoryFilter("all");
              setDayFilter("all");
              setCityFilter("all");
            }}
            className="mt-3 text-xs uppercase tracking-[0.14em] text-accent"
          >
            Reset filters →
          </button>
        </div>
      )}

      <ShareCityGuideDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        entries={confirmedEntries}
        initialCityId={cityFilter !== "all" ? cityFilter : undefined}
        tripTitle={trip.title}
        shareUrl={shareUrl}
        coverPhotoPath={coverPhotoPath}
        scope="trip"
        trip={trip}
        cities={cities.data ?? []}
      />

      <AddCityDialog
        open={addCityOpen}
        onOpenChange={setAddCityOpen}
        trip={trip}
      />

      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={(next) => {
          setUpgradeOpen(next);
          if (!next) setUpgradeReason(null);
        }}
        tripId={trip.id}
        tripTitle={trip.title}
        reason={upgradeReason}
      />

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
    </div>
  );
}
