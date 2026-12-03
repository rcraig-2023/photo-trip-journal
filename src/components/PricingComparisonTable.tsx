import { Check, Minus } from "lucide-react";
import type { AccessTier } from "@/lib/tiers";
import { cn } from "@/lib/utils";

type TierColumn = {
  id: AccessTier;
  name: string;
  subtitle: string;
  price: string;
  cadence: string;
  summary: string;
  badge?: string;
};

const TIER_COLUMNS: TierColumn[] = [
  {
    id: "guest",
    name: "Guest",
    subtitle: "No Account",
    price: "$0",
    cadence: "Local preview",
    summary: "Up to 5 local photos, basic viewing.",
  },
  {
    id: "free",
    name: "Free Account",
    subtitle: "Signed In",
    price: "$0",
    cadence: "Free forever",
    summary: "Up to 10 photos + AI itinerary parsing & categorization.",
  },
  {
    id: "trip_pass",
    name: "Single Trip Pass",
    subtitle: "Per Trip",
    price: "$9",
    cadence: "One-time",
    summary: "Unlimited photos & full album export for one trip.",
  },
  {
    id: "pro",
    name: "Yearly Plan",
    subtitle: "Touri Pro",
    price: "$29",
    cadence: "Per year",
    summary: "Unlimited trips, photos, AI features, and exports.",
    badge: "Best value",
  },
];

type CellValue =
  | { kind: "check"; detail?: string }
  | { kind: "none" }
  | { kind: "text"; value: string; emphasize?: boolean };

type ComparisonRow = {
  label: string;
  values: Record<AccessTier, CellValue>;
};

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    label: "Photos",
    values: {
      guest: { kind: "text", value: "Up to 5 local" },
      free: { kind: "text", value: "Up to 10 cloud" },
      trip_pass: { kind: "text", value: "Unlimited (1 trip)", emphasize: true },
      pro: { kind: "text", value: "Unlimited", emphasize: true },
    },
  },
  {
    label: "Trips & Cities",
    values: {
      guest: { kind: "text", value: "1 trip · 1 city" },
      free: { kind: "text", value: "1 trip · 1 city" },
      trip_pass: { kind: "text", value: "1 trip · All cities", emphasize: true },
      pro: { kind: "text", value: "Unlimited trips", emphasize: true },
    },
  },
  {
    label: "Viewing & Cloud Sync",
    values: {
      guest: { kind: "text", value: "Basic viewing" },
      free: { kind: "check", detail: "Cloud synced" },
      trip_pass: { kind: "check", detail: "Cloud synced" },
      pro: { kind: "check", detail: "Full archive" },
    },
  },
  {
    label: "AI Itinerary Parsing",
    values: {
      guest: { kind: "none" },
      free: { kind: "check", detail: "Included" },
      trip_pass: { kind: "check", detail: "Full trip" },
      pro: { kind: "check", detail: "Unlimited" },
    },
  },
  {
    label: "AI Categorization & Scans",
    values: {
      guest: { kind: "none" },
      free: { kind: "check", detail: "Included" },
      trip_pass: { kind: "check", detail: "Full trip" },
      pro: { kind: "check", detail: "Unlimited" },
    },
  },
  {
    label: "Full Album Export (PDF)",
    values: {
      guest: { kind: "none" },
      free: { kind: "none" },
      trip_pass: { kind: "check", detail: "1 full trip" },
      pro: { kind: "check", detail: "All trips" },
    },
  },
];

function CellContent({ cell }: { cell: CellValue }) {
  if (cell.kind === "none") {
    return (
      <span className="inline-flex items-center justify-center text-muted-foreground/45" aria-label="Not included">
        <Minus className="size-4" strokeWidth={1.5} />
      </span>
    );
  }
  if (cell.kind === "check") {
    return (
      <span className="inline-flex flex-col items-center gap-0.5 text-foreground">
        <Check className="size-4 text-accent" strokeWidth={2} />
        {cell.detail && (
          <span className="text-[0.68rem] leading-tight text-muted-foreground">{cell.detail}</span>
        )}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "text-xs leading-snug",
        cell.emphasize ? "font-medium text-foreground" : "text-muted-foreground",
      )}
    >
      {cell.value}
    </span>
  );
}

export function PricingComparisonTable({
  currentTier,
  selectedTier,
  onSelectTier,
  isAuthenticated,
  busy = false,
  tripTitle,
  onAction,
}: {
  currentTier: AccessTier;
  selectedTier?: "trip_pass" | "pro" | undefined;
  onSelectTier?: ((tier: "trip_pass" | "pro") => void) | undefined;
  isAuthenticated: boolean;
  busy?: boolean | undefined;
  tripTitle?: string | null | undefined;
  onAction?: ((tier: AccessTier) => void) | undefined;
}) {
  return (
    <div className="w-full overflow-x-auto border border-rule bg-paper">
      <table className="w-full min-w-[600px] border-collapse text-left">
        <thead>
          <tr className="border-b border-rule">
            <th
              scope="col"
              className="w-[24%] bg-background/70 px-3.5 py-4 align-bottom text-[0.65rem] font-medium uppercase tracking-[0.16em] text-muted-foreground"
            >
              Plan features
            </th>
            {TIER_COLUMNS.map((col) => {
              const isCurrent = currentTier === col.id;
              const isSelectable = col.id === "trip_pass" || col.id === "pro";
              const isSelected = selectedTier === col.id;
              const isHighlighted = isSelected || (!selectedTier && col.id === "pro");

              return (
                <th
                  key={col.id}
                  scope="col"
                  onClick={() => {
                    if (isSelectable && onSelectTier) onSelectTier(col.id as "trip_pass" | "pro");
                  }}
                  className={cn(
                    "w-[19%] border-l border-rule px-3 py-4 text-center align-top font-normal transition-colors",
                    isSelectable && onSelectTier && "cursor-pointer",
                    isHighlighted ? "bg-accent/5" : "bg-paper",
                  )}
                >
                  <div className="flex min-h-[1.25rem] items-center justify-center gap-1">
                    {isCurrent ? (
                      <span className="border border-accent/40 bg-accent/10 px-2 py-0.5 text-[0.58rem] font-medium uppercase tracking-[0.14em] text-accent">
                        Current
                      </span>
                    ) : col.badge ? (
                      <span className="bg-accent px-2 py-0.5 text-[0.58rem] font-medium uppercase tracking-[0.14em] text-accent-foreground">
                        {col.badge}
                      </span>
                    ) : null}
                  </div>
                  <span className="display mt-2 block text-lg leading-tight text-foreground">
                    {col.name}
                  </span>
                  <span className="mt-0.5 block text-[0.62rem] uppercase tracking-[0.14em] text-muted-foreground">
                    {col.subtitle}
                  </span>
                  <div className="mt-3 flex items-baseline justify-center gap-1">
                    <span className="display text-2xl text-foreground">{col.price}</span>
                    <span className="text-[0.65rem] text-muted-foreground">{col.cadence}</span>
                  </div>
                  <p className="mt-2 text-[0.68rem] leading-snug text-muted-foreground">
                    {col.id === "trip_pass" && tripTitle
                      ? `Unlimited photos & album export for “${tripTitle}”.`
                      : col.summary}
                  </p>
                </th>
              );
            })}
          </tr>
        </thead>

        <tbody className="divide-y divide-rule text-xs">
          {COMPARISON_ROWS.map((row) => (
            <tr key={row.label} className="hover:bg-background/40">
              <th
                scope="row"
                className="bg-background/50 px-3.5 py-3 text-left text-xs font-medium text-foreground"
              >
                {row.label}
              </th>
              {TIER_COLUMNS.map((col) => {
                const isSelected = selectedTier === col.id;
                const isHighlighted = isSelected || (!selectedTier && col.id === "pro");
                return (
                  <td
                    key={col.id}
                    className={cn(
                      "border-l border-rule px-3 py-3 text-center align-middle",
                      isHighlighted && "bg-accent/5",
                    )}
                  >
                    <CellContent cell={row.values[col.id]} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>

        {onAction && (
          <tfoot>
            <tr className="border-t border-rule bg-background/50">
              <td className="px-3.5 py-3.5 text-[0.65rem] uppercase tracking-[0.14em] text-muted-foreground">
                Select tier
              </td>
              {TIER_COLUMNS.map((col) => {
                const isCurrent = currentTier === col.id;
                const isSelected = selectedTier === col.id;

                let label = "Current";
                let disabled = false;
                let primary = false;

                if (col.id === "guest") {
                  label = isCurrent ? "Active" : "No account";
                  disabled = true;
                } else if (col.id === "free") {
                  if (!isAuthenticated) {
                    label = "Sign up free";
                    primary = true;
                  } else if (isCurrent) {
                    label = "Current plan";
                    disabled = true;
                  } else {
                    label = "Included";
                    disabled = true;
                  }
                } else if (col.id === "trip_pass") {
                  if (isCurrent) {
                    label = "Active";
                    disabled = true;
                  } else {
                    label = isSelected ? "Unlock $9" : "Choose $9";
                    primary = isSelected;
                  }
                } else if (col.id === "pro") {
                  if (isCurrent) {
                    label = "Active";
                    disabled = true;
                  } else {
                    label = isSelected ? "Unlock $29/yr" : "Choose $29/yr";
                    primary = isSelected || !selectedTier;
                  }
                }

                return (
                  <td
                    key={col.id}
                    className={cn(
                      "border-l border-rule px-2.5 py-3.5 text-center",
                      (isSelected || (!selectedTier && col.id === "pro")) && "bg-accent/5",
                    )}
                  >
                    <button
                      type="button"
                      disabled={disabled || busy}
                      onClick={() => onAction(col.id)}
                      className={cn(
                        "w-full px-2.5 py-2 text-[0.65rem] font-medium uppercase tracking-[0.14em] transition-colors disabled:cursor-default disabled:opacity-50",
                        primary
                          ? "bg-primary text-primary-foreground hover:bg-primary/90"
                          : "border border-rule bg-paper text-foreground hover:border-accent hover:text-accent",
                      )}
                    >
                      {label}
                    </button>
                  </td>
                );
              })}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
