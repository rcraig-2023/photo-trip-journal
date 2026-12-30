import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Grid2x2, Images, Info, Layers, MapPin, Share2, Sparkles, Trash2, UtensilsCrossed } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { EditorialPhotoMosaic } from "@/components/EditorialPhotoMosaic";
import { Require } from "@/components/Require";
import { Photo } from "@/components/Photo";
import { QuickRateInboxDeck } from "@/components/QuickRateInboxDeck";
import { ShareCityGuideDialog } from "@/components/ShareCityGuideDialog";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ensureEnrichment, findOrCreateLandmark } from "@/lib/landmarks";
import {
  deleteGuestEntries,
  updateGuestEntriesStatus,
  updateGuestEntry,
} from "@/lib/guestStore";
import { retryRecognition } from "@/lib/uploadQueue";
import {
  PRICE_LABEL,
  fmtReviewCount,
  fmtTime,
  useActiveTrip,
  useAllConfirmedMemories,
  useCities,
  useEntries,
  type Entry,
  type Kind,
} from "@/lib/touri";
import { cn } from "@/lib/utils";

type ExploreTab = "places" | "photos" | "notes" | "inbox";
type PlaceCategory = "all" | "restaurant" | "landmark";
type PlaceSort = "rated" | "google" | "recent";

export const Route = createFileRoute("/memories")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: ExploreTab | undefined } => {
    const t = search["tab"];
    if (t === "places" || t === "photos" || t === "notes" || t === "inbox") {
      return { tab: t };
    }
    return {};
  },
  head: () => ({
    meta: [
      { title: "Explore — Places & Memories — Touri" },
      {
        name: "description",
        content:
          "Browse ranked restaurants and landmarks, share city guides, view all travel photos and notes, and confirm new uploads.",
      },
      { property: "og:title", content: "Explore — Places & Memories — Touri" },
      {
        property: "og:description",
        content:
          "Browse ranked restaurants and landmarks, share city guides, view all travel photos and notes, and confirm new uploads.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <Require>
      <AppShell>
        <ExplorePage />
      </AppShell>
    </Require>
  ),
});

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function ExplorePage() {
  const { tab: searchTab } = Route.useSearch();
  const pending = useEntries({ status: "pending" });
  const confirmedQuery = useAllConfirmedMemories();

  const [tab, setTab] = useState<ExploreTab>(searchTab ?? "places");
  const [category, setCategory] = useState<PlaceCategory>("all");
  const [city, setCity] = useState<string | "all">("all");
  const [cuisine, setCuisine] = useState<string | "all">("all");
  const [price, setPrice] = useState<number | "all">("all");
  const [sort, setSort] = useState<PlaceSort>("rated");
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    if (searchTab) setTab(searchTab);
  }, [searchTab]);

  const pendingEntries = pending.data ?? [];
  const allConfirmed = useMemo(
    () => (confirmedQuery.data ?? []) as Entry[],
    [confirmedQuery.data],
  );

  const allPlaces = useMemo(
    () => allConfirmed.filter((e) => e.kind === "restaurant" || e.kind === "landmark"),
    [allConfirmed],
  );

  const cities = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of allConfirmed) if (e.cities) m.set(e.cities.id, e.cities.name);
    return [...m.entries()];
  }, [allConfirmed]);

  const activeCityName = useMemo(
    () => (city === "all" ? null : (cities.find(([id]) => id === city)?.[1] ?? null)),
    [city, cities],
  );

  const cuisines = useMemo(
    () => [...new Set(allPlaces.map((e) => e.cuisine_type).filter(Boolean) as string[])].sort(),
    [allPlaces],
  );

  const filteredPlaces = useMemo(() => {
    const out = allPlaces
      .filter((e) => category === "all" || e.kind === category)
      .filter((e) => city === "all" || e.city_id === city)
      .filter((e) => cuisine === "all" || e.cuisine_type === cuisine)
      .filter((e) => price === "all" || e.price_tier === price);
    return out.sort((a, b) =>
      sort === "rated"
        ? (b.personal_rating ?? -1) - (a.personal_rating ?? -1)
        : sort === "google"
          ? (b.google_rating ?? -1) - (a.google_rating ?? -1) ||
            (b.google_review_count ?? 0) - (a.google_review_count ?? 0)
          : b.occurred_at.localeCompare(a.occurred_at),
    );
  }, [allPlaces, category, city, cuisine, price, sort]);

  const filteredPhotos = useMemo(
    () =>
      allConfirmed
        .filter((e) => !!e.entry_photos?.length)
        .filter((e) => city === "all" || e.city_id === city),
    [allConfirmed, city],
  );

  const filteredNotes = useMemo(
    () =>
      allConfirmed
        .filter((e) => e.kind === "jot")
        .filter((e) => city === "all" || e.city_id === city),
    [allConfirmed, city],
  );

  const subtitle =
    tab === "inbox"
      ? `${pendingEntries.length} uploaded ${pendingEntries.length === 1 ? "photo" : "photos"} waiting to review`
      : tab === "places"
        ? `${filteredPlaces.length} ${filteredPlaces.length === 1 ? "place" : "places"}${activeCityName ? ` in ${activeCityName}` : " across every trip"}`
        : tab === "photos"
          ? `${filteredPhotos.length} ${filteredPhotos.length === 1 ? "memory" : "memories"} with photos${activeCityName ? ` in ${activeCityName}` : " across every trip"}`
          : `${filteredNotes.length} ${filteredNotes.length === 1 ? "note" : "notes"}${activeCityName ? ` in ${activeCityName}` : " across every trip"}`;

  return (
    <div>
      <header className="px-6 pt-10 pb-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="eyebrow">Places & memories</span>
            <h1 className="display mt-4 text-[3rem] leading-[0.95]">Explore</h1>
            <p className="mt-2.5 text-sm text-muted-foreground">{subtitle}</p>
          </div>
          {tab === "places" && allPlaces.length > 0 && (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="inline-flex h-9 items-center justify-center gap-1.5 border border-accent bg-accent/10 px-3.5 text-xs font-medium uppercase tracking-[0.14em] text-accent transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <Share2 className="size-3.5" />
              {activeCityName ? `Share ${activeCityName} List` : "Share City List"}
            </button>
          )}
        </div>
      </header>

      {/* Primary Section Tabs */}
      <div className="flex gap-6 overflow-x-auto border-y border-rule px-6 py-3 text-xs uppercase tracking-[0.14em]">
        <button
          type="button"
          onClick={() => setTab("places")}
          className={cn(
            "whitespace-nowrap transition-colors",
            tab === "places" ? "font-medium text-accent" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Places ({allPlaces.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("photos")}
          className={cn(
            "whitespace-nowrap transition-colors",
            tab === "photos" ? "font-medium text-accent" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Photos
        </button>
        <button
          type="button"
          onClick={() => setTab("notes")}
          className={cn(
            "whitespace-nowrap transition-colors",
            tab === "notes" ? "font-medium text-accent" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Notes
        </button>
        <button
          type="button"
          onClick={() => setTab("inbox")}
          className={cn(
            "inline-flex items-center gap-1.5 whitespace-nowrap transition-colors",
            tab === "inbox" ? "font-medium text-accent" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span>Inbox</span>
          {pendingEntries.length > 0 && (
            <span className="rounded-full bg-accent px-1.5 py-0.5 text-[0.6rem] leading-none text-accent-foreground">
              {pendingEntries.length}
            </span>
          )}
        </button>
      </div>

      {/* Places View (Ranked Dining & Landmarks + Filters + Share List) */}
      {tab === "places" && (
        <>
          <div className="sticky top-0 z-20 border-b border-rule bg-paper/90 backdrop-blur-md md:top-16">
            <div className="flex gap-3 overflow-x-auto px-6 py-3">
              <Chip active={category === "all"} onClick={() => setCategory("all")}>
                All places
              </Chip>
              <Chip active={category === "restaurant"} onClick={() => setCategory("restaurant")}>
                Food &amp; Drink
              </Chip>
              <Chip active={category === "landmark"} onClick={() => setCategory("landmark")}>
                Sight &amp; Culture
              </Chip>
              <span className="my-1 w-px shrink-0 bg-rule" />
              <Chip active={sort === "rated"} onClick={() => setSort("rated")}>
                Highest rated
              </Chip>
              <Chip active={sort === "google"} onClick={() => setSort("google")}>
                Top rated on Google
              </Chip>
              <Chip active={sort === "recent"} onClick={() => setSort("recent")}>
                Most recent
              </Chip>
            </div>
            <div className="flex gap-3 overflow-x-auto px-6 pb-3">
              <Chip active={city === "all"} onClick={() => setCity("all")}>
                All destinations
              </Chip>
              {cities.map(([id, name]) => (
                <Chip key={id} active={city === id} onClick={() => setCity(id)}>
                  {name}
                </Chip>
              ))}
              {category !== "landmark" && (
                <>
                  <span className="my-1 w-px shrink-0 bg-rule" />
                  <Chip active={cuisine === "all"} onClick={() => setCuisine("all")}>
                    Any type
                  </Chip>
                  {cuisines.map((c) => (
                    <Chip key={c} active={cuisine === c} onClick={() => setCuisine(c)}>
                      {c}
                    </Chip>
                  ))}
                  <span className="my-1 w-px shrink-0 bg-rule" />
                  <Chip active={price === "all"} onClick={() => setPrice("all")}>
                    Any price
                  </Chip>
                  {[1, 2, 3, 4].map((t) => (
                    <Chip key={t} active={price === t} onClick={() => setPrice(t)}>
                      {"$".repeat(t)}
                    </Chip>
                  ))}
                </>
              )}
            </div>
          </div>

          {confirmedQuery.isLoading ? (
            <p className="eyebrow px-6 py-12">Loading…</p>
          ) : filteredPlaces.length === 0 ? (
            <p className="px-6 py-12 text-sm text-muted-foreground">
              Nothing here yet. Add food &amp; drink or a sight from the + button.
            </p>
          ) : (
            <ul className="px-6 md:mt-4 md:grid md:grid-cols-2 md:gap-5">
              {filteredPlaces.map((e) => {
                const isRestaurant = e.kind === "restaurant";
                return (
                  <li key={e.id} className="border-b border-rule md:border md:bg-paper md:px-4 md:transition-colors md:hover:border-accent">
                    <Link
                      to="/entry/$entryId"
                      params={{ entryId: e.id }}
                      className="flex items-stretch gap-4 py-5"
                    >
                      {e.entry_photos?.[0] ? (
                        <Photo
                          path={e.entry_photos[0].storage_path}
                          alt={e.title ?? (isRestaurant ? (e.cuisine_type || "Food & Drink") : "Sight & Culture")}
                          className="aspect-[3/4] w-24 shrink-0"
                        />
                      ) : (
                        <div className="flex aspect-[3/4] w-24 shrink-0 items-center justify-center bg-muted">
                          <span className="display text-3xl text-muted-foreground/35">
                            {(e.title ?? "·").charAt(0)}
                          </span>
                        </div>
                      )}
                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span className="eyebrow inline-flex items-center gap-1 text-[0.62rem]">
                              {isRestaurant ? (
                                <UtensilsCrossed className="size-3 text-accent" />
                              ) : (
                                <MapPin className="size-3 text-accent" />
                              )}
                              {isRestaurant ? (e.cuisine_type || "Food & Drink") : "Sight & Culture"}
                            </span>
                            <h2 className="display mt-1 text-2xl leading-tight">
                              {e.title ?? "Untitled"}
                            </h2>
                          </div>
                          {(e.personal_rating != null || e.google_rating != null) && (
                            <div className="flex shrink-0 flex-col items-end gap-1">
                              {e.personal_rating != null && (
                                <span className="bg-accent px-2.5 py-1 text-xs font-semibold tabular-nums text-accent-foreground">
                                  {Number(e.personal_rating).toFixed(1)}/10
                                </span>
                              )}
                              {e.google_rating != null && (
                                <span className="timecode border border-rule px-2 py-0.5 text-[0.68rem] tabular-nums text-foreground">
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
                        <p className="timecode mt-1.5 text-xs text-muted-foreground">
                          {[
                            e.cities?.name,
                            isRestaurant ? e.cuisine_type : e.place_name,
                            isRestaurant && e.price_tier ? PRICE_LABEL[e.price_tier] : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        {e.body && (
                          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                            {e.body}
                          </p>
                        )}
                        <p className="mt-auto pt-2 text-[0.68rem] uppercase tracking-[0.14em] text-muted-foreground">
                          {fmtDate(e.occurred_at)}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          <ShareCityGuideDialog
            open={shareOpen}
            onOpenChange={setShareOpen}
            entries={allPlaces}
            initialCityId={city}
          />
        </>
      )}

      {/* Photos View (Editorial Mosaic Across All Trips) */}
      {tab === "photos" && (
        <>
          {cities.length > 0 && (
            <div className="sticky top-0 z-20 flex gap-3 overflow-x-auto border-b border-rule bg-paper/90 px-6 py-3 backdrop-blur-md md:top-16">
              <Chip active={city === "all"} onClick={() => setCity("all")}>
                All destinations
              </Chip>
              {cities.map(([id, name]) => (
                <Chip key={id} active={city === id} onClick={() => setCity(id)}>
                  {name}
                </Chip>
              ))}
            </div>
          )}
          {confirmedQuery.isLoading ? (
            <p className="eyebrow px-6 py-12">Loading…</p>
          ) : filteredPhotos.length === 0 ? (
            <p className="px-6 py-16 text-sm text-muted-foreground">
              No confirmed photos yet. Tap + → Photos to bring in a batch from your phone.
            </p>
          ) : (
            <EditorialPhotoMosaic entries={filteredPhotos} />
          )}
        </>
      )}

      {/* Notes View (All Travel Notes Across Trips) */}
      {tab === "notes" && (
        <>
          {cities.length > 0 && (
            <div className="sticky top-0 z-20 flex gap-3 overflow-x-auto border-b border-rule bg-paper/90 px-6 py-3 backdrop-blur-md md:top-16">
              <Chip active={city === "all"} onClick={() => setCity("all")}>
                All destinations
              </Chip>
              {cities.map(([id, name]) => (
                <Chip key={id} active={city === id} onClick={() => setCity(id)}>
                  {name}
                </Chip>
              ))}
            </div>
          )}
          {confirmedQuery.isLoading ? (
            <p className="eyebrow px-6 py-12">Loading…</p>
          ) : filteredNotes.length === 0 ? (
            <p className="px-6 py-16 text-sm text-muted-foreground">
              No travel notes yet. Tap + → Note to jot down a few lines.
            </p>
          ) : (
            <ul className="px-6 md:mt-4 md:grid md:grid-cols-2 md:gap-5">
              {filteredNotes.map((e) => (
                <li key={e.id} className="border-b border-rule md:border md:bg-paper md:px-5 md:transition-colors md:hover:border-accent">
                  <Link
                    to="/entry/$entryId"
                    params={{ entryId: e.id }}
                    className="block py-5"
                  >
                    <span className="timecode">
                      {fmtDate(e.occurred_at)} · {fmtTime(e.occurred_at)}
                      {e.cities?.name ? ` · ${e.cities.name}` : ""}
                    </span>
                    {e.title && (
                      <h2 className="display mt-1 text-2xl">{e.title}</h2>
                    )}
                    {e.body && (
                      <p className="mt-2 font-[var(--font-display)] text-lg italic leading-snug text-foreground">
                        “{e.body}”
                      </p>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {/* Inbox View (Pending Uploaded Photos Triage) */}
      {tab === "inbox" && <InboxTriage entries={pendingEntries} />}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "shrink-0 whitespace-nowrap border-b pb-1 text-xs uppercase tracking-[0.14em]",
        active ? "border-accent text-accent" : "border-transparent text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

function InboxTriage({ entries }: { entries: Entry[] }) {
  const qc = useQueryClient();
  const [viewMode, setViewMode] = useState<"quick" | "grid">("quick");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [inspection, setInspection] = useState<Entry | null>(null);
  const [busy, setBusy] = useState(false);
  const selectedEntries = entries.filter((entry) => selected.has(entry.id));

  useEffect(() => {
    const visibleIds = new Set(entries.map((entry) => entry.id));
    setSelected((current) => {
      const next = new Set([...current].filter((id) => visibleIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [entries]);

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function confirmSelected() {
    if (!selectedEntries.length || busy) return;
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;

      if (!uid) {
        updateGuestEntriesStatus(
          selectedEntries.map((entry) => entry.id),
          "confirmed",
        );
        setSelected(new Set());
        toast.success(
          `${selectedEntries.length} ${selectedEntries.length === 1 ? "memory" : "memories"} confirmed in guest preview.`,
        );
        return;
      }

      const isLandmarkSuggestion = (entry: (typeof selectedEntries)[number]) =>
        !!entry.ai_suggestion && entry.kind !== "restaurant";
      const recognized = selectedEntries.filter(isLandmarkSuggestion);
      const ordinaryIds = selectedEntries
        .filter((entry) => !isLandmarkSuggestion(entry))
        .map((entry) => entry.id);

      if (ordinaryIds.length) {
        const { error } = await supabase
          .from("entries")
          .update({ status: "confirmed" })
          .in("id", ordinaryIds);
        if (error) throw error;
      }

      for (const entry of recognized) {
        const suggestion = entry.ai_suggestion;
        if (!suggestion) continue;
        const landmark = await findOrCreateLandmark({
          userId: uid,
          name: suggestion,
          placeName: entry.ai_place,
          tripId: entry.trip_id,
          cityId: entry.city_id,
        });
        const { error } = await supabase
          .from("entries")
          .update({
            title: suggestion,
            kind: "landmark",
            status: "confirmed",
            landmark_id: landmark.id,
            place_name: entry.ai_place ?? entry.place_name,
          })
          .eq("id", entry.id);
        if (error) throw error;
        void ensureEnrichment(landmark).then(() => qc.invalidateQueries());
      }

      setSelected(new Set());
      toast.success(
        `${selectedEntries.length} ${selectedEntries.length === 1 ? "memory" : "memories"} confirmed.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not confirm those memories.");
    } finally {
      await qc.invalidateQueries();
      setBusy(false);
    }
  }

  async function discardSelected() {
    if (!selectedEntries.length || busy) return;
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      if (!uid) {
        deleteGuestEntries(selectedEntries.map((entry) => entry.id));
        setSelected(new Set());
        toast.success(
          `${selectedEntries.length} ${selectedEntries.length === 1 ? "memory" : "memories"} discarded.`,
        );
        return;
      }

      const { error } = await supabase
        .from("entries")
        .delete()
        .in(
          "id",
          selectedEntries.map((entry) => entry.id),
        );
      if (error) throw error;
      setSelected(new Set());
      toast.success(
        `${selectedEntries.length} ${selectedEntries.length === 1 ? "memory" : "memories"} discarded.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not discard those memories.");
    } finally {
      await qc.invalidateQueries();
      setBusy(false);
    }
  }

  if (!entries.length) {
    return (
      <p className="px-6 py-16 text-sm text-muted-foreground">
        Nothing waiting in your inbox. Tap + → Photos to bring in a batch from your phone.
      </p>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-6 py-3">
        <div className="inline-flex border border-rule bg-background p-0.5 text-[0.68rem] uppercase tracking-[0.13em]">
          <button
            type="button"
            onClick={() => setViewMode("quick")}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 transition-colors",
              viewMode === "quick"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Layers className="size-3" />
            <span>Quick Rate</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("grid")}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 transition-colors",
              viewMode === "grid"
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Grid2x2 className="size-3" />
            <span>Grid Select</span>
          </button>
        </div>
        <span className="timecode text-xs text-muted-foreground">
          {entries.length} {entries.length === 1 ? "stop" : "stops"} waiting
        </span>
      </div>

      {viewMode === "quick" ? (
        <QuickRateInboxDeck entries={entries} />
      ) : (
      <>
      <div
        className={cn(
          "grid grid-cols-3 gap-1 px-6 pt-4 sm:grid-cols-4 md:grid-cols-5 md:gap-2 lg:grid-cols-6",
          selected.size > 0 && "pb-24",
        )}
      >
        {entries.map((entry) => {
          const photo = entry.entry_photos?.[0];
          const photoCount = entry.entry_photos?.length ?? 0;
          const isSelected = selected.has(entry.id);
          return (
            <div key={entry.id} className="relative aspect-square overflow-hidden bg-muted">
              <Button
                type="button"
                variant="ghost"
                aria-label={`${isSelected ? "Deselect" : "Select"} memory`}
                aria-pressed={isSelected}
                onClick={() => toggle(entry.id)}
                className={cn(
                  "h-full w-full rounded-none p-0 transition-transform duration-200 hover:bg-transparent",
                  isSelected && "scale-[0.94] ring-2 ring-inset ring-accent",
                )}
              >
                {photo ? (
                  <Photo
                    path={photo.storage_path}
                    alt={entry.ai_suggestion ?? entry.title ?? "New memory"}
                    className="h-full w-full"
                  />
                ) : (
                  <span className="eyebrow">No photo</span>
                )}
              </Button>

              {photoCount > 1 && (
                <span className="pointer-events-none absolute right-1.5 top-1.5 inline-flex items-center gap-0.5 bg-black/70 px-1.5 py-0.5 text-[0.6rem] font-medium tabular-nums text-white">
                  <Images className="size-2.5" />
                  {photoCount}
                </span>
              )}

              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute left-2 top-2 flex size-6 items-center justify-center rounded-full border border-paper/80 bg-paper/75 text-foreground shadow-sm backdrop-blur-sm transition",
                  isSelected && "border-accent bg-accent text-accent-foreground",
                )}
              >
                {isSelected && <Check className="size-4" strokeWidth={2.5} />}
              </span>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Inspect memory details"
                onClick={() => setInspection(entry)}
                className="absolute bottom-1.5 right-1.5 size-7 rounded-full bg-paper/80 text-foreground shadow-sm backdrop-blur-sm hover:bg-paper"
              >
                <Info className="size-4" />
              </Button>
            </div>
          );
        })}
      </div>

      <Sheet open={!!inspection} onOpenChange={(open) => !open && setInspection(null)}>
        <SheetContent side="bottom" className="max-h-[88dvh] overflow-y-auto bg-paper px-0 pb-10 pt-6">
          <SheetHeader className="px-6 text-left">
            <span className="eyebrow">Closer look</span>
            <SheetTitle className="display text-3xl">Review this memory</SheetTitle>
            <SheetDescription>Check Touri’s suggestion or edit the details before keeping it.</SheetDescription>
          </SheetHeader>
          {inspection && (
            <InboxItem entry={inspection} onComplete={() => setInspection(null)} />
          )}
        </SheetContent>
      </Sheet>

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-[4.85rem] z-40 mx-auto w-full border-t border-rule bg-paper/95 px-4 py-3 shadow-lg backdrop-blur-md md:bottom-6 md:max-w-xl md:rounded-sm md:border">
          <div className="flex gap-2">
            <Button
              type="button"
              onClick={confirmSelected}
              disabled={busy}
              className="h-11 flex-1 rounded-sm text-xs uppercase tracking-[0.08em]"
            >
              Confirm {selected.size} {selected.size === 1 ? "Memory" : "Memories"}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  className="h-11 rounded-sm border-destructive px-3 text-xs uppercase tracking-[0.08em] text-destructive shadow-none hover:bg-destructive hover:text-destructive-foreground"
                >
                  <Trash2 /> Discard
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="max-w-[calc(100%-2rem)] rounded-sm bg-paper">
                <AlertDialogHeader>
                  <AlertDialogTitle className="display text-2xl">Discard selected memories?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This permanently removes {selected.size} selected {selected.size === 1 ? "memory" : "memories"}.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep them</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={discardSelected}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  >
                    Discard
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      )}
      </>
      )}
    </>
  );
}

function InboxItem({ entry, onComplete }: { entry: Entry; onComplete?: () => void }) {
  const { trip } = useActiveTrip();
  const cities = useCities(entry.trip_id ?? trip?.id);
  const qc = useQueryClient();
  const [title, setTitle] = useState(entry.title ?? "");
  const [kind, setKind] = useState<Kind>(entry.kind);
  const [cityId, setCityId] = useState<string | null>(entry.city_id);
  const [cuisine, setCuisine] = useState(entry.cuisine_type ?? "");
  const [priceTier, setPriceTier] = useState<number | null>(entry.price_tier);
  const [rating, setRating] = useState<number>(Number(entry.personal_rating ?? 8.5));
  const [rated, setRated] = useState<boolean>(entry.personal_rating != null);
  const [busy, setBusy] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [editing, setEditing] = useState(false);

  const photo = entry.entry_photos?.[0];
  const suggestion = entry.ai_suggestion;
  const percent = Math.round((entry.ai_confidence ?? 0) * 100);
  const running = entry.ai_status === "processing";

  async function retry() {
    if (!photo) return;
    setBusy(true);
    await retryRecognition(entry.id, photo.storage_path, photo.sha256 ?? null);
    await qc.invalidateQueries();
    setBusy(false);
  }

  async function confirm(useSuggestion: boolean) {
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      const finalName = useSuggestion ? (suggestion ?? title) : title;
      const finalKind: Kind =
        useSuggestion && suggestion && entry.kind !== "restaurant" ? "landmark" : kind;
      const ratingFields =
        finalKind === "restaurant"
          ? {
              cuisine_type: cuisine.trim() || null,
              price_tier: priceTier,
              personal_rating: rated ? rating : null,
            }
          : finalKind === "landmark"
            ? {
                personal_rating: rated ? rating : null,
              }
            : {};

      if (!uid || entry.id.startsWith("guest-")) {
        updateGuestEntry(entry.id, {
          title: finalName || null,
          kind: finalKind,
          city_id: cityId,
          status: "confirmed",
          ...ratingFields,
        });
        await qc.invalidateQueries();
        onComplete?.();
        return;
      }

      let landmarkId: string | null = null;

      if (finalKind === "landmark" && finalName) {
        const landmark = await findOrCreateLandmark({
          userId: uid,
          name: finalName,
          placeName: entry.ai_place ?? null,
          tripId: entry.trip_id,
          cityId,
        });
        landmarkId = landmark.id;
        void ensureEnrichment(landmark).then(() => qc.invalidateQueries());
      }

      await supabase
        .from("entries")
        .update({
          title: finalName || null,
          kind: finalKind,
          city_id: cityId,
          status: "confirmed",
          landmark_id: landmarkId,
          place_name: entry.ai_place ?? entry.place_name,
          ...ratingFields,
        })
        .eq("id", entry.id);
      await qc.invalidateQueries();
      onComplete?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that.");
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    if (entry.id.startsWith("guest-")) {
      deleteGuestEntries([entry.id]);
      await qc.invalidateQueries();
      onComplete?.();
      return;
    }
    await supabase.from("entries").delete().eq("id", entry.id);
    await qc.invalidateQueries();
    onComplete?.();
  }

  return (
    <div className="mt-6 border-t border-rule px-6 py-6">
      {photo && <Photo path={photo.storage_path} alt="New memory" className="aspect-[4/5] w-full" />}
      <span className="timecode mt-3 block">
        {new Date(entry.occurred_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}{" "}
        · {fmtTime(entry.occurred_at)}
      </span>

      {running && (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <Sparkles className="size-4 text-accent" strokeWidth={1.5} /> Looking at this one…
        </p>
      )}

      {entry.ai_status === "failed" && (
        <div className="mt-3 flex items-center justify-between gap-3 border-l-2 border-rule pl-3">
          <p className="text-sm text-muted-foreground">
            Touri couldn't look at this one just now. The photo is safe.
          </p>
          <button
            onClick={retry}
            disabled={busy}
            className="whitespace-nowrap text-xs uppercase tracking-[0.14em] text-accent disabled:opacity-40"
          >
            Try again
          </button>
        </div>
      )}

      {entry.ai_status === "done" && !suggestion && (
        <p className="mt-3 text-sm text-muted-foreground">No landmark detected.</p>
      )}

      {entry.ai_status === "done" && suggestion && !rejected && (
        <div className="mt-4 border-l-2 border-accent pl-4">
          <span className="eyebrow">Possible place</span>
          <h3 className="display mt-1 text-2xl">{suggestion}</h3>
          {entry.ai_place && <p className="text-sm text-muted-foreground">{entry.ai_place}</p>}
          {!!percent && <p className="timecode mt-1">{percent}% match</p>}
          {entry.ai_explanation && (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {entry.ai_explanation}
            </p>
          )}
          <div className="mt-4 border-t border-rule pt-3">
            <div className="flex items-baseline justify-between">
              <span className="eyebrow">Rate this experience</span>
              <span className="display text-xl text-accent">
                {rated ? rating.toFixed(1) : "—"}
                <span className="text-xs text-muted-foreground">/10</span>
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              step={0.5}
              value={rating}
              onChange={(ev) => {
                setRated(true);
                setRating(Number(ev.target.value));
              }}
              className="mt-2 w-full accent-[var(--color-accent,currentColor)]"
              aria-label="Rating out of 10"
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs uppercase tracking-[0.14em]">
            <button
              onClick={() => confirm(true)}
              disabled={busy}
              className="bg-primary px-5 py-2.5 text-primary-foreground disabled:opacity-40"
            >
              Confirm
            </button>
            <button
              onClick={() => {
                setTitle(suggestion);
                setKind(entry.kind === "restaurant" ? "restaurant" : "landmark");
                setEditing(true);
              }}
              className="text-muted-foreground"
            >
              Edit
            </button>
            <button
              onClick={() => {
                setRejected(true);
                setEditing(true);
              }}
              className="text-muted-foreground"
            >
              Not this
            </button>
          </div>
        </div>
      )}

      {(editing || !suggestion || rejected || entry.ai_status !== "done") && (
        <>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Name this memory"
            className="display mt-4 w-full border-b border-rule bg-transparent pb-2 text-2xl outline-none placeholder:text-muted-foreground/40"
          />

          <div className="mt-3 flex flex-wrap gap-2 text-xs uppercase tracking-[0.14em]">
            {(["photo", "landmark", "restaurant", "jot"] as Kind[]).map((k) => (
              <button
                key={k}
                onClick={() => setKind(k)}
                className={cn(
                  "border border-rule px-3 py-1.5",
                  kind === k && "border-accent text-accent",
                )}
              >
                {k === "jot" ? "note" : k}
              </button>
            ))}
          </div>

          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            {cities.data?.map((c) => (
              <button
                key={c.id}
                onClick={() => setCityId(c.id)}
                className={cn(
                  "border border-rule px-3 py-1.5",
                  cityId === c.id && "border-accent text-accent",
                )}
              >
                {c.name}
              </button>
            ))}
          </div>

          {kind === "restaurant" && (
            <div className="mt-4 space-y-3 border-t border-rule pt-4">
              <div>
                <span className="eyebrow block">Cuisine</span>
                <input
                  value={cuisine}
                  onChange={(e) => setCuisine(e.target.value)}
                  placeholder="Sicilian, ramen, small plates…"
                  className="mt-1.5 w-full border-b border-rule bg-transparent pb-1.5 text-sm outline-none placeholder:text-muted-foreground/40"
                />
              </div>
              <div>
                <span className="eyebrow block">Price</span>
                <div className="mt-1.5 flex gap-2">
                  {[1, 2, 3, 4].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setPriceTier(priceTier === t ? null : t)}
                      className={cn(
                        "border border-rule px-3 py-1 text-xs tracking-[0.08em]",
                        priceTier === t && "border-accent text-accent",
                      )}
                    >
                      {PRICE_LABEL[t]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {(kind === "restaurant" || kind === "landmark") && (
            <div className="mt-4 border-t border-rule pt-4">
              <div className="flex items-baseline justify-between">
                <span className="eyebrow">Your Rating</span>
                <span className="display text-xl text-accent">
                  {rated ? rating.toFixed(1) : "—"}
                  <span className="text-xs text-muted-foreground">/10</span>
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                step={0.5}
                value={rating}
                onChange={(e) => {
                  setRated(true);
                  setRating(Number(e.target.value));
                }}
                className="mt-2 w-full accent-[var(--color-accent,currentColor)]"
                aria-label="Rating out of 10"
              />
            </div>
          )}

          <div className="mt-5 flex items-center gap-4">
            <button
              onClick={() => confirm(false)}
              disabled={busy}
              className="flex-1 bg-primary py-3 text-xs uppercase tracking-[0.18em] text-primary-foreground disabled:opacity-40"
            >
              Keep
            </button>
            <button
              onClick={discard}
              className="text-xs uppercase tracking-[0.18em] text-muted-foreground"
            >
              Discard
            </button>
          </div>
        </>
      )}
    </div>
  );
}
