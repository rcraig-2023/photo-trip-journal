import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Calendar, Lock, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Require } from "@/components/Require";
import { CityAutocomplete } from "@/components/CityAutocomplete";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { createGuestTrip } from "@/lib/guestStore";
import { TIER_LIMITS, useTierAccess } from "@/lib/tiers";

export const Route = createFileRoute("/trips/new")({
  head: () => ({
    meta: [
      { title: "Start a trip — Touri" },
      { name: "description", content: "Name your trip and list the cities you'll pass through." },
      { property: "og:title", content: "Start a trip — Touri" },
      {
        property: "og:description",
        content: "Name your trip and list the cities you'll pass through.",
      },
    ],
  }),
  component: () => (
    <Require>
      <AppShell>
        <NewTrip />
      </AppShell>
    </Require>
  ),
});

type Row = {
  name: string;
  country: string;
  start: string;
  end: string;
  lat: number | null;
  lng: number | null;
};

const emptyRow = (start = ""): Row => ({
  name: "",
  country: "",
  start,
  end: "",
  lat: null,
  lng: null,
});

function deriveTripSpan(rows: Row[]): { startDate: string | null; endDate: string | null } {
  const starts = rows.map((r) => r.start).filter(Boolean).sort();
  const ends = rows.map((r) => r.end).filter(Boolean).sort();
  return {
    startDate: starts[0] ?? null,
    endDate: ends[ends.length - 1] ?? null,
  };
}

function formatTripSpanSummary(startDate: string | null, endDate: string | null): string | null {
  if (!startDate && !endDate) return null;

  const fmtShort = (d: Date, withYear: boolean) =>
    d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(withYear ? { year: "numeric" } : {}),
    });

  if (startDate && endDate) {
    const s = new Date(startDate + "T00:00:00");
    const e = new Date(endDate + "T00:00:00");
    if (isNaN(s.getTime()) || isNaN(e.getTime())) return null;
    const nights = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
    const sameYear = s.getFullYear() === e.getFullYear();
    const range =
      startDate === endDate
        ? fmtShort(s, true)
        : `${fmtShort(s, !sameYear)} – ${fmtShort(e, true)}`;
    if (nights > 0) return `${range} · ${nights} ${nights === 1 ? "night" : "nights"}`;
    if (nights === 0) return `${range} · Day trip`;
    return range;
  }

  if (startDate) {
    const s = new Date(startDate + "T00:00:00");
    return isNaN(s.getTime()) ? null : `Starts ${fmtShort(s, true)}`;
  }

  const e = new Date(endDate! + "T00:00:00");
  return isNaN(e.getTime()) ? null : `Ends ${fmtShort(e, true)}`;
}

const UNDERLINE_INPUT_CLASS =
  "mt-2 h-11 w-full border-b border-rule bg-transparent pb-2 text-base text-foreground outline-none transition-colors focus:border-accent placeholder:text-muted-foreground/45";

const DATE_INPUT_CLASS =
  "mt-2 h-11 w-full border-b border-rule bg-transparent pb-2 text-base text-foreground outline-none transition-colors focus:border-accent [&::-webkit-calendar-picker-indicator]:h-5 [&::-webkit-calendar-picker-indicator]:w-5 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-70";

function NewTrip() {
  const [title, setTitle] = useState("");
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [busy, setBusy] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  const access = useTierAccess();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { startDate: derivedStartDate, endDate: derivedEndDate } = useMemo(
    () => deriveTripSpan(rows),
    [rows],
  );
  const tripSummary = useMemo(
    () => formatTripSpanSummary(derivedStartDate, derivedEndDate),
    [derivedStartDate, derivedEndDate],
  );

  function addAnotherCity() {
    if (!access.isPaid && rows.length >= access.limits.maxCitiesPerTrip) {
      setUpgradeReason(
        !access.isAuthenticated
          ? "Guest preview includes 1 city chapter. Create a free account or unlock a Trip Pass to plan multi-city journeys."
          : `Free Explorer includes ${TIER_LIMITS.free.maxCitiesPerTrip} city chapter per trip. Unlock a Single Trip Pass ($9) or Touri Pro ($29/yr) to add unlimited cities.`,
      );
      setUpgradeOpen(true);
      return;
    }
    const previousEnd = rows[rows.length - 1]?.end ?? "";
    setRows([...rows, emptyRow(previousEnd)]);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!access.canCreateTrip) {
      setUpgradeReason(
        !access.isAuthenticated
          ? "Guest preview includes 1 active trip. Create a free account to save your journal."
          : `Free Explorer includes ${TIER_LIMITS.free.maxTrips} trip. Unlock Touri Pro ($29/yr) for unlimited trips and archive access.`,
      );
      setUpgradeOpen(true);
      return;
    }

    setBusy(true);
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id ?? null;

    const validCities = rows
      .filter((r) => r.name.trim())
      .slice(0, access.limits.maxCitiesPerTrip);

    if (!uid) {
      const createdTrip = createGuestTrip({
        title: title.trim(),
        start_date: derivedStartDate,
        end_date: derivedEndDate,
        cities: validCities.map((r) => ({
          name: r.name.trim(),
          country: r.country.trim() || null,
          start_date: r.start || null,
          end_date: r.end || null,
          lat: r.lat,
          lng: r.lng,
        })),
      });
      await qc.invalidateQueries();
      setBusy(false);
      navigate({ to: "/trip/$tripId", params: { tripId: createdTrip.id }, search: {} });
      return;
    }

    await supabase.from("trips").update({ is_active: false }).eq("user_id", uid);
    const { data: trip, error } = await supabase
      .from("trips")
      .insert({
        user_id: uid,
        title: title.trim(),
        start_date: derivedStartDate,
        end_date: derivedEndDate,
        is_active: true,
      })
      .select()
      .single();

    if (error || !trip) {
      setBusy(false);
      toast.error(error?.message ?? "Could not save the trip.");
      return;
    }

    const cities = validCities.map((r, i) => ({
      user_id: uid,
      trip_id: trip.id,
      name: r.name.trim(),
      country: r.country.trim() || null,
      start_date: r.start || null,
      end_date: r.end || null,
      sort_order: i,
      lat: r.lat,
      lng: r.lng,
    }));
    if (cities.length) await supabase.from("cities").insert(cities);

    await qc.invalidateQueries();
    setBusy(false);
    navigate({ to: "/trip/$tripId", params: { tripId: trip.id }, search: {} });
  }

  return (
    <form onSubmit={save} className="mx-auto w-full max-w-3xl px-6 pt-12 pb-6">
      <span className="eyebrow">New trip</span>
      <input
        required
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Autumn in Europe"
        className="display mt-6 w-full border-b border-rule bg-transparent pb-3 text-[2.6rem] outline-none transition-colors focus:border-accent placeholder:text-muted-foreground/50"
      />

      {/* Destinations / Cities First */}
      <section className="mt-10">
        <h2 className="eyebrow">Destinations</h2>
        <div className="mt-5 space-y-8">
          {rows.map((r, i) => (
            <div key={i} className="space-y-5">
              {rows.length > 1 && (
                <div className="flex items-center justify-between">
                  <span className="timecode uppercase tracking-[0.14em]">
                    Stop {String(i + 1).padStart(2, "0")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                    aria-label={`Remove stop ${i + 1}`}
                    className="inline-flex items-center gap-1 text-[0.65rem] uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-destructive"
                  >
                    <X className="size-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                <label className="block">
                  <span className="eyebrow">City</span>
                  <CityAutocomplete
                    value={r.name}
                    onChange={(v) =>
                      setRows(
                        rows.map((x, j) =>
                          i === j ? { ...x, name: v, lat: null, lng: null } : x,
                        ),
                      )
                    }
                    onAutoFill={(hit) =>
                      setRows((prev) =>
                        prev.map((x, j) =>
                          i === j
                            ? {
                                ...x,
                                country: hit.country ?? x.country,
                                lat: x.lat ?? hit.lat,
                                lng: x.lng ?? hit.lng,
                              }
                            : x,
                        ),
                      )
                    }
                    onPick={(hit) =>
                      setRows((prev) =>
                        prev.map((x, j) =>
                          i === j
                            ? {
                                ...x,
                                name: hit.name,
                                country: hit.country ?? x.country,
                                lat: hit.lat,
                                lng: hit.lng,
                              }
                            : x,
                        ),
                      )
                    }
                    placeholder="London"
                    className={UNDERLINE_INPUT_CLASS}
                  />
                </label>

                <label className="block">
                  <span className="eyebrow">Country</span>
                  <input
                    type="text"
                    value={r.country}
                    onChange={(e) =>
                      setRows(
                        rows.map((x, j) =>
                          i === j ? { ...x, country: e.target.value } : x,
                        ),
                      )
                    }
                    placeholder="United Kingdom"
                    className={UNDERLINE_INPUT_CLASS}
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-6">
                <label className="block">
                  <span className="eyebrow">From</span>
                  <input
                    type="date"
                    value={r.start}
                    onChange={(e) =>
                      setRows(rows.map((x, j) => (i === j ? { ...x, start: e.target.value } : x)))
                    }
                    className={DATE_INPUT_CLASS}
                  />
                </label>
                <label className="block">
                  <span className="eyebrow">To</span>
                  <input
                    type="date"
                    value={r.end}
                    min={r.start || undefined}
                    onChange={(e) =>
                      setRows(rows.map((x, j) => (i === j ? { ...x, end: e.target.value } : x)))
                    }
                    className={DATE_INPUT_CLASS}
                  />
                </label>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={addAnotherCity}
          className="mt-6 inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.18em] text-accent"
        >
          <span>Add Another City</span>
          {!access.isPaid && rows.length >= access.limits.maxCitiesPerTrip && (
            <Lock className="size-3" />
          )}
        </button>
      </section>

      {tripSummary && (
        <p className="mt-10 flex items-center gap-2 text-xs tracking-[0.06em] text-muted-foreground">
          <Calendar className="size-3.5 shrink-0 text-accent" strokeWidth={1.5} />
          <span>{tripSummary}</span>
        </p>
      )}

      <button
        disabled={busy}
        className={
          tripSummary
            ? "mt-4 w-full bg-primary py-4 text-xs uppercase tracking-[0.18em] text-primary-foreground disabled:opacity-50"
            : "mt-12 w-full bg-primary py-4 text-xs uppercase tracking-[0.18em] text-primary-foreground disabled:opacity-50"
        }
      >
        Save Trip
      </button>

      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        tripTitle={title.trim() || null}
        reason={upgradeReason}
      />
    </form>
  );
}
