import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import {
  Camera,
  Compass,
  Images,
  Lock,
  MapPin,
  PenLine,
  Plane,
  Plus,
  Sparkles,
  UserRound,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { AddCityDialog } from "@/components/AddCityDialog";
import { UpgradeDialog } from "@/components/UpgradeDialog";
import { useActiveTrip, usePendingCount } from "@/lib/touri";
import { TIER_LIMITS, useTierAccess } from "@/lib/tiers";
import { useUploadQueue } from "@/lib/uploadQueue";
import { cn } from "@/lib/utils";

const ADD_OPTIONS = [
  { kind: "photos", label: "Photos", hint: "Pick from your camera roll", icon: Camera },
  { kind: "jot", label: "Note", hint: "A few lines, right now", icon: PenLine },
  { kind: "landmark", label: "Landmark", hint: "A place you stood in front of", icon: MapPin },
  { kind: "restaurant", label: "Restaurant", hint: "Something you ate", icon: UtensilsCrossed },
] as const;

const QUEUE_COPY: Record<string, string> = {
  preparing: "Preparing photos…",
  optimizing: "Optimizing photos…",
  uploading: "Uploading photos…",
  thinking: "Looking for places…",
};

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [addCityOpen, setAddCityOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);
  const navigate = useNavigate();
  const pending = usePendingCount();
  const queue = useUploadQueue();
  const { trip } = useActiveTrip();
  const access = useTierAccess(trip?.id);
  const pathname = useLocation({ select: (l) => l.pathname });
  const currentCity = pathname.match(/^\/city\/([^/]+)/)?.[1];

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col bg-background">
      {/* Stage 0 (Guest) or Stage 1 (Free Explorer) Sticky Status Bar */}
      {!access.isAuthenticated ? (
        <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-rule bg-paper/95 px-5 py-2.5 text-xs backdrop-blur print:hidden">
          <span className="truncate text-muted-foreground">
            <span className="font-medium text-foreground">Guest preview</span> · {access.photosUsed}/
            {TIER_LIMITS.guest.maxPhotos} local photos
          </span>
          <div className="flex shrink-0 items-center gap-3">
            <Link
              to="/auth"
              search={{ mode: "in" }}
              className="text-[0.68rem] font-medium uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground"
            >
              Sign in
            </Link>
            <Link
              to="/auth"
              search={{ mode: "up" }}
              className="text-[0.68rem] font-medium uppercase tracking-[0.14em] text-accent underline underline-offset-4"
            >
              Sign up free →
            </Link>
          </div>
        </div>
      ) : (
        !access.isPaid && (
          <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-rule bg-paper/95 px-5 py-2 text-xs backdrop-blur print:hidden">
            <span className="truncate text-muted-foreground">
              <span className="font-medium text-foreground">Free Explorer</span> · {access.photosUsed}/
              {TIER_LIMITS.free.maxPhotos} photos · {access.aiScansUsed}/{TIER_LIMITS.free.maxAiScans} AI scans
            </span>
            <button
              type="button"
              onClick={() => setUpgradeOpen(true)}
              className="inline-flex shrink-0 items-center gap-1 text-[0.68rem] font-medium uppercase tracking-[0.14em] text-accent"
            >
              <Sparkles className="size-3" /> Unlock Trip Pass →
            </button>
          </div>
        )
      )}

      <main className="flex-1 pb-28">{children}</main>

      <UpgradeDialog
        open={upgradeOpen}
        onOpenChange={(next) => {
          setUpgradeOpen(next);
          if (!next) setUpgradeReason(null);
        }}
        tripId={trip?.id}
        tripTitle={trip?.title}
        reason={upgradeReason}
      />

      <AddCityDialog
        open={addCityOpen}
        onOpenChange={setAddCityOpen}
        trip={trip}
      />

      {open && (
        <div
          className="fixed inset-0 z-40 bg-foreground/25 backdrop-blur-[2px]"
          onClick={() => setOpen(false)}
        />
      )}

      {open && (
        <div className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-2xl bg-paper px-5 pt-5 safe-bottom">
          <div className="flex items-baseline justify-between">
            <h2 className="display text-2xl">Add to the journal</h2>
            <button aria-label="Close" onClick={() => setOpen(false)} className="p-2">
              <X className="size-5" />
            </button>
          </div>
          <ul className="mt-3">
            {ADD_OPTIONS.map((o) => {
              const returnTo = currentCity ? `/city/${currentCity}` : undefined;
              return (
                <li key={o.kind} className="hairline">
                  <button
                    className="flex w-full items-center gap-4 py-4 text-left"
                    onClick={() => {
                      setOpen(false);
                      if (o.kind === "photos")
                        navigate({
                          to: "/add/photos",
                          search: currentCity
                            ? { cityId: currentCity, returnTo }
                            : {},
                        });
                      else
                        navigate({
                          to: "/add/$kind",
                          params: { kind: o.kind },
                          search: currentCity
                            ? { cityId: currentCity, returnTo }
                            : {},
                        });
                    }}
                  >
                    <o.icon className="size-5 text-accent" strokeWidth={1.5} />
                    <span className="flex-1">
                      <span className="block text-[0.95rem]">{o.label}</span>
                      <span className="block text-xs text-muted-foreground">{o.hint}</span>
                    </span>
                  </button>
                </li>
              );
            })}

            {trip && (
              <li className="hairline">
                <button
                  type="button"
                  className="flex w-full items-center gap-4 py-4 text-left"
                  onClick={() => {
                    setOpen(false);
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
                  }}
                >
                  <Compass className="size-5 text-accent" strokeWidth={1.5} />
                  <span className="flex-1">
                    <span className="inline-flex items-center gap-1.5 text-[0.95rem]">
                      Add City
                      {!access.canAddCity && <Lock className="size-3.5 text-muted-foreground" />}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Start a new destination chapter in {trip.title}
                    </span>
                  </span>
                </button>
              </li>
            )}

            <li className="hairline">
              <button
                type="button"
                className="flex w-full items-center gap-4 py-4 text-left"
                onClick={() => {
                  setOpen(false);
                  if (access.canCreateTrip) {
                    navigate({ to: "/trips/new" });
                  } else {
                    setUpgradeReason(
                      !access.isAuthenticated
                        ? "Guest preview includes 1 active trip. Create a free account to save your journal."
                        : `Free Explorer includes ${TIER_LIMITS.free.maxTrips} active trip. Unlock Touri Pro ($29/yr) to keep an unlimited travel archive across every journey.`,
                    );
                    setUpgradeOpen(true);
                  }
                }}
              >
                <Plane className="size-5 text-accent" strokeWidth={1.5} />
                <span className="flex-1">
                  <span className="inline-flex items-center gap-1.5 text-[0.95rem]">
                    New Trip
                    {!access.canCreateTrip && <Lock className="size-3.5 text-muted-foreground" />}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    Start a brand-new journey from anywhere
                  </span>
                </span>
              </button>
            </li>
          </ul>
          <div className="h-3" />
        </div>
      )}

      {queue.running && (
        <div className="fixed inset-x-0 bottom-[4.6rem] z-30 mx-auto w-full max-w-2xl border-t border-rule bg-paper/95 px-6 py-2 backdrop-blur">
          <p className="text-xs tracking-[0.08em] text-muted-foreground">
            {QUEUE_COPY[queue.phase] ?? "Working…"}{" "}
            {queue.phase === "thinking" ? "" : `${queue.uploaded}/${queue.total}`}
          </p>
        </div>
      )}

      <nav className="fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-2xl border-t border-rule bg-paper/95 backdrop-blur safe-bottom print:hidden">
        <div className="grid grid-cols-5 items-center px-2 pt-2">
          <NavItem
            to={trip ? "/trip" : "/"}
            label="Trips"
            icon={Compass}
            isActive={
              pathname === "/" ||
              pathname.startsWith("/trip") ||
              pathname.startsWith("/city/")
            }
          />
          <NavItem
            to="/dining"
            label="Places"
            icon={UtensilsCrossed}
            isActive={pathname.startsWith("/dining")}
          />
          <button
            onClick={() => setOpen((v) => !v)}
            className="flex flex-col items-center gap-1 py-1"
            aria-label="Add"
          >
            <span className="flex size-9 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <Plus className={cn("size-5 transition-transform", open && "rotate-45")} />
            </span>
            <span className="text-[0.62rem] tracking-[0.14em] uppercase text-muted-foreground">
              Add
            </span>
          </button>
          <NavItem
            to="/memories"
            label="Memories"
            icon={Images}
            badge={pending.data ?? 0}
            isActive={pathname.startsWith("/memories")}
          />
          <NavItem
            to="/settings"
            label="Account"
            icon={UserRound}
            isActive={pathname.startsWith("/settings")}
          />
        </div>
      </nav>
    </div>
  );
}

function NavItem({
  to,
  label,
  badge,
  icon: Icon,
  isActive,
}: {
  to: "/" | "/trip" | "/dining" | "/memories" | "/settings";
  label: string;
  badge?: number;
  icon: typeof Compass;
  isActive: boolean;
}) {
  return (
    <Link
      to={to}
      className={cn(
        "flex flex-col items-center gap-1 py-1 transition-colors",
        isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground/80",
      )}
    >
      <span className="relative flex size-9 items-center justify-center">
        <Icon
          className={cn("size-4 transition-opacity", isActive ? "text-accent opacity-100" : "opacity-70")}
          strokeWidth={isActive ? 1.9 : 1.5}
        />
        {!!badge && (
          <span className="absolute -right-0.5 top-1 min-w-4 rounded-full bg-accent px-1 text-[0.6rem] leading-4 text-accent-foreground">
            {badge}
          </span>
        )}
      </span>
      <span className="text-[0.62rem] uppercase tracking-[0.14em]">{label}</span>
    </Link>
  );
}
