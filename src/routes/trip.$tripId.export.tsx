import { useCallback, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Lock, Printer, Share2 } from "lucide-react";
import { Require } from "@/components/Require";
import { Photo } from "@/components/Photo";
import { ShareCityGuideDialog } from "@/components/ShareCityGuideDialog";
import { TripPhotoStrip } from "@/components/TripPhotoStrip";
import {
  TripTimelineFilterBar,
  type TimelineCategoryFilter,
} from "@/components/TripTimelineFilterBar";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useGuestState } from "@/lib/guestStore";
import { useSession } from "@/lib/session";
import {
  buildPromotionalShareSnippet,
  formatDayChipLabel,
  formatTimelineDayHeading,
  pickFirstTripPhotoPath,
} from "@/lib/share";
import { useTierAccess } from "@/lib/tiers";
import { useOpenGraphMeta } from "@/lib/useOpenGraphMeta";
import { cn } from "@/lib/utils";
import {
  LONG_STORY_CHAR_THRESHOLD,
  autoAlbumDensity,
  autoDayDensity,
  shouldFeatureHeroPlate,
  type AlbumDensity,
} from "@/lib/album";
import {
  KIND_LABEL,
  PRICE_LABEL,
  fmtRange,
  fmtTime,
  type City,
  type Entry,
  type Trip,
} from "@/lib/touri";

export const Route = createFileRoute("/trip/$tripId/export")({
  head: () => ({
    meta: [
      { title: "Editorial trip album — Touri" },
      {
        name: "description",
        content:
          "Explore my curated travel itinerary, favorite restaurants, landmarks, and photos on Touri.",
      },
      { property: "og:title", content: "Editorial trip album — Touri" },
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
      <ExportPage />
    </Require>
  ),
});

function ExportPage() {
  const { tripId } = Route.useParams();
  const { user, loading: authLoading } = useSession();
  const guest = useGuestState();
  const isGuestTrip = !user || tripId.startsWith("guest-");

  const tripQ = useQuery({
    queryKey: ["export-trip", tripId],
    enabled: !authLoading && !isGuestTrip,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("trips")
        .select("*")
        .eq("id", tripId)
        .maybeSingle();
      if (error) throw error;
      return data as Trip | null;
    },
  });

  const citiesQ = useQuery({
    queryKey: ["export-cities", tripId],
    enabled: !authLoading && !isGuestTrip,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cities")
        .select("*")
        .eq("trip_id", tripId)
        .order("sort_order")
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as City[];
    },
  });

  const entriesQ = useQuery({
    queryKey: ["export-entries", tripId],
    enabled: !authLoading && !isGuestTrip,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entries")
        .select("*, entry_photos(*)")
        .eq("trip_id", tripId)
        .eq("status", "confirmed")
        .order("occurred_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as Entry[];
    },
  });

  if (authLoading || (!isGuestTrip && (tripQ.isLoading || citiesQ.isLoading || entriesQ.isLoading))) {
    return (
      <div className="mx-auto min-h-screen max-w-5xl px-6 py-24">
        <p className="eyebrow">Preparing your album…</p>
      </div>
    );
  }
  if (!isGuestTrip && (tripQ.isError || citiesQ.isError || entriesQ.isError)) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-24">
        <h1 className="display text-4xl">Album couldn’t load</h1>
        <Button
          variant="outline"
          className="mt-6"
          onClick={() => {
            void tripQ.refetch();
            void citiesQ.refetch();
            void entriesQ.refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  const resolvedTrip = isGuestTrip
    ? (guest.trips.find((t) => t.id === tripId) ?? guest.trips[0] ?? null)
    : (tripQ.data ?? null);
  const resolvedCities = isGuestTrip
    ? guest.cities.filter((c) => c.trip_id === resolvedTrip?.id)
    : (citiesQ.data ?? []);
  const resolvedEntries = isGuestTrip
    ? guest.entries
        .filter((e) => e.trip_id === resolvedTrip?.id && e.status === "confirmed")
        .slice()
        .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
    : (entriesQ.data ?? []);

  if (!resolvedTrip) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-24">
        <h1 className="display text-4xl">Trip not found</h1>
        <Link to="/trip" className="mt-6 inline-flex items-center gap-2 text-accent">
          <ArrowLeft size={16} /> Back to your trip
        </Link>
      </div>
    );
  }
  return (
    <Album
      key={tripId}
      trip={resolvedTrip}
      cities={resolvedCities}
      entries={resolvedEntries}
    />
  );
}

export function Album({
  trip,
  cities,
  entries,
}: {
  trip: Trip;
  cities: City[];
  entries: Entry[];
}) {
  const [photos, setPhotos] = useState<Record<string, "ready" | "error">>({});
  const [categoryFilter, setCategoryFilter] = useState<TimelineCategoryFilter>("all");
  const [dayFilter, setDayFilter] = useState<string | "all">("all");
  const [cityFilter, setCityFilter] = useState<string | "all">("all");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const access = useTierAccess(trip.id);

  const settle = useCallback((id: string, status: "ready" | "error") => {
    setPhotos((previous) =>
      previous[id] === status ? previous : { ...previous, [id]: status },
    );
  }, []);
  const photoIds = useMemo(
    () => entries.flatMap((e) => (e.entry_photos ?? []).map((p) => p.id)),
    [entries],
  );
  const readyCount = photoIds.filter((id) => photos[id] === "ready").length;
  const errorCount = photoIds.filter((id) => photos[id] === "error").length;
  const printReady = readyCount === photoIds.length;
  const density = useMemo(() => {
    const richStoryCount = entries.filter(
      (e) => (e.body?.trim().length ?? 0) >= LONG_STORY_CHAR_THRESHOLD,
    ).length;
    const dayCount = new Set(entries.map((e) => e.occurred_at.slice(0, 10))).size;
    return autoAlbumDensity({
      entryCount: entries.length,
      photoCount: photoIds.length,
      richStoryCount,
      dayCount,
    });
  }, [entries, photoIds.length]);

  const cityById = useMemo(() => {
    const map = new Map<string, City>();
    for (const c of cities) map.set(c.id, c);
    return map;
  }, [cities]);

  const cityNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of cities) map.set(c.id, c.name);
    return map;
  }, [cities]);

  const entriesWithCity = useMemo(
    () =>
      entries.map((e) => {
        const c = e.city_id ? cityById.get(e.city_id) : undefined;
        return {
          ...e,
          cities: e.cities ?? (c ? { id: c.id, name: c.name, country: c.country } : null),
        };
      }),
    [entries, cityById],
  );

  const earliestStopStart =
    cities
      .map((c) => c.start_date)
      .filter((d): d is string => Boolean(d))
      .sort()[0] ?? null;
  const firstEntryDay = entries[0]?.occurred_at.slice(0, 10) ?? null;
  const tripAnchorStart = trip.start_date ?? earliestStopStart ?? firstEntryDay ?? null;

  const coverPhotoPath = useMemo(() => pickFirstTripPhotoPath(entries), [entries]);
  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/trip/${trip.id}/export`
      : undefined;

  const promoMeta = useMemo(
    () =>
      buildPromotionalShareSnippet({
        tripName: trip.title,
        shareUrl: shareUrl ?? "",
      }),
    [trip.title, shareUrl],
  );

  useOpenGraphMeta({
    title: promoMeta.ogTitle,
    description: promoMeta.ogDescription,
    imageStoragePath: coverPhotoPath,
    url: shareUrl,
  });

  const dayChipOptions = useMemo(() => {
    const uniqueDays = Array.from(
      new Set(entries.map((e) => e.occurred_at.slice(0, 10))),
    ).sort();
    return uniqueDays.map((ymd) => ({
      ymd,
      label: formatDayChipLabel(ymd, tripAnchorStart),
    }));
  }, [entries, tripAnchorStart]);

  const cityChipOptions = useMemo(
    () => cities.map((c) => ({ id: c.id, name: c.name })),
    [cities],
  );

  const matchesScreenFilter = useCallback(
    (entry: Entry) => {
      if (cityFilter !== "all" && entry.city_id !== cityFilter) return false;
      if (categoryFilter !== "all" && entry.kind !== categoryFilter) return false;
      if (dayFilter !== "all" && entry.occurred_at.slice(0, 10) !== dayFilter) return false;
      return true;
    },
    [cityFilter, categoryFilter, dayFilter],
  );

  const handleJumpToEntry = useCallback(
    (entry: Entry) => {
      const hidden = !matchesScreenFilter(entry);
      if (hidden) {
        setCityFilter("all");
        setCategoryFilter("all");
        setDayFilter("all");
      }
      window.setTimeout(
        () => {
          const el = document.getElementById(`entry-${entry.id}`);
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
    [matchesScreenFilter],
  );

  const { byCity, loose } = useMemo(() => {
    const map = new Map<string, Entry[]>();
    const cityIds = new Set(cities.map((c) => c.id));
    const looseItems: Entry[] = [];
    for (const entry of entries) {
      if (entry.city_id && cityIds.has(entry.city_id)) {
        const items = map.get(entry.city_id) ?? [];
        items.push(entry);
        map.set(entry.city_id, items);
      } else looseItems.push(entry);
    }
    return { byCity: map, loose: looseItems };
  }, [cities, entries]);

  const description = [
    fmtRange(trip.start_date, trip.end_date),
    `${entries.length} memories`,
    `${photoIds.length} photographs`,
  ]
    .filter(Boolean)
    .join(" · ");

  function openShareAlbum() {
    if (!access.canExportAlbum) {
      setUpgradeReason(
        "Digital Album Sharing is included with a Single Trip Pass ($9) or Touri Pro ($29/yr). Unlock this trip to share your finished editorial journal with friends and family.",
      );
      setUpgradeOpen(true);
      return;
    }
    setShareOpen(true);
  }

  function printAlbum() {
    if (!access.canExportAlbum) {
      setUpgradeReason(
        "Print-ready Editorial PDF Export is included with a Single Trip Pass ($9) or Touri Pro ($29/yr). Unlock this trip to download or print your high-resolution keepsake.",
      );
      setUpgradeOpen(true);
      return;
    }
    window.print();
  }

  return (
    <div className={cn("album mx-auto min-h-screen max-w-6xl bg-paper", `album-${density}`)}>
      <div className="album-toolbar sticky top-0 z-30 border-b border-rule bg-paper/95 backdrop-blur print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
          <Link
            to="/trip/$tripId"
            params={{ tripId: trip.id }}
            search={{}}
            className="inline-flex items-center gap-2 text-xs uppercase text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={16} /> {trip.title}
          </Link>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={openShareAlbum}
              className="rounded-none shadow-none"
            >
              {access.canExportAlbum ? <Share2 /> : <Lock className="size-3.5" />} Share Digital
              Album
            </Button>
            <Button
              size="sm"
              disabled={!printReady}
              onClick={printAlbum}
              className="h-auto min-h-8 max-w-full whitespace-normal rounded-none shadow-none"
            >
              {!printReady ? (
                <Loader2 className="animate-spin motion-reduce:animate-none" />
              ) : access.canExportAlbum ? (
                <Printer />
              ) : (
                <Lock className="size-3.5" />
              )}
              {printReady
                ? access.canExportAlbum
                  ? "Download / Print PDF"
                  : "Unlock PDF Export ($9)"
                : `Preparing album photos (${readyCount}/${photoIds.length})…`}
            </Button>
          </div>
          {errorCount > 0 && (
            <p role="alert" className="w-full text-xs text-destructive">
              {errorCount} {errorCount === 1 ? "photo couldn’t" : "photos couldn’t"} load. Reload
              the album to retry before printing.
            </p>
          )}
        </div>
      </div>

      {/* Print-media lock banner if a Free user invokes Cmd+P directly from the browser */}
      {!access.canExportAlbum && (
        <div className="hidden border-b border-rule py-12 text-center print:block">
          <p className="eyebrow">Touri · Editorial Trip Album Preview</p>
          <h2 className="display mt-3 text-3xl">
            Unlock a Single Trip Pass ($9) or Touri Pro to print or export this PDF album.
          </h2>
        </div>
      )}

      <main className={cn("album-content px-5 sm:px-8", !access.canExportAlbum && "print:hidden")}>
        <header className="album-masthead break-inside-avoid border-b border-rule pb-7 pt-10">
          <div className="flex items-center justify-between gap-4">
            <span className="eyebrow">Touri · Travel journal</span>
            <span className="timecode">{trip.start_date?.slice(0, 4)}</span>
          </div>
          <h1 className="display mt-5 break-words text-5xl leading-tight sm:text-6xl">
            {trip.title}
          </h1>
          {trip.subtitle && (
            <p className="mt-3 max-w-xl text-sm text-muted-foreground">{trip.subtitle}</p>
          )}
          <p className="timecode mt-4">{description}</p>
        </header>

        {/* Screen-only interactive picture-first thumbnail strip & filter bar (hidden in print) */}
        {entries.length > 0 && (
          <div className="print:hidden">
            <TripPhotoStrip
              entries={entriesWithCity}
              anchorStartDate={tripAnchorStart}
              cityNameById={cityNameById}
              onJumpToEntry={handleJumpToEntry}
              className="px-0"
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
              className="top-[3.25rem] -mx-5 px-5 sm:-mx-8 sm:px-8 md:top-[3.25rem]"
            />
          </div>
        )}

        {entries.length === 0 && (
          <p className="py-12 text-sm text-muted-foreground">
            No confirmed memories in this trip yet.
          </p>
        )}
        {cities.map((city, index) => {
          const items = byCity.get(city.id) ?? [];
          if (!items.length) return null;
          return (
            <Chapter
              key={city.id}
              number={String(index + 1).padStart(2, "0")}
              title={city.name}
              subtitle={[city.country, fmtRange(city.start_date, city.end_date)]
                .filter(Boolean)
                .join(" · ")}
              entries={items}
              density={density}
              settle={settle}
              tripAnchorStart={tripAnchorStart}
              matchesScreenFilter={matchesScreenFilter}
              highlightedId={highlightedId}
            />
          );
        })}
        {loose.length > 0 && (
          <Chapter
            title="Along the way"
            entries={loose}
            density={density}
            settle={settle}
            tripAnchorStart={tripAnchorStart}
            matchesScreenFilter={matchesScreenFilter}
            highlightedId={highlightedId}
          />
        )}
        <footer className="mt-8 flex break-inside-avoid items-center justify-between border-t border-rule py-6">
          <span className="eyebrow">Made with Touri</span>
          <span className="timecode">
            {entries.length} memories · {photoIds.length} photographs
          </span>
        </footer>
      </main>

      <ShareCityGuideDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        entries={entriesWithCity}
        tripTitle={trip.title}
        shareUrl={shareUrl}
        coverPhotoPath={coverPhotoPath}
        scope="album"
        trip={trip}
        cities={cities}
      />

      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        tripId={trip.id}
        tripTitle={trip.title}
        reason={upgradeReason}
      />
    </div>
  );
}

type SettlePhoto = (id: string, status: "ready" | "error") => void;
function Chapter({
  number,
  title,
  subtitle,
  entries,
  density,
  settle,
  tripAnchorStart,
  matchesScreenFilter,
  highlightedId,
}: {
  number?: string | undefined;
  title: string;
  subtitle?: string | undefined;
  entries: Entry[];
  density: AlbumDensity;
  settle: SettlePhoto;
  tripAnchorStart: string | null;
  matchesScreenFilter: (entry: Entry) => boolean;
  highlightedId: string | null;
}) {
  const days = new Map<string, Entry[]>();
  for (const entry of entries) {
    const day = entry.occurred_at.slice(0, 10);
    const items = days.get(day) ?? [];
    items.push(entry);
    days.set(day, items);
  }
  const anyVisibleInChapter = entries.some(matchesScreenFilter);

  return (
    <section
      className={cn(
        "album-chapter mt-6 w-full",
        !anyVisibleInChapter && "hidden print:block",
      )}
    >
      <header className="album-city-header col-span-full w-full break-inside-avoid break-after-avoid border-t border-rule py-3">
        <h2 className="display flex items-baseline gap-3 text-3xl leading-tight">
          {number && <span className="timecode">{number}</span>}
          {title}
        </h2>
        {subtitle && <p className="timecode mt-1">{subtitle}</p>}
      </header>
      {Array.from(days, ([day, items]) => {
        const anyVisibleInDay = items.some(matchesScreenFilter);
        const dayPhotoCount = items.reduce(
          (sum, e) => sum + (e.entry_photos?.length ?? 0),
          0,
        );
        const dayRichStoryCount = items.filter(
          (e) => (e.body?.trim().length ?? 0) >= LONG_STORY_CHAR_THRESHOLD,
        ).length;
        const dayDensity = autoDayDensity({
          tripDensity: density,
          dayPhotoCount,
          dayRichStoryCount,
        });
        return (
          <div
            key={day}
            className={cn(
              "album-day mt-3 w-full",
              `album-day-${dayDensity}`,
              !anyVisibleInDay && "hidden print:block",
            )}
          >
            <h3 className="album-day-header eyebrow col-span-full w-full break-inside-avoid break-after-avoid border-b border-rule pb-2">
              {formatTimelineDayHeading(day, tripAnchorStart)}
            </h3>
            <div
              className={cn(
                "album-grid mt-3 grid w-full gap-4",
                dayDensity === "feature"
                  ? "grid-cols-1"
                  : dayDensity === "magazine"
                    ? "grid-cols-1 sm:grid-cols-2"
                    : "grid-cols-2 sm:grid-cols-3",
              )}
            >
              {items.map((entry) => (
                <AlbumEntry
                  key={entry.id}
                  entry={entry}
                  dayDensity={dayDensity}
                  dayPhotoCount={dayPhotoCount}
                  settle={settle}
                  screenVisible={matchesScreenFilter(entry)}
                  highlighted={highlightedId === entry.id}
                />
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function Metadata({ entry }: { entry: Entry }) {
  const category =
    entry.kind === "restaurant" ? entry.cuisine_type || "Food & Drink" : KIND_LABEL[entry.kind];
  return (
    <div className="album-meta flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.625rem] leading-relaxed text-muted-foreground">
      <time className="shrink-0 tabular-nums" dateTime={entry.occurred_at}>
        {fmtTime(entry.occurred_at)}
      </time>
      <span className="uppercase">{category}</span>
      {entry.price_tier != null && <span>{PRICE_LABEL[entry.price_tier]}</span>}
      {entry.personal_rating != null && (
        <span className="font-semibold tabular-nums text-accent">
          Personal {Number(entry.personal_rating).toFixed(1)}/10
        </span>
      )}
      {entry.google_rating != null && (
        <span className="tabular-nums text-foreground">
          Google ★ {Number(entry.google_rating).toFixed(1)}
        </span>
      )}
    </div>
  );
}

function AlbumPhoto({
  photo,
  title,
  density,
  settle,
}: {
  photo: NonNullable<Entry["entry_photos"]>[number];
  title: string;
  density: AlbumDensity;
  settle: SettlePhoto;
}) {
  const onSettled = useCallback(
    (status: "ready" | "error") => settle(photo.id, status),
    [photo.id, settle],
  );
  return (
    <Photo
      path={photo.storage_path}
      alt={title}
      loading="eager"
      onSettled={onSettled}
      className={cn("album-photo w-full", density === "feature" ? "aspect-[16/10]" : "aspect-[4/3]")}
    />
  );
}

function AlbumEntry({
  entry,
  dayDensity,
  dayPhotoCount,
  settle,
  screenVisible,
  highlighted,
}: {
  entry: Entry;
  dayDensity: AlbumDensity;
  dayPhotoCount: number;
  settle: SettlePhoto;
  screenVisible: boolean;
  highlighted: boolean;
}) {
  const photos = entry.entry_photos ?? [];
  const hasHeading = Boolean(entry.title || entry.place_name);
  const title = entry.title || entry.place_name || entry.body || "Travel memory";
  const bodyLength = entry.body?.trim().length ?? 0;
  if (!photos.length) {
    return (
      <article
        id={`entry-${entry.id}`}
        className={cn(
          "album-strip col-span-full flex w-full scroll-mt-28 break-inside-avoid flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-rule py-2 transition-all duration-500",
          !screenVisible && "hidden print:flex",
          highlighted && "bg-accent/5 ring-2 ring-inset ring-accent/70",
        )}
      >
        <h4 className="display min-w-0 break-words text-base leading-snug">{title}</h4>
        <Metadata entry={entry} />
        {hasHeading && entry.body && (
          <p className="album-strip-body text-xs leading-snug text-muted-foreground">
            {entry.body}
          </p>
        )}
      </article>
    );
  }
  // Additional photographs are never dropped: each gets its own compact, unframed plate.
  return (
    <>
      {photos.map((photo, index) => {
        const isHero = shouldFeatureHeroPlate({
          dayDensity,
          dayPhotoCount,
          isPrimaryPhoto: index === 0,
          personalRating: entry.personal_rating,
          bodyLength,
        });
        const cardDensity: AlbumDensity = isHero ? "magazine" : dayDensity;
        return (
          <article
            key={photo.id}
            id={index === 0 ? `entry-${entry.id}` : undefined}
            className={cn(
              "album-card min-w-0 scroll-mt-28 break-inside-avoid transition-all duration-500",
              isHero && "album-card-hero col-span-2",
              !screenVisible && "hidden print:block",
              highlighted && "bg-accent/5 p-1.5 ring-2 ring-accent/70 print:p-0 print:ring-0",
            )}
          >
            <AlbumPhoto photo={photo} title={title} density={cardDensity} settle={settle} />
            <div className="album-caption pt-2">
              <Metadata entry={entry} />
              <h4
                className={cn(
                  "album-card-title display mt-1 break-words leading-tight",
                  cardDensity === "feature"
                    ? "text-3xl"
                    : cardDensity === "magazine"
                      ? "text-xl"
                      : "text-base",
                )}
              >
                {title}
                {photos.length > 1 && (
                  <span className="ml-2 font-sans text-[0.625rem] text-muted-foreground">
                    {index + 1}/{photos.length}
                  </span>
                )}
              </h4>
              {index === 0 && hasHeading && entry.body && (
                <p
                  className={cn(
                    "album-body mt-2 whitespace-pre-wrap leading-relaxed text-muted-foreground",
                    cardDensity === "feature" ? "text-sm" : "text-xs",
                  )}
                >
                  {entry.body}
                </p>
              )}
            </div>
          </article>
        );
      })}
    </>
  );
}
