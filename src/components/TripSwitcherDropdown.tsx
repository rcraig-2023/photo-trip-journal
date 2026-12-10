import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Compass, Loader2, Lock, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { supabase } from "@/integrations/supabase/client";
import { activateGuestTrip } from "@/lib/guestStore";
import { useSession } from "@/lib/session";
import { useTierAccess } from "@/lib/tiers";
import { fmtRange, useTrips, type Trip } from "@/lib/touri";
import { cn } from "@/lib/utils";

export function TripSwitcherDropdown({
  currentTrip,
}: {
  currentTrip: Trip | null | undefined;
}) {
  const { user } = useSession();
  const allTrips = useTrips();
  const access = useTierAccess(currentTrip?.id);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  const trips = allTrips.data ?? [];

  // When no trips exist yet, render "+ Start Another Trip" directly in the top header bar.
  if (!currentTrip && trips.length === 0) {
    return (
      <Link
        to="/trips/new"
        className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.16em] text-accent"
      >
        <Plus className="size-3.5" />
        <span>Start Another Trip</span>
      </Link>
    );
  }

  const activeTrip = currentTrip ?? trips[0]!;

  async function selectTrip(targetId: string) {
    if (switchingId) return;
    if (targetId === activeTrip.id) {
      navigate({ to: "/trip/$tripId", params: { tripId: targetId }, search: {} });
      return;
    }

    setSwitchingId(targetId);
    try {
      if (!user || targetId.startsWith("guest-")) {
        activateGuestTrip(targetId);
      } else {
        const { error: clearError } = await supabase
          .from("trips")
          .update({ is_active: false })
          .eq("user_id", user.id);
        if (clearError) throw clearError;

        const { error: activateError } = await supabase
          .from("trips")
          .update({ is_active: true })
          .eq("id", targetId);
        if (activateError) {
          await supabase.from("trips").update({ is_active: true }).eq("id", activeTrip.id);
          throw activateError;
        }
      }

      await qc.invalidateQueries();
      // Navigate straight to /trip/$tripId (which auto-redirects single-city trips to /city/$cityId)
      navigate({ to: "/trip/$tripId", params: { tripId: targetId }, search: {} });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not switch to that trip.");
    } finally {
      setSwitchingId(null);
    }
  }

  function handleStartAnotherTrip() {
    if (access.canCreateTrip) {
      navigate({ to: "/trips/new" });
    } else {
      setUpgradeOpen(true);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={switchingId !== null}
            aria-label="Switch trip"
            className="inline-flex max-w-[14rem] items-center gap-1.5 border border-rule bg-paper px-3 py-1.5 text-xs tracking-[0.06em] text-foreground transition-colors hover:border-accent sm:max-w-[18rem]"
          >
            {switchingId ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin text-accent" />
            ) : (
              <Compass className="size-3.5 shrink-0 text-accent" strokeWidth={1.5} />
            )}
            <span className="truncate font-medium">{activeTrip.title}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="w-64 border-rule bg-paper p-1.5">
          <DropdownMenuLabel className="px-2.5 py-1.5 text-[0.62rem] font-medium uppercase tracking-[0.16em] text-muted-foreground">
            Your Trips
          </DropdownMenuLabel>

          {trips.map((t) => {
            const isCurrent = t.id === activeTrip.id;
            const range = fmtRange(t.start_date, t.end_date);
            return (
              <DropdownMenuItem
                key={t.id}
                onSelect={() => {
                  void selectTrip(t.id);
                }}
                className={cn(
                  "flex cursor-pointer items-start justify-between gap-2.5 px-2.5 py-2",
                  isCurrent && "bg-accent/8",
                )}
              >
                <div className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block truncate text-sm leading-snug",
                      isCurrent ? "font-medium text-foreground" : "text-foreground/90",
                    )}
                  >
                    {t.title}
                  </span>
                  {range && (
                    <span className="timecode mt-0.5 block text-[0.68rem]">{range}</span>
                  )}
                </div>
                {isCurrent && (
                  <Check className="mt-0.5 size-4 shrink-0 text-accent" strokeWidth={2} />
                )}
              </DropdownMenuItem>
            );
          })}

          <DropdownMenuSeparator className="my-1.5 bg-rule" />

          <DropdownMenuItem
            onSelect={() => {
              navigate({ to: "/trip" });
            }}
            className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs uppercase tracking-[0.14em] text-muted-foreground focus:text-foreground"
          >
            <span>All Trips Timeline →</span>
          </DropdownMenuItem>

          <DropdownMenuItem
            onSelect={handleStartAnotherTrip}
            className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs uppercase tracking-[0.14em] text-accent focus:text-accent"
          >
            <span className="inline-flex items-center gap-1.5">
              <Plus className="size-3.5" />
              <span>Start Another Trip</span>
            </span>
            {!access.canCreateTrip && <Lock className="size-3 text-muted-foreground" />}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        tripId={activeTrip.id}
        tripTitle={activeTrip.title}
        reason="Free Explorer includes 1 active trip. Unlock Touri Pro ($29/yr) to keep an unlimited travel archive across every journey."
      />
    </>
  );
}
