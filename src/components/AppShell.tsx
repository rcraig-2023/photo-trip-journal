import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import {
  Camera,
  Compass,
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
  { kind: "landmark", label: "Sight & Culture", hint: "A museum, gallery, or landmark", icon: MapPin },
  { kind: "restaurant", label: "Food & Drink", hint: "Restaurant, café, bakery, or bar", icon: UtensilsCrossed },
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

  const isTripsActive =
    pathname === "/" ||
    pathname.startsWith("/trip") ||
    pathname.startsWith("/city/");
  const isExploreActive =
    pathname.startsWith("/memories") || pathname.startsWith("/dining");
  const isAccountActive = pathname.startsWith("/settings");
  const pendingBadge = pending.data ?? 0;

  function renderAddOptionsList() {
    return (
      <ul className="mt-3">
        {ADD_OPTIONS.map((o) => {
          const returnTo = currentCity ? `/city/${currentCity}` : undefined;
          return (
            <li key={o.kind} className="hairline">
              <button
                type="button"
                className="flex w-full items-center gap-4 py-3.5 text-left transition-colors hover:text-accent"
                onClick={() => {
                  setOpen(false);
                  if (o.kind === "photos")
                    navigate({
                      to: "/add/photos",
                      search: currentCity ? { cityId: currentCity, returnTo } : {},
                    });
                  else
                    navigate({
                      to: "/add/$kind",
                      params: { kind: o.kind },
                      search: currentCity ? { cityId: currentCity, returnTo } : {},
                    });
                }}
              >
                <o.icon className="size-5 shrink-0 text-accent" strokeWidth={1.5} />
                <span className="flex-1">
                  <span className="block text-[0.95rem] text-foreground">{o.label}</span>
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
              className="flex w-full items-center gap-4 py-3.5 text-left transition-colors hover:text-accent"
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
              <Compass className="size-5 shrink-0 text-accent" strokeWidth={1.5} />
              <span className="flex-1">
                <span className="inline-flex items-center gap-1.5 text-[0.95rem] text-foreground">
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
            className="flex w-full items-center gap-4 py-3.5 text-left transition-colors hover:text-accent"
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
            <Plane className="size-5 shrink-0 text-accent" strokeWidth={1.5} />
            <span className="flex-1">
              <span className="inline-flex items-center gap-1.5 text-[0.95rem] text-foreground">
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
    );
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-background">
      {/* Desktop / Tablet Website Top Navigation Bar (md and up) */}
      <header className="sticky top-0 z-30 hidden border-b border-rule bg-paper/95 backdrop-blur md:block print:hidden">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-6">
          <div className="flex items-center gap-8">
            <Link
              to={trip ? "/trip" : "/"}
              className="display text-2xl tracking-tight text-foreground transition-colors hover:text-accent"
            >
              Touri
            </Link>

            <nav aria-label="Primary" className="flex items-center gap-6">
              <DesktopNavLink
                to={trip ? "/trip" : "/"}
                label="Trips"
                isActive={isTripsActive}
              />
              <DesktopNavLink
                to="/memories"
                label="Explore"
                badge={pendingBadge}
                isActive={isExploreActive}
              />
              <DesktopNavLink
                to="/settings"
                label="Account"
                isActive={isAccountActive}
              />
            </nav>
          </div>

          <div className="flex items-center gap-4">
            {!access.isAuthenticated ? (
              <div className="flex items-center gap-3 text-xs">
                <span className="hidden text-muted-foreground lg:inline">
                  Guest · {access.photosUsed}/{TIER_LIMITS.guest.maxPhotos} photos
                </span>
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
                  Sign up free
                </Link>
              </div>
            ) : (
              !access.isPaid && (
                <div className="flex items-center gap-3 text-xs">
                  <span className="hidden text-muted-foreground lg:inline">
                    Free · {access.photosUsed}/{TIER_LIMITS.free.maxPhotos} photos
                  </span>
                  <button
                    type="button"
                    onClick={() => setUpgradeOpen(true)}
                    className="inline-flex items-center gap-1 text-[0.68rem] font-medium uppercase tracking-[0.14em] text-accent hover:underline"
                  >
                    <Sparkles className="size-3" /> Unlock Pass
                  </button>
                </div>
              )
            )}

            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-label="Add to journal"
              className="inline-flex h-9 items-center justify-center gap-1.5 bg-accent px-3.5 text-xs font-medium uppercase tracking-[0.14em] text-accent-foreground transition-opacity hover:opacity-90"
            >
              <Plus className={cn("size-3.5 transition-transform", open && "rotate-45")} />
              <span>Add</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Top Header Bar (< md): Touri wordmark, tier status, and top-right Account button */}
      <header className="flex items-center justify-between gap-3 border-b border-rule bg-paper/95 px-5 py-2.5 backdrop-blur md:hidden print:hidden">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to={trip ? "/trip" : "/"}
            className="display shrink-0 text-xl tracking-tight text-foreground"
          >
            Touri
          </Link>
          {!access.isAuthenticated ? (
            <span className="truncate text-[0.68rem] text-muted-foreground">
              Guest · {access.photosUsed}/{TIER_LIMITS.guest.maxPhotos} photos
            </span>
          ) : (
            !access.isPaid && (
              <button
                type="button"
                onClick={() => setUpgradeOpen(true)}
                className="inline-flex truncate items-center gap-1 text-[0.66rem] font-medium uppercase tracking-[0.12em] text-accent"
              >
                <Sparkles className="size-3 shrink-0" />
                <span className="truncate">
                  Free ({access.photosUsed}/{TIER_LIMITS.free.maxPhotos}) · Unlock
                </span>
              </button>
            )
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {!access.isAuthenticated && (
            <Link
              to="/auth"
              search={{ mode: "in" }}
              className="text-[0.66rem] font-medium uppercase tracking-[0.13em] text-accent underline underline-offset-4"
            >
              Sign in
            </Link>
          )}
          <Link
            to="/settings"
            aria-label="Account"
            className={cn(
              "inline-flex size-8 items-center justify-center rounded-full border transition-colors",
              isAccountActive
                ? "border-accent bg-accent/15 text-accent"
                : "border-rule bg-background text-muted-foreground hover:border-accent/60 hover:text-foreground",
            )}
          >
            <UserRound className="size-4" strokeWidth={isAccountActive ? 1.9 : 1.6} />
          </Link>
        </div>
      </header>

      {/* Responsive Website & Mobile Main Content Container (shares exact max-w-6xl + px-6 grid with navbar) */}
      <main className="mx-auto w-full max-w-6xl flex-1 pb-28 md:pb-16">
        {children}
      </main>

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

      {/* Add Menu: Bottom Sheet on Phone (< md), Centered Editorial Modal on Desktop (md+) */}
      {open && (
        <div className="fixed inset-x-0 bottom-0 z-50 w-full bg-paper px-5 pt-5 safe-bottom md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-w-md md:-translate-x-1/2 md:-translate-y-1/2 md:border md:border-rule md:p-6 md:shadow-xl">
          <div className="flex items-baseline justify-between">
            <h2 className="display text-2xl">Add to the journal</h2>
            <button aria-label="Close" onClick={() => setOpen(false)} className="p-2">
              <X className="size-5" />
            </button>
          </div>
          {renderAddOptionsList()}
          <div className="h-3 md:hidden" />
        </div>
      )}

      {queue.running && (
        <div className="fixed inset-x-0 bottom-[4.6rem] z-30 border-t border-rule bg-paper/95 px-6 py-2 backdrop-blur md:inset-x-auto md:bottom-6 md:right-6 md:border md:px-4 md:py-2.5 md:shadow-md">
          <p className="text-xs tracking-[0.08em] text-muted-foreground">
            {QUEUE_COPY[queue.phase] ?? "Working…"}{" "}
            {queue.phase === "thinking" ? "" : `${queue.uploaded}/${queue.total}`}
          </p>
        </div>
      )}

      {/* Mobile Bottom Symmetric 3-Slot Tab Bar (< md): Trips · [ + Add ] · Explore */}
      <nav className="fixed inset-x-0 bottom-0 z-30 w-full border-t border-rule bg-paper/95 backdrop-blur safe-bottom md:hidden print:hidden">
        <div className="grid grid-cols-3 items-center px-4 pt-2">
          <NavItem
            to={trip ? "/trip" : "/"}
            label="Trips"
            icon={Compass}
            isActive={isTripsActive}
          />
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex flex-col items-center gap-1 py-1"
            aria-label="Add"
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-xs">
              <Plus className={cn("size-5 transition-transform", open && "rotate-45")} />
            </span>
            <span className="text-[0.62rem] uppercase tracking-[0.14em] text-muted-foreground">
              Add
            </span>
          </button>
          <NavItem
            to="/memories"
            label="Explore"
            icon={MapPin}
            badge={pendingBadge}
            isActive={isExploreActive}
          />
        </div>
      </nav>
    </div>
  );
}

function DesktopNavLink({
  to,
  label,
  badge,
  isActive,
}: {
  to: "/" | "/trip" | "/memories" | "/settings";
  label: string;
  badge?: number | undefined;
  isActive: boolean;
}) {
  return (
    <Link
      to={to}
      className={cn(
        "inline-flex items-center gap-1.5 border-b-2 py-5 text-xs uppercase tracking-[0.15em] transition-colors",
        isActive
          ? "border-accent font-medium text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
      )}
    >
      <span>{label}</span>
      {!!badge && (
        <span className="rounded-full bg-accent px-1.5 py-0.5 text-[0.6rem] leading-none text-accent-foreground">
          {badge}
        </span>
      )}
    </Link>
  );
}

function NavItem({
  to,
  label,
  badge,
  icon: Icon,
  isActive,
}: {
  to: "/" | "/trip" | "/memories" | "/settings";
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
