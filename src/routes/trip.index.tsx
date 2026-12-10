import { createFileRoute, ClientOnly, Link, useNavigate } from "@tanstack/react-router";
import { Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { DeleteTripDialog } from "@/components/DeleteTripDialog";
import { Require } from "@/components/Require";
import { Photo } from "@/components/Photo";
import { TripSwitcherDropdown } from "@/components/TripSwitcherDropdown";
import { GhostEntry, ItineraryImporter, SavedIdeas } from "@/components/Planned";
import type { MapPoint } from "@/components/JourneyMap";
import {
  fmtRange,
  useActiveTrip,
  useCities,
  useEntries,
  usePendingCount,
  type Trip,
} from "@/lib/touri";

const JourneyMap = lazy(() => import("@/components/JourneyMap"));

export const Route = createFileRoute("/trip/")({
  validateSearch: (search: Record<string, unknown>): { overview?: "1" | undefined } =>
    search["overview"] === "1" || search["overview"] === 1 || search["overview"] === true
      ? { overview: "1" }
      : {},
  head: () => ({
    meta: [
      { title: "Trip overview — Touri" },
      {
        name: "description",
        content: "Every city in your current trip, in the order you travelled them.",
      },
      { property: "og:title", content: "Trip overview — Touri" },
      {
        property: "og:description",
        content: "Every city in your current trip, in the order you travelled them.",
      },
    ],
  }),
  component: () => (
    <Require>
      <AppShell>
        <TripPage />
      </AppShell>
    </Require>
  ),
});

function TripPage() {
  const { overview } = Route.useSearch();
  const navigate = useNavigate();
  const [tripToDelete, setTripToDelete] = useState<Pick<Trip, "id" | "title"> | null>(null);
  const { trip } = useActiveTrip();
  const cities = useCities(trip?.id);
  const entries = useEntries({ tripId: trip?.id, limit: 200 });
  const pending = usePendingCount();
  const singleCity = !overview && cities.data?.length === 1 ? cities.data[0] : null;
  const overviewSingleCity = overview && cities.data?.length === 1 ? cities.data[0] : null;

  useEffect(() => {
    if (singleCity) {
      navigate({
        to: "/city/$cityId",
        params: { cityId: singleCity.id },
        replace: true,
      });
    }
  }, [singleCity, navigate]);

  if (!trip)
    return (
      <div className="px-6 pt-10 pb-16">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="eyebrow">Touri</span>
          <TripSwitcherDropdown currentTrip={null} />
        </div>
        <h1 className="display mt-10 text-4xl">No trip yet</h1>
        <p className="mt-3 max-w-sm text-sm leading-relaxed text-muted-foreground">
          Start your first trip above to add destinations, import an itinerary, and group your photos chapter by chapter.
        </p>
      </div>
    );

  if (singleCity) {
    return <div className="px-6 py-12 eyebrow">Opening {singleCity.name}…</div>;
  }

  const all_ = entries.data ?? [];
  const memories = all_.filter((e) => e.status !== "planned");
  const ideas = all_.filter((e) => e.status === "planned" && e.date_unknown);
  const loosePlans = all_
    .filter((e) => e.status === "planned" && !e.date_unknown && !e.city_id)
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));

  const coverFor = (cityId: string) =>
    entries.data?.find((e) => e.city_id === cityId && e.entry_photos?.length)?.entry_photos?.[0]
      ?.storage_path;

  const points: MapPoint[] = (cities.data ?? [])
    .filter((c) => c.lat != null && c.lng != null)
    .map((c) => ({ id: c.id, name: c.name, lat: Number(c.lat), lng: Number(c.lng) }));

  return (
    <div>
      {points.length > 0 && (
        <div className="h-64 w-full overflow-hidden border-b border-rule">
          <ClientOnly fallback={<div className="h-full w-full bg-muted/30" />}>
            <Suspense fallback={<div className="h-full w-full bg-muted/30" />}>
              <JourneyMap points={points} />
            </Suspense>
          </ClientOnly>
        </div>
      )}
      <header className="px-6 pt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {overviewSingleCity ? (
            <Link
              to="/city/$cityId"
              params={{ cityId: overviewSingleCity.id }}
              className="eyebrow inline-flex items-center gap-1.5 hover:text-accent"
            >
              ← Back to {overviewSingleCity.name}
            </Link>
          ) : (
            <span className="eyebrow">Touri</span>
          )}
          <TripSwitcherDropdown currentTrip={trip} />
        </div>
        <h1 className="display mt-6 text-[3rem]">{trip.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {fmtRange(trip.start_date, trip.end_date)} · {cities.data?.length ?? 0} cities ·{" "}
          {memories.length} memories
        </p>
        <ItineraryImporter trip={trip} cities={cities.data ?? []} />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
          <Link
            to="/trip/$tripId/export"
            params={{ tripId: trip.id }}
            className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-accent"
          >
            Download as PDF →
          </Link>
          <button
            type="button"
            onClick={() => setTripToDelete({ id: trip.id, title: trip.title })}
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.16em] text-muted-foreground transition-colors hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
            <span>Delete trip</span>
          </button>
        </div>
      </header>

      {!!pending.data && (
        <Link
          to="/memories"
          className="mx-6 mt-8 flex items-baseline justify-between border-y border-rule py-4 transition-colors hover:border-accent"
        >
          <span className="display text-xl">
            {pending.data} new {pending.data === 1 ? "memory" : "memories"} waiting
          </span>
          <span className="eyebrow text-accent">Sort →</span>
        </Link>
      )}

      <SavedIdeas entries={ideas} />
      {loosePlans.length > 0 && (
        <section className="mt-8 px-6">
          <h2 className="eyebrow">Planned</h2>
          {loosePlans.map((e) => (
            <GhostEntry key={e.id} entry={e} />
          ))}
        </section>
      )}

      <ol className="mt-10 pb-8">
        {cities.data?.map((c, i) => {
          const cover = coverFor(c.id);
          return (
            <li key={c.id} className="px-6">
              <Link
                to="/city/$cityId"
                params={{ cityId: c.id }}
                className="block border-t border-rule py-6"
              >
                <div className={i % 2 === 0 ? "" : "pl-10"}>
                  <span className="timecode">{String(i + 1).padStart(2, "0")}</span>
                  <h2 className="display mt-1 text-4xl">{c.name}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {c.country ? `${c.country} · ` : ""}
                    {fmtRange(c.start_date, c.end_date)}
                  </p>
                  {cover && (
                    <Photo
                      path={cover}
                      alt={c.name}
                      className={i % 2 === 0 ? "mt-4 aspect-[3/2] w-full" : "mt-4 aspect-square w-2/3"}
                    />
                  )}
                </div>
              </Link>
            </li>
          );
        })}
      </ol>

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
