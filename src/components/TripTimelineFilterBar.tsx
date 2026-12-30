import { Landmark, UtensilsCrossed } from "lucide-react";
import { cn } from "@/lib/utils";

export type TimelineCategoryFilter = "all" | "restaurant" | "landmark" | "jot";

export type DayChipOption = {
  ymd: string;
  label: string;
};

export type CityChipOption = {
  id: string;
  name: string;
};

export function TripTimelineFilterBar({
  category,
  onCategoryChange,
  day,
  onDayChange,
  days,
  cities,
  selectedCityId,
  onCityChange,
  onResetAll,
  className,
}: {
  category: TimelineCategoryFilter;
  onCategoryChange: (next: TimelineCategoryFilter) => void;
  day: string | "all";
  onDayChange: (next: string | "all") => void;
  days: DayChipOption[];
  cities?: CityChipOption[] | undefined;
  selectedCityId?: string | "all" | undefined;
  onCityChange?: ((cityId: string | "all") => void) | undefined;
  onResetAll: () => void;
  className?: string | undefined;
}) {
  const isAllActive =
    category === "all" &&
    day === "all" &&
    (!cities || cities.length <= 1 || !selectedCityId || selectedCityId === "all");

  const showCities = Boolean(cities && cities.length > 1 && onCityChange);

  return (
    <nav
      aria-label="Filter trip timeline"
      className={cn(
        "sticky top-0 z-20 mt-6 border-y border-rule bg-paper/95 px-6 py-2.5 backdrop-blur-md md:top-16 print:hidden",
        className,
      )}
    >
      <div className="flex items-center gap-2 overflow-x-auto py-0.5 text-[0.68rem] uppercase tracking-[0.13em]">
        <button
          type="button"
          onClick={onResetAll}
          className={cn(
            "shrink-0 border px-2.5 py-1 transition-colors",
            isAllActive
              ? "border-accent bg-accent text-accent-foreground"
              : "border-rule bg-background/60 text-muted-foreground hover:border-accent/60 hover:text-foreground",
          )}
        >
          All
        </button>

        <button
          type="button"
          onClick={() =>
            onCategoryChange(category === "restaurant" ? "all" : "restaurant")
          }
          className={cn(
            "inline-flex shrink-0 items-center gap-1 border px-2.5 py-1 transition-colors",
            category === "restaurant"
              ? "border-accent bg-accent text-accent-foreground"
              : "border-rule bg-background/60 text-muted-foreground hover:border-accent/60 hover:text-foreground",
          )}
        >
          <UtensilsCrossed className="size-3" />
          <span>Food &amp; Drink</span>
        </button>

        <button
          type="button"
          onClick={() =>
            onCategoryChange(category === "landmark" ? "all" : "landmark")
          }
          className={cn(
            "inline-flex shrink-0 items-center gap-1 border px-2.5 py-1 transition-colors",
            category === "landmark"
              ? "border-accent bg-accent text-accent-foreground"
              : "border-rule bg-background/60 text-muted-foreground hover:border-accent/60 hover:text-foreground",
          )}
        >
          <Landmark className="size-3" />
          <span>Sights</span>
        </button>

        <button
          type="button"
          onClick={() => onCategoryChange(category === "jot" ? "all" : "jot")}
          className={cn(
            "shrink-0 border px-2.5 py-1 transition-colors",
            category === "jot"
              ? "border-accent bg-accent text-accent-foreground"
              : "border-rule bg-background/60 text-muted-foreground hover:border-accent/60 hover:text-foreground",
          )}
        >
          Notes
        </button>

        {showCities && cities && onCityChange && (
          <>
            <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-rule" />
            {cities.map((c) => {
              const active = selectedCityId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onCityChange(active ? "all" : c.id)}
                  className={cn(
                    "shrink-0 border px-2.5 py-1 transition-colors",
                    active
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-rule bg-background/60 text-muted-foreground hover:border-accent/60 hover:text-foreground",
                  )}
                >
                  {c.name}
                </button>
              );
            })}
          </>
        )}

        {days.length > 0 && (
          <>
            <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-rule" />
            {days.map((d) => {
              const active = day === d.ymd;
              return (
                <button
                  key={d.ymd}
                  type="button"
                  onClick={() => onDayChange(active ? "all" : d.ymd)}
                  className={cn(
                    "shrink-0 border px-2.5 py-1 tabular-nums transition-colors",
                    active
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-rule bg-background/60 text-muted-foreground hover:border-accent/60 hover:text-foreground",
                  )}
                >
                  {d.label}
                </button>
              );
            })}
          </>
        )}
      </div>
    </nav>
  );
}
