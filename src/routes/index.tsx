import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { LogIn, LogOut, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Require } from "@/components/Require";
import { PhotoGrid } from "@/components/PhotoGrid";
import { RankedPlaceCard } from "@/components/RankedPlaceCard";
import { TripSwitcherDropdown } from "@/components/TripSwitcherDropdown";
import {
  fmtDay,
  fmtRange,
  fmtTime,
  useActiveTrip,
  useCities,
  useEntries,
  usePendingCount,
} from "@/lib/touri";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Today — Touri travel diary" },
      {
        name: "description",
        content:
          "Touri turns the photos already on your phone into an editorial travel journal, city by city.",
      },
      { property: "og:title", content: "Today — Touri travel diary" },
      {
        property: "og:description",
        content:
          "Touri turns the photos already on your phone into an editorial travel journal, city by city.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <Require>
      <AppShell>
        <Today />
      </AppShell>
    </Require>
  ),
});

function Today() {
  const { user } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { trip, isLoading } = useActiveTrip();
  const cities = useCities(trip?.id);
  const entries = useEntries({ tripId: trip?.id, limit: 12 });
  const pending = usePendingCount();

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    const { error } = await supabase.auth.signOut();
    if (error) {
      toast.error("Could not sign out. Please try again.");
      return;
    }
    await navigate({ to: "/auth", search: { mode: "in" }, replace: true });
  }

  const accountHeader = (
    <div className="border-b border-rule px-6 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="eyebrow">Touri</span>
        <div className="flex flex-wrap items-center gap-2">
          {user ? (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link to="/settings">
                  <UserRound /> Account & membership
                </Link>
              </Button>
              <Button variant="ghost" size="sm" onClick={signOut}>
                <LogOut /> Sign out
              </Button>
            </>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link to="/auth" search={{ mode: "in" }}>
                  <LogIn /> Sign in
                </Link>
              </Button>
              <Button asChild variant="link" size="sm">
                <Link to="/auth" search={{ mode: "up" }}>
                  Create account
                </Link>
              </Button>
            </>
          )}
        </div>
      </div>
      {user?.email && (
        <p className="mt-2 break-words text-xs text-muted-foreground">Signed in as {user.email}</p>
      )}
    </div>
  );

  const today = new Date();
  const currentCity =
    cities.data?.find((c) => {
      if (!c.start_date || !c.end_date) return false;
      const iso = today.toISOString().slice(0, 10);
      return c.start_date <= iso && iso >= c.start_date && c.end_date >= iso;
    }) ?? cities.data?.[0];

  if (isLoading)
    return (
      <>
        {accountHeader}
        <div className="px-6 py-10 eyebrow">Opening your journal…</div>
      </>
    );

  if (!trip)
    return (
      <div>
        {accountHeader}
        <div className="px-6 py-12">
          <span className="eyebrow">{user ? "Your journal" : "Welcome to Touri"}</span>
          <h1 className="display mt-6 text-5xl">
            {user ? "Your next journey starts here." : "Your first trip, written down."}
          </h1>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground">
            {user
              ? "Start a trip or open Account & membership to find your saved trips and plan."
              : "Start a journal with a few photos, or sign in to return to your saved trips."}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/trips/new"
              className="inline-block bg-primary px-6 py-4 text-xs uppercase tracking-[0.18em] text-primary-foreground"
            >
              Start a trip
            </Link>
            <Link
              to="/add/photos"
              search={{ city: undefined, cityId: undefined, returnTo: undefined }}
              className="inline-block border border-rule bg-paper px-6 py-4 text-xs uppercase tracking-[0.18em] text-foreground"
            >
              Try with 5 photos →
            </Link>
          </div>
          {!user && (
            <p className="mt-6 text-xs text-muted-foreground">
              No account needed to try it. Your guest photos stay on this device.
            </p>
          )}
        </div>
      </div>
    );

  return (
    <div>
      {accountHeader}
      <header className="px-6 pt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="eyebrow">{fmtDay(today.toISOString())}</span>
          <div className="flex items-center gap-3">
            <TripSwitcherDropdown currentTrip={trip} />
            {!user && (
              <Link to="/settings" className="eyebrow underline underline-offset-4">
                Settings
              </Link>
            )}
          </div>
        </div>
        <h1 className="display mt-6 text-[3.2rem]">{currentCity?.name ?? trip.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {currentCity?.country ? `${currentCity.country} · ` : ""}
          {fmtRange(
            currentCity?.start_date ?? trip.start_date,
            currentCity?.end_date ?? trip.end_date,
          )}
        </p>
        {currentCity && (
          <Link
            to="/city/$cityId"
            params={{ cityId: currentCity.id }}
            className="mt-4 inline-block text-xs uppercase tracking-[0.18em] text-accent"
          >
            Open the chapter →
          </Link>
        )}
      </header>

      {!!pending.data && (
        <Link
          to="/memories"
          className="mx-6 mt-8 flex items-baseline justify-between border-y border-rule py-4"
        >
          <span className="display text-xl">{pending.data} new memories waiting</span>
          <span className="eyebrow">Sort →</span>
        </Link>
      )}

      <section className="mt-10">
        <h2 className="eyebrow px-6">Lately</h2>
        <ul className="mt-3">
          {entries.data?.filter((e) => e.status !== "planned").length ? (
            entries.data
              .filter((e) => e.status !== "planned")
              .map((e) => (
                <li key={e.id} className="px-6">
                  {e.kind === "restaurant" || e.kind === "landmark" ? (
                    <div className="py-3">
                      <RankedPlaceCard entry={e} />
                    </div>
                  ) : (
                    <Link
                      to="/entry/$entryId"
                      params={{ entryId: e.id }}
                      className="block border-t border-rule py-5"
                    >
                      <div className="flex gap-4">
                        <span className="timecode w-12 shrink-0 pt-1">
                          {fmtTime(e.occurred_at)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="display text-2xl">
                            {e.title ?? (e.kind === "jot" ? "Note" : "Untitled")}
                          </p>
                          {e.body && (
                            <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                              {e.body}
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
                      </div>
                    </Link>
                  )}
                </li>
              ))
          ) : (
            <li className="px-6 text-sm text-muted-foreground">
              Nothing today yet. Tap + to add photos or a note.
            </li>
          )}
        </ul>
      </section>
    </div>
  );
}
