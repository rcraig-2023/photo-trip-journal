import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Lock, MapPin, Plus, Share2, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { DeleteTripDialog } from "@/components/DeleteTripDialog";
import { Photo } from "@/components/Photo";
import { SavedIdeas } from "@/components/Planned";
import { Require } from "@/components/Require";
import { ShareCityGuideDialog } from "@/components/ShareCityGuideDialog";
import { TripPhotoStrip } from "@/components/TripPhotoStrip";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { supabase } from "@/integrations/supabase/client";
import { activateGuestTrip, useGuestState } from "@/lib/guestStore";
import { useSession } from "@/lib/session";
import { pickFirstTripPhotoPath } from "@/lib/share";
import { useTierAccess } from "@/lib/tiers";
import {
  fmtRangeWithYear,
  sortTripsNewestFirst,
  useActiveTrip,
  useAllConfirmedMemories,
  usePendingCount,
  useTrips,
  useUnassignedSavedIdeas,
  type City,
  type Entry,
  type Trip,
} from "@/lib/touri";
import { useOpenGraphMeta } from "@/lib/useOpenGraphMeta";

export const Route = createFileRoute("/trip/")({
  validateSearch: (search: Record<string, unknown>): { overview?: "1" | undefined } =>
    search["overview"] === "1" || search["overview"] === 1 || search["overview"] === true
      ? { overview: "1" }
      : {},
  head: () => ({
    meta: [
      { title: "Trips — Touri" },
      {
        name: "description",
        content:
          "Your travel journal timeline on Touri — explore curated city guides, favorite restaurants, landmarks, and photos.",
      },
      { property: "og:title", content: "Trips — Touri" },
      {
        property: "og:description",
        content:
          "Your travel journal timeline on Touri — explore curated city guides, favorite restaurants, landmarks, and photos.",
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
        <TripsTimelinePage />
      </AppShell>
    </Require>
  ),
});

type TripDigest = {
  cities: Pick<City, "id" | "trip_id" | "name" | "country" | "sort_order">[];
  coverPath: string | null;
  memoryCount: number;
  plannedCount: number;
};

function tripTimelineStamp(trip: Trip): string {
  const iso = trip.start_date ?? trip.end_date ?? (trip.created_at ? trip.created_at.slice(0, 10) : null);
  if (!iso) return "Undated";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d.getTime())) return "Undated";
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

function TripsTimelinePage() {
  const { user, loading: sessionLoading } = useSession();
  const guest = useGuestState();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const tripsQuery = useTrips();
  const { trip: activeTrip } = useActiveTrip();
  const access = useTierAccess(activeTrip?.id);
  const pending = usePendingCount();
  const confirmedMemories = useAllConfirmedMemories();
  const unassignedIdeas = useUnassignedSavedIdeas();

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [tripToDelete, setTripToDelete] = useState<Pick<Trip, "id" | "title"> | null>(null);
  const [tripToShare, setTripToShare] = useState<Trip | null>(null);

  const orderedTrips = useMemo(
    () => sortTripsNewestFirst(tripsQuery.data ?? []),
    [tripsQuery.data],
  );
  const tripIds = useMemo(() => orderedTrips.map((t) => t.id), [orderedTrips]);

  const cloudDigests = useQuery({
    queryKey: ["trips-timeline-digests", user?.id ?? null, tripIds],
    enabled: !sessionLoading && !!user && tripIds.length > 0,
    queryFn: async () => {
      const [citiesRes, entriesRes] = await Promise.all([
        supabase
          .from("cities")
          .select("id, trip_id, name, country, sort_order")
          .in("trip_id", tripIds)
          .order("sort_order")
          .order("created_at"),
        supabase
          .from("entries")
          .select("id, trip_id, status, entry_photos(storage_path)")
          .in("trip_id", tripIds)
          .neq("status", "pending")
          .order("occurred_at", { ascending: false })
          .limit(500),
      ]);

      if (citiesRes.error) throw citiesRes.error;
      if (entriesRes.error) throw entriesRes.error;

      const map = new Map<string, TripDigest>();
      for (const id of tripIds) {
        map.set(id, { cities: [], coverPath: null, memoryCount: 0, plannedCount: 0 });
      }
      for (const c of citiesRes.data ?? []) {
        const d = map.get(c.trip_id);
        if (d) d.cities.push(c);
      }
      for (const e of entriesRes.data ?? []) {
        if (!e.trip_id) continue;
        const d = map.get(e.trip_id);
        if (!d) continue;
        if (e.status === "planned") {
          d.plannedCount += 1;
        } else {
          d.memoryCount += 1;
          const photoPath = e.entry_photos?.[0]?.storage_path ?? null;
          if (photoPath && !d.coverPath) d.coverPath = photoPath;
        }
      }
      return map;
    },
  });

  const digestsByTrip = useMemo(() => {
    if (!sessionLoading && !user) {
      const map = new Map<string, TripDigest>();
      for (const t of orderedTrips) {
        const tCities = guest.cities
          .filter((c) => c.trip_id === t.id)
          .slice()
          .sort((a, b) => a.sort_order - b.sort_order);
        const tEntries = guest.entries
          .filter((e) => e.trip_id === t.id && e.status !== "pending")
          .slice()
          .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
        let coverPath: string | null = null;
        let memoryCount = 0;
        let plannedCount = 0;
        for (const e of tEntries) {
          if (e.status === "planned") {
            plannedCount += 1;
          } else {
            memoryCount += 1;
            const path = e.entry_photos?.[0]?.storage_path ?? null;
            if (path && !coverPath) coverPath = path;
          }
        }
        map.set(t.id, { cities: tCities, coverPath, memoryCount, plannedCount });
      }
      return map;
    }
    return cloudDigests.data ?? new Map<string, TripDigest>();
  }, [sessionLoading, user, orderedTrips, guest.cities, guest.entries, cloudDigests.data]);

  const latestCoverPath = useMemo(() => {
    for (const t of orderedTrips) {
      const c = digestsByTrip.get(t.id)?.coverPath;
      if (c) return c;
    }
    return pickFirstTripPhotoPath(confirmedMemories.data ?? []);
  }, [orderedTrips, digestsByTrip, confirmedMemories.data]);

  useOpenGraphMeta({
    title: orderedTrips[0]
      ? `${orderedTrips[0].title} & Travel Journal — Touri`
      : "Trips — Touri",
    description:
      "Explore curated travel itineraries, favorite restaurants, landmarks, and photos on Touri.",
    imageStoragePath: latestCoverPath,
  });

  async function markTripActiveInBackground(targetId: string) {
    if (activeTrip?.id === targetId) return;
    if (!user || targetId.startsWith("guest-")) {
      activateGuestTrip(targetId);
      await qc.invalidateQueries();
      return;
    }
    try {
      await supabase.from("trips").update({ is_active: false }).eq("user_id", user.id);
      await supabase.from("trips").update({ is_active: true }).eq("id", targetId);
      await qc.invalidateQueries();
    } catch {
      // Non-blocking background activation
    }
  }

  function openTrip(t: Trip) {
    void markTripActiveInBackground(t.id);
    const digest = digestsByTrip.get(t.id);
    const cities = digest?.cities ?? [];
    if (cities.length === 1 && cities[0]) {
      navigate({ to: "/city/$cityId", params: { cityId: cities[0].id } });
    } else {
      navigate({ to: "/trip/$tripId", params: { tripId: t.id } });
    }
  }

  function handleJumpToMemory(entry: Entry) {
    if (entry.city_id) {
      navigate({
        to: "/city/$cityId",
        params: { cityId: entry.city_id },
        hash: `entry-${entry.id}`,
      });
    } else if (entry.trip_id) {
      navigate({
        to: "/trip/$tripId",
        params: { tripId: entry.trip_id },
        hash: `entry-${entry.id}`,
      });
    } else {
      navigate({ to: "/entry/$entryId", params: { entryId: entry.id } });
    }
  }

  const shareDialogEntries = useMemo(() => {
    if (!tripToShare) return [];
    return (confirmedMemories.data ?? []).filter((e) => e.trip_id === tripToShare.id);
  }, [tripToShare, confirmedMemories.data]);

  const shareDialogUrl = useMemo(() => {
    if (!tripToShare || typeof window === "undefined") return undefined;
    const cities = digestsByTrip.get(tripToShare.id)?.cities ?? [];
    if (cities.length === 1 && cities[0]) {
      return `${window.location.origin}/city/${cities[0].id}`;
    }
    return `${window.location.origin}/trip/${tripToShare.id}`;
  }, [tripToShare, digestsByTrip]);

  if (tripsQuery.isLoading) {
    return <div className="px-6 py-12 eyebrow">Loading your trips…</div>;
  }

  if (orderedTrips.length === 0) {
    return (
      <div className="px-6 pt-12 pb-16">
        <span className="eyebrow">Travel journal</span>
        <h1 className="display mt-5 text-4xl">No trips yet</h1>
        <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Start your first trip to log destinations, paste an itinerary, and build your travel timeline.
        </p>
        <Link
          to="/trips/new"
          className="mt-7 inline-flex items-center gap-1.5 bg-primary px-6 py-3.5 text-xs uppercase tracking-[0.18em] text-primary-foreground"
        >
          <Plus className="size-3.5" />
          <span>New Trip</span>
        </Link>
        {(unassignedIdeas.data?.length ?? 0) > 0 && (
          <div className="-mx-6 mt-8">
            <SavedIdeas
              entries={unassignedIdeas.data ?? []}
              title="Saved Ideas from Shared Trips"
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="pb-12">
      <header className="px-6 pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="eyebrow">Travel journal</span>
            <h1 className="display mt-4 text-[3rem] leading-[0.95]">Trips</h1>
            <p className="mt-2.5 text-sm text-muted-foreground">
              {orderedTrips.length} {orderedTrips.length === 1 ? "journey" : "journeys"} · Most recent first
            </p>
          </div>
          {access.canCreateTrip ? (
            <Link
              to="/trips/new"
              className="inline-flex h-9 items-center justify-center gap-1.5 border border-accent bg-accent/10 px-3.5 text-xs font-medium uppercase tracking-[0.14em] text-accent transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <Plus className="size-3.5" />
              <span>New Trip</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="inline-flex h-9 items-center justify-center gap-1.5 border border-rule bg-paper px-3.5 text-xs font-medium uppercase tracking-[0.14em] text-accent transition-colors hover:border-accent"
            >
              <Plus className="size-3.5" />
              <span>New Trip</span>
              <Lock className="size-3 text-muted-foreground" />
            </button>
          )}
        </div>
      </header>

      {/* Interactive Picture-First Thumbnail Strip directly beneath header */}
      <TripPhotoStrip
        entries={confirmedMemories.data ?? []}
        onJumpToEntry={handleJumpToMemory}
      />

      {/* Unassigned Saved Ideas saved from friends' shared guides */}
      {(unassignedIdeas.data?.length ?? 0) > 0 && (
        <SavedIdeas
          entries={unassignedIdeas.data ?? []}
          title="Saved Ideas from Shared Trips"
          availableTrips={orderedTrips}
        />
      )}

      {!!pending.data && (
        <Link
          to="/memories"
          search={{ tab: "inbox" }}
          className="mx-6 mt-7 flex items-baseline justify-between border-y border-rule py-4 transition-colors hover:border-accent"
        >
          <span className="display text-xl">
            {pending.data} new {pending.data === 1 ? "memory" : "memories"} waiting
          </span>
          <span className="eyebrow text-accent">Sort →</span>
        </Link>
      )}

      {/* Chronological Timeline of Trip Cards (Newest -> Oldest): vertical rail on mobile, 2-col editorial grid on desktop */}
      <ol className="relative mx-6 mt-9 space-y-9 border-l border-rule pl-6 md:grid md:grid-cols-2 md:gap-8 md:space-y-0 md:border-l-0 md:pl-0">
        {orderedTrips.map((t) => {
          const digest = digestsByTrip.get(t.id);
          const cities = digest?.cities ?? [];
          const cover = digest?.coverPath ?? null;
          const memoryCount = digest?.memoryCount ?? 0;
          const plannedCount = digest?.plannedCount ?? 0;
          const dateLabel = fmtRangeWithYear(t.start_date, t.end_date) || "Dates not set";
          const citySummary =
            cities.length === 1 && cities[0]
              ? [cities[0].name, cities[0].country].filter(Boolean).join(", ")
              : cities.length > 1
                ? cities.map((c) => c.name).join(" → ")
                : null;

          return (
            <li key={t.id} className="relative flex flex-col">
              {/* Timeline node dot (mobile vertical rail) */}
              <span
                aria-hidden="true"
                className="absolute -left-[1.82rem] top-1.5 size-2.5 rounded-full border-2 border-accent bg-background md:hidden"
              />

              <div className="mb-2.5 flex items-center justify-between gap-3">
                <span className="timecode uppercase tracking-[0.14em]">
                  {tripTimelineStamp(t)}
                </span>
                <div className="flex items-center gap-3.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setTripToShare(t);
                    }}
                    aria-label={`Share ${t.title}`}
                    className="inline-flex items-center gap-1 text-[0.62rem] uppercase tracking-[0.14em] text-accent transition-colors hover:underline"
                  >
                    <Share2 className="size-3" />
                    <span>Share</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setTripToDelete({ id: t.id, title: t.title });
                    }}
                    aria-label={`Delete ${t.title}`}
                    className="inline-flex items-center gap-1 text-[0.62rem] uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-destructive"
                  >
                    <Trash2 className="size-3" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openTrip(t)}
                className="group flex flex-1 flex-col overflow-hidden border border-rule bg-paper text-left transition duration-300 hover:-translate-y-0.5 hover:border-accent hover:shadow-md"
              >
                {cover ? (
                  <Photo
                    path={cover}
                    alt={t.title}
                    className="aspect-[16/9] w-full"
                  />
                ) : (
                  <div className="flex aspect-[16/7] w-full items-center justify-center border-b border-rule bg-muted/45">
                    <span className="display text-5xl text-muted-foreground/35">
                      {t.title.slice(0, 1)}
                    </span>
                  </div>
                )}

                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <h2 className="display text-[1.95rem] leading-tight text-foreground">
                        {t.title}
                      </h2>
                      {citySummary && (
                        <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.12em] text-accent">
                          <MapPin className="size-3.5 shrink-0" strokeWidth={1.6} />
                          <span className="truncate">{citySummary}</span>
                        </p>
                      )}
                    </div>
                    <ArrowRight
                      className="mt-1.5 size-5 shrink-0 text-accent transition-transform duration-300 group-hover:translate-x-1"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </div>

                  <div className="mt-auto flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-rule pt-3 text-xs text-muted-foreground">
                    <span>{dateLabel}</span>
                    <span>·</span>
                    <span>
                      {memoryCount} {memoryCount === 1 ? "memory" : "memories"}
                    </span>
                    {plannedCount > 0 && (
                      <>
                        <span>·</span>
                        <span>{plannedCount} planned</span>
                      </>
                    )}
                    {cities.length > 1 && (
                      <>
                        <span>·</span>
                        <span>{cities.length} cities</span>
                      </>
                    )}
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ol>

      <ShareCityGuideDialog
        open={tripToShare !== null}
        onOpenChange={(open) => {
          if (!open) setTripToShare(null);
        }}
        entries={shareDialogEntries}
        tripTitle={tripToShare?.title}
        shareUrl={shareDialogUrl}
        coverPhotoPath={tripToShare ? digestsByTrip.get(tripToShare.id)?.coverPath : null}
        scope="trip"
        trip={tripToShare}
      />

      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        tripId={activeTrip?.id}
        tripTitle={activeTrip?.title}
        reason="Free Explorer includes 1 active trip. Unlock Touri Pro ($29/yr) to keep an unlimited travel timeline across every journey."
      />

      <DeleteTripDialog
        open={tripToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setTripToDelete(null);
        }}
        trip={tripToDelete}
      />
    </div>
  );
}
