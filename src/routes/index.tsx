import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { LogIn, LogOut, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Require } from "@/components/Require";
import { useTrips } from "@/lib/touri";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Touri — Editorial travel diary" },
      {
        name: "description",
        content:
          "Touri turns the photos already on your phone into an editorial travel journal, city by city.",
      },
      { property: "og:title", content: "Touri — Editorial travel diary" },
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
        <HomeEntry />
      </AppShell>
    </Require>
  ),
});

function HomeEntry() {
  const { user } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const trips = useTrips();
  const hasTrips = (trips.data?.length ?? 0) > 0;

  useEffect(() => {
    if (typeof window !== "undefined" && user) {
      const pending = window.sessionStorage.getItem("touri_post_auth_redirect");
      if (pending && pending.startsWith("/") && !pending.startsWith("//")) {
        window.sessionStorage.removeItem("touri_post_auth_redirect");
        window.location.replace(pending);
        return;
      }
    }
    if (trips.isLoading || !hasTrips) return;
    navigate({ to: "/trip", replace: true });
  }, [user, trips.isLoading, hasTrips, navigate]);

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

  if (trips.isLoading || hasTrips) {
    return (
      <>
        {accountHeader}
        <div className="px-6 py-10 eyebrow">Opening your trips…</div>
      </>
    );
  }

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
}
