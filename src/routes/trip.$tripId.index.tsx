import { createFileRoute, ClientOnly, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Lock, Plus, Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { AddCityDialog } from "@/components/AddCityDialog";
import { AppShell } from "@/components/AppShell";
import { DeleteTripDialog } from "@/components/DeleteTripDialog";
import type { MapPoint } from "@/components/JourneyMap";
import { Photo } from "@/components/Photo";
import { GhostEntry, ItineraryImporter, SavedIdeas } from "@/components/Planned";
import { Require } from "@/components/Require";
import { TripSwitcherDropdown } from "@/components/TripSwitcherDropdown";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { supabase } from "@/integrations/supabase/client";
import { activateGuestTrip } from "@/lib/guestStore";
import { useSession } from "@/lib/session";
import { TIER_LIMITS, useTierAccess } from "@/lib/tiers";
import {
  fmtRange,
  useCities,
  useEntries,
  usePendingCount,
  useTrip,
  type Trip,
} from "@/lib/touri";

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
        content: "Every city and memory in this trip, in the order you travelled them.",
      },
      { property: "og:title", content: "Trip — Touri" },
      {
        property: "og:description",
        content: "Every city and memory in this trip, in the order you travelled them.",
      },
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

  const { trip, isLoading } = useTrip(tripId);
  const cities = useCities(tripId);
  const entries = useEntries({ tripId, limit: 200 });
  const pending = usePendingCount();
  const access = useTierAccess(tripId);

  const [addCityOpen, setAddCityOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  const [tripToDelete, setTripToDelete] = useState<Pick<Trip, "id" | "title"> | null>(null);

  const singleCity = !overview && cities.data?.length === 1 ? cities.data[0] : null;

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
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
            <span>Delete trip</span>
          </button>
        </div>
      </header>

      {!!pending.data && (
        <Link
          to="/memories"
          search={{ tab: "inbox" }}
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

      {(cities.data?.length ?? 0) === 0 ? (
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
      ) : (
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
      )}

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
