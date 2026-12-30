import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  FolderPlus,
  Link2Off,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Photo } from "@/components/Photo";
import { PhotoGrid } from "@/components/PhotoGrid";
import { Require } from "@/components/Require";
import { TripPhotoStrip } from "@/components/TripPhotoStrip";
import {
  TripTimelineFilterBar,
  type TimelineCategoryFilter,
} from "@/components/TripTimelineFilterBar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { supabase } from "@/integrations/supabase/client";
import {
  LONG_STORY_CHAR_THRESHOLD,
  autoAlbumDensity,
  autoDayDensity,
  shouldFeatureHeroPlate,
  type AlbumDensity,
} from "@/lib/album";
import { useSession } from "@/lib/session";
import { formatDayChipLabel, formatTimelineDayHeading } from "@/lib/share";
import {
  buildSanitizedSavedIdeaInsert,
  parseSavedSourceAttribution,
  type ShareScope,
  type SharedEntry,
  type SharedTripManifest,
} from "@/lib/sharedTrips";
import { loadSharedTrip } from "@/lib/sharedTrips.functions";
import { TIER_LIMITS, useTierAccess } from "@/lib/tiers";
import {
  KIND_LABEL,
  PRICE_LABEL,
  fmtRange,
  fmtReviewCount,
  fmtTime,
  useTrips,
  type City,
  type Entry,
} from "@/lib/touri";
import { useOpenGraphMeta } from "@/lib/useOpenGraphMeta";
import { cn } from "@/lib/utils";

type SharedSearch = {
  k?: string | undefined;
  t?: string | undefined;
  by?: string | undefined;
  s?: ShareScope | undefined;
};

export const Route = createFileRoute("/shared/$shareId")({
  validateSearch: (search: Record<string, unknown>): SharedSearch => ({
    ...(typeof search["k"] === "string" ? { k: search["k"] } : {}),
    ...(typeof search["t"] === "string" ? { t: search["t"] } : {}),
    ...(typeof search["by"] === "string" ? { by: search["by"] } : {}),
    ...(search["s"] === "trip" || search["s"] === "city" || search["s"] === "album"
      ? { s: search["s"] }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "Shared Travel Journal — Touri" },
      {
        name: "description",
        content:
          "Sign in to Touri to explore this shared travel journal and save favorite restaurants & landmarks to your own trip.",
      },
      { property: "og:title", content: "Shared Travel Journal — Touri" },
      {
        property: "og:description",
        content:
          "Sign in to Touri to explore this shared travel journal and save favorite restaurants & landmarks to your own trip.",
      },
      { property: "og:image", content: "/icon-512.png" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "/icon-512.png" },
    ],
  }),
  component: () => (
    <Require>
      <SharedTripGate />
    </Require>
  ),
});

function toDisplayEntry(se: SharedEntry, tripId: string): Entry {
  return {
    id: se.id,
    trip_id: tripId,
    city_id: se.city_id,
    kind: se.kind,
    title: se.title,
    body: se.body,
    place_name: se.place_name,
    occurred_at: se.occurred_at,
    status: "confirmed",
    landmark_id: null,
    ai_status: "done",
    ai_suggestion: null,
    ai_place: null,
    ai_explanation: null,
    ai_confidence: null,
    ai_error: null,
    cuisine_type: se.cuisine_type,
    price_tier: se.price_tier,
    personal_rating: se.personal_rating,
    google_rating: se.google_rating,
    google_review_count: se.google_review_count,
    entry_photos: se.entry_photos,
    cities:
      se.city_id && se.city_name
        ? { id: se.city_id, name: se.city_name, country: se.city_country }
        : null,
  };
}

function SharedTripGate() {
  const { shareId } = Route.useParams();
  const search = Route.useSearch();
  const { user, loading } = useSession();

  const currentHref = useMemo(() => {
    const params = new URLSearchParams();
    if (search.k) params.set("k", search.k);
    if (search.t) params.set("t", search.t);
    if (search.by) params.set("by", search.by);
    if (search.s) params.set("s", search.s);
    const qs = params.toString();
    return `/shared/${shareId}${qs ? `?${qs}` : ""}`;
  }, [shareId, search]);

  const teaserAuthor = search.by?.trim() || "A Touri traveler";
  const teaserTitle = search.t?.trim() || "Travel";

  useOpenGraphMeta({
    title: `${teaserAuthor}’s ${teaserTitle} Guide — Touri`,
    description: `Explore ${teaserAuthor}’s curated ${teaserTitle} journal on Touri and save favorite restaurants & landmarks to your own trip.`,
  });

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <span className="eyebrow">Opening shared journal…</span>
      </div>
    );
  }

  // Branded Invite Cover when recipient is not signed in yet (account required to view & save)
  if (!user) {
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-4xl flex-col justify-between px-6 py-12">
        <div className="flex items-center justify-between border-b border-rule pb-4">
          <Link to="/" className="display text-2xl tracking-tight text-foreground">
            Touri
          </Link>
          <Link
            to="/auth"
            search={{ mode: "in", redirect: currentHref }}
            className="eyebrow text-accent hover:underline"
          >
            Sign in →
          </Link>
        </div>

        <div className="my-auto py-12">
          <div className="border border-rule bg-paper p-7 sm:p-10">
            <span className="eyebrow inline-flex items-center gap-1.5 text-accent">
              <Sparkles className="size-3.5" />
              Shared Travel Journal
            </span>
            <h1 className="display mt-4 text-4xl leading-tight sm:text-5xl">
              {teaserAuthor} invited you to explore their{" "}
              <span className="italic">{teaserTitle}</span> journal.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">
              Create a free Touri account or sign in to read the full day-by-day timeline, view photographs, and save favorite restaurants and landmarks directly into your own Saved Ideas.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/auth"
                search={{ mode: "up", redirect: currentHref }}
                className="inline-flex items-center justify-center bg-primary px-6 py-4 text-xs uppercase tracking-[0.18em] text-primary-foreground"
              >
                Create Free Account to View & Save →
              </Link>
              <Link
                to="/auth"
                search={{ mode: "in", redirect: currentHref }}
                className="inline-flex items-center justify-center border border-rule bg-background px-6 py-4 text-xs uppercase tracking-[0.16em] text-foreground transition-colors hover:border-accent"
              >
                Sign In
              </Link>
            </div>
          </div>
        </div>

        <p className="timecode text-xs text-muted-foreground">
          Touri · Private editorial travel journals & curated destination guides
        </p>
      </div>
    );
  }

  return (
    <AppShell>
      <AuthenticatedSharedTripView
        shareId={shareId}
        accessKey={search.k ?? ""}
        shareHref={currentHref}
      />
    </AppShell>
  );
}

function AuthenticatedSharedTripView({
  shareId,
  accessKey,
  shareHref,
}: {
  shareId: string;
  accessKey: string;
  shareHref: string;
}) {
  const { user } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fetchShared = useServerFn(loadSharedTrip);
  const recipientTrips = useTrips();
  const access = useTierAccess();

  const [categoryFilter, setCategoryFilter] = useState<TimelineCategoryFilter>("all");
  const [dayFilter, setDayFilter] = useState<string | "all">("all");
  const [cityFilter, setCityFilter] = useState<string | "all">("all");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [pendingSaveEntries, setPendingSaveEntries] = useState<SharedEntry[] | null>(null);
  const [savingIds, setSavingIds] = useState<Set<string>>(() => new Set());
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const highlightTimerRef = useRef<number | null>(null);

  const sharedQuery = useQuery({
    queryKey: ["shared-trip-manifest", shareId, accessKey],
    enabled: Boolean(user && accessKey),
    retry: 1,
    queryFn: async () => fetchShared({ data: { shareId, accessKey } }),
  });

  // Load recipient's cities across all their trips so we can auto-match destination names
  const recipientTripIds = useMemo(
    () => (recipientTrips.data ?? []).map((t) => t.id),
    [recipientTrips.data],
  );

  const recipientCitiesQuery = useQuery({
    queryKey: ["recipient-all-cities", user?.id ?? null, recipientTripIds],
    enabled: Boolean(user && recipientTripIds.length > 0),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cities")
        .select("*")
        .in("trip_id", recipientTripIds)
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as City[];
    },
  });

  // Load recipient's existing saved ideas so already-saved places show "Saved"
  const savedSourceQuery = useQuery({
    queryKey: ["recipient-saved-sources", user?.id ?? null],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("id, title, kind, ai_explanation")
        .eq("user_id", user!.id)
        .in("kind", ["restaurant", "landmark"]);
      if (error) throw error;
      return data ?? [];
    },
  });

  const alreadySavedSourceIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of savedSourceQuery.data ?? []) {
      const attr = parseSavedSourceAttribution(row.ai_explanation);
      if (attr?.sourceEntryId) {
        ids.add(attr.sourceEntryId);
      }
    }
    return ids;
  }, [savedSourceQuery.data]);

  const manifest: SharedTripManifest | null =
    sharedQuery.data?.status === "ok" ? sharedQuery.data.manifest : null;

  useOpenGraphMeta({
    title: manifest
      ? `${manifest.ownerDisplayName}’s ${manifest.guideTitle} — Touri`
      : "Shared Journal — Touri",
    description: manifest
      ? `Explore ${manifest.ownerDisplayName}’s curated ${manifest.guideTitle} itinerary and save favorite places on Touri.`
      : "Shared travel journal on Touri.",
    imageStoragePath: manifest?.coverPhotoUrl ?? null,
  });

  const displayEntries = useMemo(
    () =>
      (manifest?.entries ?? []).map((se) =>
        toDisplayEntry(se, manifest?.trip.id ?? shareId),
      ),
    [manifest, shareId],
  );

  const sharedEntryById = useMemo(() => {
    const map = new Map<string, SharedEntry>();
    for (const se of manifest?.entries ?? []) map.set(se.id, se);
    return map;
  }, [manifest]);

  const saveablePlaces = useMemo(
    () =>
      (manifest?.entries ?? []).filter(
        (e) =>
          (e.kind === "restaurant" || e.kind === "landmark") && Boolean(e.title),
      ),
    [manifest],
  );

  const unsavedPlaces = useMemo(
    () => saveablePlaces.filter((p) => !alreadySavedSourceIds.has(p.id)),
    [saveablePlaces, alreadySavedSourceIds],
  );

  const earliestCityStart =
    (manifest?.cities ?? [])
      .map((c) => c.start_date)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? null;
  const firstEntryDay = displayEntries[0]?.occurred_at.slice(0, 10) ?? null;
  const tripAnchorStart =
    manifest?.trip.start_date ?? earliestCityStart ?? firstEntryDay ?? null;

  const dayChipOptions = useMemo(() => {
    const uniqueDays = Array.from(
      new Set(displayEntries.map((e) => e.occurred_at.slice(0, 10))),
    ).sort();
    return uniqueDays.map((ymd) => ({
      ymd,
      label: formatDayChipLabel(ymd, tripAnchorStart),
    }));
  }, [displayEntries, tripAnchorStart]);

  const cityChipOptions = useMemo(
    () => (manifest?.cities ?? []).map((c) => ({ id: c.id, name: c.name })),
    [manifest?.cities],
  );

  const cityNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of manifest?.cities ?? []) map.set(c.id, c.name);
    return map;
  }, [manifest?.cities]);

  const filteredEntries = useMemo(
    () =>
      displayEntries
        .filter((e) => cityFilter === "all" || e.city_id === cityFilter)
        .filter((e) => categoryFilter === "all" || e.kind === categoryFilter)
        .filter((e) => dayFilter === "all" || e.occurred_at.slice(0, 10) === dayFilter),
    [displayEntries, cityFilter, categoryFilter, dayFilter],
  );

  const handleJumpToEntry = useCallback(
    (entry: Entry) => {
      const hidden =
        (cityFilter !== "all" && entry.city_id !== cityFilter) ||
        (categoryFilter !== "all" && entry.kind !== categoryFilter) ||
        (dayFilter !== "all" && entry.occurred_at.slice(0, 10) !== dayFilter);
      if (hidden) {
        setCityFilter("all");
        setCategoryFilter("all");
        setDayFilter("all");
      }
      window.setTimeout(
        () => {
          const el = document.getElementById(`shared-entry-${entry.id}`);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            setHighlightedId(entry.id);
            if (highlightTimerRef.current != null) {
              window.clearTimeout(highlightTimerRef.current);
            }
            highlightTimerRef.current = window.setTimeout(() => {
              setHighlightedId((curr) => (curr === entry.id ? null : curr));
            }, 2600);
          }
        },
        hidden ? 80 : 10,
      );
    },
    [cityFilter, categoryFilter, dayFilter],
  );

  async function executeSaveToTarget(
    entriesToSave: SharedEntry[],
    target:
      | { mode: "unassigned" }
      | { mode: "existing_trip"; tripId: string; cityId: string | null; label: string }
      | { mode: "create_trip"; cityName: string; country: string | null },
  ) {
    if (!user || !manifest || entriesToSave.length === 0) return;
    const fresh = entriesToSave.filter((e) => !alreadySavedSourceIds.has(e.id));
    if (fresh.length === 0) {
      toast.info("Already saved in your Saved Ideas.");
      setPendingSaveEntries(null);
      return;
    }

    setSavingIds((prev) => {
      const next = new Set(prev);
      for (const item of fresh) next.add(item.id);
      return next;
    });

    try {
      let targetTripId: string | null = null;
      let targetCityId: string | null = null;
      let destinationLabel = "Saved Ideas";

      if (target.mode === "existing_trip") {
        targetTripId = target.tripId;
        targetCityId = target.cityId;
        destinationLabel = target.label;
      } else if (target.mode === "create_trip") {
        await supabase.from("trips").update({ is_active: false }).eq("user_id", user.id);
        const { data: newTrip, error: tripErr } = await supabase
          .from("trips")
          .insert({
            user_id: user.id,
            title: `${target.cityName} Ideas`,
            is_active: true,
          })
          .select("id, title")
          .single();
        if (tripErr || !newTrip) throw tripErr ?? new Error("Could not create trip.");

        const { data: newCity, error: cityErr } = await supabase
          .from("cities")
          .insert({
            user_id: user.id,
            trip_id: newTrip.id,
            name: target.cityName,
            country: target.country,
            sort_order: 0,
          })
          .select("id")
          .single();
        if (cityErr) throw cityErr;

        targetTripId = newTrip.id;
        targetCityId = newCity?.id ?? null;
        destinationLabel = newTrip.title;
      }

      const rows = fresh.map((item) =>
        buildSanitizedSavedIdeaInsert({
          recipientUserId: user.id,
          targetTripId,
          targetCityId,
          sharedEntry: item,
          ownerDisplayName: manifest.ownerDisplayName,
          guideTitle: manifest.guideTitle,
          shareHref,
        }),
      );

      const { error: insertErr } = await supabase.from("entries").insert(rows);
      if (insertErr) throw insertErr;

      await qc.invalidateQueries();
      setPendingSaveEntries(null);

      const noun =
        fresh.length === 1
          ? `"${fresh[0]?.title ?? "Place"}"`
          : `${fresh.length} places`;

      toast.success(`Saved ${noun} to ${destinationLabel}.`, {
        action: targetCityId
          ? {
              label: "View →",
              onClick: () =>
                navigate({ to: "/city/$cityId", params: { cityId: targetCityId } }),
            }
          : {
              label: "View Trips →",
              onClick: () => navigate({ to: "/trip" }),
            },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save place.");
    } finally {
      setSavingIds((prev) => {
        const next = new Set(prev);
        for (const item of fresh) next.delete(item.id);
        return next;
      });
    }
  }

  function handleSaveClick(entriesToSave: SharedEntry[]) {
    if (!user || !manifest) return;
    const fresh = entriesToSave.filter((e) => !alreadySavedSourceIds.has(e.id));
    if (fresh.length === 0) return;

    const primaryCityName =
      fresh[0]?.city_name ?? manifest.cities[0]?.name ?? manifest.guideTitle;
    const primaryCountry =
      fresh[0]?.city_country ?? manifest.cities[0]?.country ?? null;

    const userTrips = recipientTrips.data ?? [];
    const userCities = recipientCitiesQuery.data ?? [];

    // 1. If recipient has 0 trips yet, automatically create their 1st free destination trip!
    if (userTrips.length === 0) {
      void executeSaveToTarget(fresh, {
        mode: "create_trip",
        cityName: primaryCityName,
        country: primaryCountry,
      });
      return;
    }

    // 2. If recipient already has a city chapter matching this destination, save directly there!
    const matchingCity = userCities.find(
      (c) => c.name.trim().toLowerCase() === primaryCityName.trim().toLowerCase(),
    );
    if (matchingCity) {
      const parentTrip = userTrips.find((t) => t.id === matchingCity.trip_id);
      void executeSaveToTarget(fresh, {
        mode: "existing_trip",
        tripId: matchingCity.trip_id,
        cityId: matchingCity.id,
        label: parentTrip ? `${parentTrip.title} (${matchingCity.name})` : matchingCity.name,
      });
      return;
    }

    // 3. Otherwise let recipient pick: free unassigned Saved Ideas, an existing trip, or new trip
    setPendingSaveEntries(fresh);
  }

  if (!accessKey) {
    return <DisabledSharedLinkState />;
  }

  if (sharedQuery.isLoading) {
    return <div className="px-6 py-16 eyebrow">Loading shared travel journal…</div>;
  }

  if (sharedQuery.isError || !manifest) {
    return <DisabledSharedLinkState />;
  }

  const photoCount = displayEntries.reduce(
    (sum, e) => sum + (e.entry_photos?.length ?? 0),
    0,
  );

  const pendingPrimaryCity =
    pendingSaveEntries?.[0]?.city_name ??
    manifest.cities[0]?.name ??
    manifest.guideTitle;
  const pendingPrimaryCountry =
    pendingSaveEntries?.[0]?.city_country ??
    manifest.cities[0]?.country ??
    null;

  return (
    <div className="pb-12">
      <header className="px-6 pt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/trip"
            className="eyebrow inline-flex items-center gap-1.5 hover:text-accent"
          >
            <ArrowLeft className="size-3.5" />
            <span>Your Trips</span>
          </Link>
          <span className="eyebrow border border-accent/40 bg-accent/10 px-2.5 py-1 text-[0.62rem] text-accent">
            Shared by {manifest.ownerDisplayName}
            {manifest.scope === "album" ? " · Editorial Album" : ""}
          </span>
        </div>

        <h1 className="display mt-6 text-[3rem] leading-tight sm:text-[3.5rem]">
          {manifest.guideTitle}
        </h1>
        {manifest.trip.subtitle && (
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            {manifest.trip.subtitle}
          </p>
        )}
        <p className="mt-2 text-sm text-muted-foreground">
          {[
            fmtRange(manifest.trip.start_date, manifest.trip.end_date),
            manifest.cities.length > 0
              ? `${manifest.cities.length} ${manifest.cities.length === 1 ? "city" : "cities"}`
              : null,
            `${displayEntries.length} ${displayEntries.length === 1 ? "memory" : "memories"}`,
            `${photoCount} ${photoCount === 1 ? "photograph" : "photographs"}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>

        {saveablePlaces.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {unsavedPlaces.length > 0 ? (
              <button
                type="button"
                onClick={() => handleSaveClick(unsavedPlaces)}
                className="inline-flex items-center gap-2 bg-primary px-4 py-2.5 text-xs uppercase tracking-[0.15em] text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Bookmark className="size-3.5" />
                <span>
                  Save All {unsavedPlaces.length}{" "}
                  {unsavedPlaces.length === 1 ? "Place" : "Places"} to My Trip
                </span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 border border-accent/40 bg-accent/10 px-3.5 py-2 text-xs uppercase tracking-[0.14em] text-accent">
                <BookmarkCheck className="size-3.5" />
                <span>All recommended places saved to your Ideas</span>
              </span>
            )}
          </div>
        )}
      </header>

      <TripPhotoStrip
        entries={displayEntries}
        anchorStartDate={tripAnchorStart}
        cityNameById={cityNameById}
        onJumpToEntry={handleJumpToEntry}
        readOnly
      />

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

      {manifest.scope === "album" ? (
        <SharedEditorialAlbumBody
          entries={filteredEntries}
          sharedEntryById={sharedEntryById}
          tripAnchorStart={tripAnchorStart}
          highlightedId={highlightedId}
          alreadySavedSourceIds={alreadySavedSourceIds}
          savingIds={savingIds}
          onSavePlace={(se) => handleSaveClick([se])}
        />
      ) : (
        <SharedSequentialTimelineBody
          entries={filteredEntries}
          sharedEntryById={sharedEntryById}
          cityNameById={cityNameById}
          showCityBadges={manifest.cities.length > 1}
          tripAnchorStart={tripAnchorStart}
          highlightedId={highlightedId}
          alreadySavedSourceIds={alreadySavedSourceIds}
          savingIds={savingIds}
          onSavePlace={(se) => handleSaveClick([se])}
        />
      )}

      {/* Destination Choice Dialog when recipient already has trips in other cities */}
      <Dialog
        open={pendingSaveEntries !== null}
        onOpenChange={(open) => {
          if (!open) setPendingSaveEntries(null);
        }}
      >
        <DialogContent className="max-w-md rounded-sm border-rule bg-paper p-6">
          <DialogHeader className="text-left">
            <span className="eyebrow text-accent">Save for Your Trip</span>
            <DialogTitle className="display mt-1 text-2xl font-normal">
              Where would you like to save{" "}
              {(pendingSaveEntries?.length ?? 0) === 1
                ? `"${pendingSaveEntries?.[0]?.title ?? "this place"}"`
                : `these ${pendingSaveEntries?.length ?? 0} places`}
              ?
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Only the place details and attribution back to {manifest.ownerDisplayName}’s guide are saved — personal photos and journal notes stay in the original trip.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => {
                if (pendingSaveEntries) {
                  void executeSaveToTarget(pendingSaveEntries, { mode: "unassigned" });
                }
              }}
              className="flex w-full items-start gap-3 border border-accent bg-accent/10 p-3.5 text-left transition-colors hover:bg-accent/15"
            >
              <Bookmark className="mt-0.5 size-4 shrink-0 text-accent" />
              <div>
                <span className="block text-xs font-medium uppercase tracking-[0.13em] text-foreground">
                  Save to Saved Ideas (Free)
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Keep in your Trips Saved Ideas list and move into any trip later.
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!pendingSaveEntries) return;
                if (access.canCreateTrip) {
                  void executeSaveToTarget(pendingSaveEntries, {
                    mode: "create_trip",
                    cityName: pendingPrimaryCity,
                    country: pendingPrimaryCountry,
                  });
                } else {
                  setUpgradeOpen(true);
                }
              }}
              className="flex w-full items-start gap-3 border border-rule bg-background p-3.5 text-left transition-colors hover:border-accent"
            >
              <Plus className="mt-0.5 size-4 shrink-0 text-accent" />
              <div className="flex-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium uppercase tracking-[0.13em] text-foreground">
                  Start a new {pendingPrimaryCity} trip
                  {!access.canCreateTrip && (
                    <Lock className="size-3 text-muted-foreground" />
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {access.canCreateTrip
                    ? `Create "${pendingPrimaryCity} Ideas" and add directly to its Saved Ideas.`
                    : `Free Explorer includes ${TIER_LIMITS.free.maxTrips} active trip. Unlock Pro for unlimited trips, or use free Saved Ideas above.`}
                </span>
              </div>
            </button>

            {(recipientTrips.data ?? []).length > 0 && (
              <div className="pt-2">
                <span className="eyebrow block text-[0.6rem]">
                  Or add to an existing trip
                </span>
                <div className="mt-1.5 max-h-36 divide-y divide-rule overflow-y-auto border border-rule bg-background">
                  {(recipientTrips.data ?? []).map((t) => {
                    const firstCity =
                      (recipientCitiesQuery.data ?? []).find(
                        (c) => c.trip_id === t.id,
                      ) ?? null;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          if (pendingSaveEntries) {
                            void executeSaveToTarget(pendingSaveEntries, {
                              mode: "existing_trip",
                              tripId: t.id,
                              cityId: firstCity?.id ?? null,
                              label: t.title,
                            });
                          }
                        }}
                        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs transition-colors hover:bg-paper"
                      >
                        <span className="font-medium text-foreground">{t.title}</span>
                        <span className="inline-flex items-center gap-1 text-[0.65rem] uppercase tracking-[0.12em] text-accent">
                          <FolderPlus className="size-3" />
                          Save here
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        reason="Free Explorer includes 1 active trip. Unlock Touri Pro ($29/yr) to create unlimited trips, or save places for free into Saved Ideas anytime."
      />
    </div>
  );
}

function DisabledSharedLinkState() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-20">
      <span className="eyebrow inline-flex items-center gap-1.5 text-muted-foreground">
        <Link2Off className="size-3.5" />
        Shared Link Inactive
      </span>
      <h1 className="display mt-4 text-4xl">This shared journal is no longer available.</h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        The owner has disabled this sharing link or returned their journal to private mode.
      </p>
      <Link
        to="/trip"
        className="mt-7 inline-flex items-center gap-2 bg-primary px-5 py-3 text-xs uppercase tracking-[0.16em] text-primary-foreground"
      >
        <ArrowLeft className="size-3.5" />
        <span>Go to Your Trips</span>
      </Link>
    </div>
  );
}

function SavePlaceButton({
  saved,
  saving,
  onClick,
}: {
  saved: boolean;
  saving: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={saved || saving}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 border px-3 py-1.5 text-[0.68rem] font-medium uppercase tracking-[0.13em] transition-colors",
        saved
          ? "border-accent/40 bg-accent/10 text-accent"
          : "border-accent bg-paper text-accent hover:bg-accent hover:text-accent-foreground",
      )}
    >
      {saving ? (
        <Loader2 className="size-3 animate-spin" />
      ) : saved ? (
        <BookmarkCheck className="size-3.5" />
      ) : (
        <Bookmark className="size-3.5" />
      )}
      <span>{saved ? "Saved in Ideas" : "Save to My Trip"}</span>
    </button>
  );
}

function SharedSequentialTimelineBody({
  entries,
  sharedEntryById,
  cityNameById,
  showCityBadges,
  tripAnchorStart,
  highlightedId,
  alreadySavedSourceIds,
  savingIds,
  onSavePlace,
}: {
  entries: Entry[];
  sharedEntryById: Map<string, SharedEntry>;
  cityNameById: Map<string, string>;
  showCityBadges: boolean;
  tripAnchorStart: string | null;
  highlightedId: string | null;
  alreadySavedSourceIds: Set<string>;
  savingIds: Set<string>;
  onSavePlace: (entry: SharedEntry) => void;
}) {
  if (entries.length === 0) {
    return (
      <p className="px-6 py-14 text-sm text-muted-foreground">
        No memories match the selected filter.
      </p>
    );
  }

  const days = new Map<string, Entry[]>();
  for (const e of entries) {
    const k = e.occurred_at.slice(0, 10);
    days.set(k, [...(days.get(k) ?? []), e]);
  }

  return (
    <>
      {[...days.entries()].map(([day, list]) => (
        <section
          key={day}
          className="mt-8 lg:mt-10 lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start lg:gap-8 lg:px-6"
        >
          <h2 className="eyebrow px-6 lg:sticky lg:top-32 lg:px-0 lg:pt-3.5">
            {formatTimelineDayHeading(day, tripAnchorStart)}
          </h2>
          <ol className="mt-2 lg:mt-0">
            {list.map((e) => {
              const rawShared = sharedEntryById.get(e.id);
              const cityName =
                e.cities?.name ?? (e.city_id ? cityNameById.get(e.city_id) : null);
              const isPlace = e.kind === "restaurant" || e.kind === "landmark";

              return (
                <li
                  key={e.id}
                  id={`shared-entry-${e.id}`}
                  className={cn(
                    "scroll-mt-28 px-6 transition-all duration-500 lg:px-0",
                    highlightedId === e.id &&
                      "bg-accent/5 ring-2 ring-inset ring-accent/70",
                  )}
                >
                  {isPlace ? (
                    <div className="py-3">
                      {showCityBadges && cityName && (
                        <span className="eyebrow mb-1.5 inline-flex items-center gap-1 text-[0.6rem] text-accent">
                          <MapPin className="size-2.5" />
                          {cityName}
                        </span>
                      )}
                      <article className="overflow-hidden border border-rule bg-paper md:flex md:items-stretch">
                        {e.entry_photos?.[0] && (
                          <Photo
                            path={e.entry_photos[0].storage_path}
                            alt={e.title ?? "Shared place"}
                            className="aspect-[16/9] w-full md:aspect-auto md:min-h-[13.5rem] md:w-72 md:shrink-0 md:border-r md:border-rule lg:w-80"
                          />
                        )}
                        <div className="flex min-w-0 flex-1 flex-col p-5">
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0 flex-1">
                              <span className="eyebrow inline-flex items-center gap-1.5">
                                {e.kind === "restaurant" ? (
                                  <UtensilsCrossed size={12} />
                                ) : (
                                  <MapPin size={12} />
                                )}
                                {e.kind === "restaurant" ? (e.cuisine_type || "Food & Drink") : "Sight & Culture"}
                              </span>
                              <h3 className="display mt-2 text-[1.9rem] leading-tight">
                                {e.title ?? "Untitled"}
                              </h3>
                            </div>

                            {(e.personal_rating != null || e.google_rating != null) && (
                              <div className="flex shrink-0 flex-col items-end gap-1.5">
                                {e.personal_rating != null && (
                                  <span className="bg-accent px-3 py-1.5 text-sm font-semibold tabular-nums text-accent-foreground">
                                    {Number(e.personal_rating).toFixed(1)}/10
                                  </span>
                                )}
                                {e.google_rating != null && (
                                  <span className="timecode border border-rule px-2 py-0.5 text-xs tabular-nums text-foreground">
                                    ★ {Number(e.google_rating).toFixed(1)}
                                    {e.google_review_count
                                      ? ` (${fmtReviewCount(e.google_review_count)})`
                                      : ""}{" "}
                                    Google
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          <p className="eyebrow mt-2.5 text-foreground">
                            {[
                              e.kind === "restaurant" ? e.cuisine_type : null,
                              e.kind === "restaurant" && e.price_tier
                                ? PRICE_LABEL[e.price_tier]
                                : null,
                              e.place_name && e.place_name !== e.title
                                ? e.place_name
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>

                          {e.body && (
                            <p className="mt-3 border-t border-rule pt-3 text-sm leading-relaxed text-muted-foreground">
                              {e.body}
                            </p>
                          )}

                          <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-4">
                            <span className="timecode">{fmtTime(e.occurred_at)}</span>
                            {rawShared && (
                              <SavePlaceButton
                                saved={alreadySavedSourceIds.has(e.id)}
                                saving={savingIds.has(e.id)}
                                onClick={() => onSavePlace(rawShared)}
                              />
                            )}
                          </div>
                        </div>
                      </article>
                    </div>
                  ) : (
                    <div className="flex gap-4 border-t border-rule py-5">
                      <span className="timecode w-12 shrink-0 pt-1">
                        {fmtTime(e.occurred_at)}
                      </span>
                      <div className="min-w-0 flex-1">
                        {showCityBadges && cityName && (
                          <span className="eyebrow mb-1 inline-flex items-center gap-1 text-[0.6rem] text-accent">
                            <MapPin className="size-2.5" />
                            {cityName}
                          </span>
                        )}
                        {e.kind === "jot" ? (
                          <span className="eyebrow mb-1 block">Note</span>
                        ) : (
                          e.title && (
                            <h3 className="display text-[1.75rem] leading-tight">
                              {e.title}
                            </h3>
                          )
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
                            alt={e.title ?? "Shared memory"}
                            className="mt-3"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </>
  );
}

function SharedEditorialAlbumBody({
  entries,
  sharedEntryById,
  tripAnchorStart,
  highlightedId,
  alreadySavedSourceIds,
  savingIds,
  onSavePlace,
}: {
  entries: Entry[];
  sharedEntryById: Map<string, SharedEntry>;
  tripAnchorStart: string | null;
  highlightedId: string | null;
  alreadySavedSourceIds: Set<string>;
  savingIds: Set<string>;
  onSavePlace: (entry: SharedEntry) => void;
}) {
  const totalPhotos = entries.reduce((s, e) => s + (e.entry_photos?.length ?? 0), 0);
  const richStoryCount = entries.filter(
    (e) => (e.body?.trim().length ?? 0) >= LONG_STORY_CHAR_THRESHOLD,
  ).length;
  const dayCount = new Set(entries.map((e) => e.occurred_at.slice(0, 10))).size;
  const tripDensity = autoAlbumDensity({
    entryCount: entries.length,
    photoCount: totalPhotos,
    richStoryCount,
    dayCount,
  });

  if (entries.length === 0) {
    return (
      <p className="px-6 py-14 text-sm text-muted-foreground">
        No memories match the selected filter.
      </p>
    );
  }

  const days = new Map<string, Entry[]>();
  for (const e of entries) {
    const k = e.occurred_at.slice(0, 10);
    days.set(k, [...(days.get(k) ?? []), e]);
  }

  return (
    <div className="space-y-8 px-6 pt-6">
      {[...days.entries()].map(([day, items]) => {
        const dayPhotoCount = items.reduce(
          (s, e) => s + (e.entry_photos?.length ?? 0),
          0,
        );
        const dayRichStoryCount = items.filter(
          (e) => (e.body?.trim().length ?? 0) >= LONG_STORY_CHAR_THRESHOLD,
        ).length;
        const dayDensity = autoDayDensity({
          tripDensity,
          dayPhotoCount,
          dayRichStoryCount,
        });

        return (
          <section key={day}>
            <h2 className="eyebrow border-b border-rule pb-2">
              {formatTimelineDayHeading(day, tripAnchorStart)}
            </h2>
            <div
              className={cn(
                "mt-4 grid gap-5",
                dayDensity === "feature"
                  ? "grid-cols-1"
                  : dayDensity === "magazine"
                    ? "grid-cols-1 sm:grid-cols-2"
                    : "grid-cols-2 sm:grid-cols-3",
              )}
            >
              {items.map((entry) => {
                const photos = entry.entry_photos ?? [];
                const rawShared = sharedEntryById.get(entry.id);
                const isPlace =
                  entry.kind === "restaurant" || entry.kind === "landmark";
                const title =
                  entry.title || entry.place_name || entry.body || "Travel memory";
                const bodyLen = entry.body?.trim().length ?? 0;

                if (photos.length === 0) {
                  return (
                    <article
                      key={entry.id}
                      id={`shared-entry-${entry.id}`}
                      className={cn(
                        "col-span-full flex flex-wrap items-center justify-between gap-4 border-b border-rule py-3",
                        highlightedId === entry.id &&
                          "bg-accent/5 ring-2 ring-inset ring-accent/70",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <span className="eyebrow">
                          {KIND_LABEL[entry.kind]} · {fmtTime(entry.occurred_at)}
                        </span>
                        <h3 className="display mt-1 text-xl">{title}</h3>
                        {entry.body && entry.title && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {entry.body}
                          </p>
                        )}
                      </div>
                      {isPlace && rawShared && (
                        <SavePlaceButton
                          saved={alreadySavedSourceIds.has(entry.id)}
                          saving={savingIds.has(entry.id)}
                          onClick={() => onSavePlace(rawShared)}
                        />
                      )}
                    </article>
                  );
                }

                return photos.map((photo, idx) => {
                  const isHero = shouldFeatureHeroPlate({
                    dayDensity,
                    dayPhotoCount,
                    isPrimaryPhoto: idx === 0,
                    personalRating: entry.personal_rating,
                    bodyLength: bodyLen,
                  });
                  const cardDensity: AlbumDensity = isHero ? "magazine" : dayDensity;
                  return (
                    <article
                      key={photo.id}
                      id={idx === 0 ? `shared-entry-${entry.id}` : undefined}
                      className={cn(
                        "min-w-0",
                        isHero && "col-span-2",
                        highlightedId === entry.id &&
                          "bg-accent/5 p-1.5 ring-2 ring-accent/70",
                      )}
                    >
                      <Photo
                        path={photo.storage_path}
                        alt={title}
                        className={cn(
                          "w-full",
                          cardDensity === "feature"
                            ? "aspect-[16/10]"
                            : "aspect-[4/3]",
                        )}
                      />
                      <div className="pt-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="timecode text-[0.65rem] uppercase">
                            {fmtTime(entry.occurred_at)} ·{" "}
                            {entry.kind === "restaurant"
                              ? (entry.cuisine_type ?? "Food & Drink")
                              : KIND_LABEL[entry.kind]}
                            {entry.personal_rating != null
                              ? ` · ${Number(entry.personal_rating).toFixed(1)}/10`
                              : ""}
                          </span>
                          {idx === 0 && isPlace && rawShared && (
                            <SavePlaceButton
                              saved={alreadySavedSourceIds.has(entry.id)}
                              saving={savingIds.has(entry.id)}
                              onClick={() => onSavePlace(rawShared)}
                            />
                          )}
                        </div>
                        <h3
                          className={cn(
                            "display mt-1 leading-tight",
                            cardDensity === "feature"
                              ? "text-3xl"
                              : cardDensity === "magazine"
                                ? "text-xl"
                                : "text-base",
                          )}
                        >
                          {title}
                        </h3>
                        {idx === 0 && entry.body && (entry.title || entry.place_name) && (
                          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                            {entry.body}
                          </p>
                        )}
                      </div>
                    </article>
                  );
                });
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
