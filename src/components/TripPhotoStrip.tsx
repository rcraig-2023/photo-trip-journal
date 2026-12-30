import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUpRight, Camera, Star } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Photo } from "@/components/Photo";
import { formatDayChipLabel } from "@/lib/share";
import { KIND_LABEL, PRICE_LABEL, fmtTime, type Entry } from "@/lib/touri";
import { cn } from "@/lib/utils";

type StripItem = {
  photoId: string;
  storagePath: string;
  photoIndex: number;
  photoTotal: number;
  entry: Entry;
};

export function TripPhotoStrip({
  entries,
  anchorStartDate,
  onJumpToEntry,
  cityNameById,
  readOnly = false,
  className,
}: {
  entries: Entry[];
  anchorStartDate?: string | null | undefined;
  onJumpToEntry?: ((entry: Entry) => void) | undefined;
  cityNameById?: Map<string, string> | undefined;
  readOnly?: boolean | undefined;
  className?: string | undefined;
}) {
  const [selected, setSelected] = useState<StripItem | null>(null);

  const items = useMemo<StripItem[]>(() => {
    const confirmed = entries
      .filter(
        (e) =>
          e.status !== "pending" &&
          e.status !== "planned" &&
          (e.entry_photos?.length ?? 0) > 0,
      )
      .slice()
      .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));

    const out: StripItem[] = [];
    for (const entry of confirmed) {
      const photos = entry.entry_photos ?? [];
      photos.forEach((p, idx) => {
        out.push({
          photoId: p.id,
          storagePath: p.storage_path,
          photoIndex: idx,
          photoTotal: photos.length,
          entry,
        });
      });
    }
    return out;
  }, [entries]);

  if (items.length === 0) return null;

  const activeEntry = selected?.entry ?? null;
  const activeCityName =
    activeEntry?.cities?.name ??
    (activeEntry?.city_id ? cityNameById?.get(activeEntry.city_id) : undefined) ??
    null;
  const activeDayLabel = activeEntry
    ? formatDayChipLabel(activeEntry.occurred_at.slice(0, 10), anchorStartDate)
    : null;
  const activeHeading =
    activeEntry?.title ||
    activeEntry?.place_name ||
    (activeEntry?.kind ? KIND_LABEL[activeEntry.kind] : "Captured Memory");

  return (
    <section
      aria-label="Captured trip photos"
      className={cn("mt-6 px-6 print:hidden", className)}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="eyebrow inline-flex items-center gap-1.5 text-[0.625rem]">
          <Camera className="size-3 text-accent" />
          Captured Moments · {items.length} {items.length === 1 ? "photo" : "photos"}
        </span>
        <span className="timecode text-[0.65rem] text-muted-foreground">
          Tap a photo for details
        </span>
      </div>

      <div className="flex gap-2.5 overflow-x-auto pb-2 pt-0.5">
        {items.map((item) => {
          const rating = item.entry.personal_rating;
          const label =
            item.entry.title ||
            item.entry.place_name ||
            item.entry.body ||
            "Travel photo";
          return (
            <button
              key={item.photoId}
              type="button"
              onClick={() => setSelected(item)}
              aria-label={`Inspect ${label}`}
              className="group relative h-20 w-20 shrink-0 overflow-hidden border border-rule bg-muted text-left transition duration-200 hover:-translate-y-0.5 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:h-24 sm:w-24"
            >
              <Photo
                path={item.storagePath}
                alt={label}
                className="h-full w-full transition-transform duration-300 group-hover:scale-105"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent px-1.5 pb-1 pt-4">
                <p className="truncate text-[0.6rem] font-medium leading-tight text-white">
                  {item.entry.title || item.entry.place_name || formatDayChipLabel(item.entry.occurred_at.slice(0, 10), anchorStartDate)}
                </p>
              </div>
              {rating != null && (
                <span className="pointer-events-none absolute right-1 top-1 bg-black/75 px-1.5 py-0.5 text-[0.58rem] font-semibold tabular-nums text-white backdrop-blur-xs">
                  {Number(rating).toFixed(1)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <Dialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent className="max-w-md overflow-hidden rounded-sm border-rule bg-paper p-0">
          {selected && activeEntry && (
            <div>
              <div className="relative aspect-[4/3] w-full border-b border-rule bg-muted">
                <Photo
                  path={selected.storagePath}
                  alt={activeHeading}
                  className="h-full w-full"
                />
                {selected.photoTotal > 1 && (
                  <span className="absolute bottom-2.5 right-2.5 bg-black/70 px-2 py-0.5 text-[0.65rem] tabular-nums text-white">
                    {selected.photoIndex + 1} / {selected.photoTotal}
                  </span>
                )}
              </div>

              <div className="p-5">
                <DialogHeader className="text-left">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="eyebrow text-accent">
                      {activeEntry.kind === "restaurant"
                        ? (activeEntry.cuisine_type ?? "Food & Drink")
                        : KIND_LABEL[activeEntry.kind]}
                    </span>
                    {activeCityName && (
                      <>
                        <span className="text-xs text-muted-foreground">·</span>
                        <span className="eyebrow">{activeCityName}</span>
                      </>
                    )}
                    {activeDayLabel && (
                      <>
                        <span className="text-xs text-muted-foreground">·</span>
                        <span className="timecode text-xs">
                          {activeDayLabel} · {fmtTime(activeEntry.occurred_at)}
                        </span>
                      </>
                    )}
                  </div>

                  <DialogTitle className="display mt-1.5 text-2xl font-normal leading-tight">
                    {activeHeading}
                  </DialogTitle>

                  <DialogDescription asChild>
                    <div className="mt-2 space-y-2.5">
                      {activeEntry.place_name &&
                        activeEntry.place_name !== activeEntry.title && (
                          <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                            {activeEntry.place_name}
                            {activeEntry.price_tier != null
                              ? ` · ${PRICE_LABEL[activeEntry.price_tier]}`
                              : ""}
                          </p>
                        )}

                      {(activeEntry.personal_rating != null ||
                        activeEntry.google_rating != null) && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {activeEntry.personal_rating != null && (
                            <span className="inline-flex items-center bg-accent px-2 py-0.5 text-xs font-semibold tabular-nums text-accent-foreground">
                              {Number(activeEntry.personal_rating).toFixed(1)}/10
                            </span>
                          )}
                          {activeEntry.google_rating != null && (
                            <span className="inline-flex items-center gap-1 border border-rule bg-background px-2 py-0.5 text-xs tabular-nums text-foreground">
                              <Star className="size-3 fill-amber-500 text-amber-500" />
                              {Number(activeEntry.google_rating).toFixed(1)} Google
                            </span>
                          )}
                        </div>
                      )}

                      {activeEntry.body ? (
                        <p className="text-sm leading-relaxed text-foreground">
                          “{activeEntry.body}”
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No written note added to this memory yet.
                        </p>
                      )}
                    </div>
                  </DialogDescription>
                </DialogHeader>

                <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-rule pt-4">
                  {onJumpToEntry && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = activeEntry;
                        setSelected(null);
                        onJumpToEntry(target);
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 border border-accent bg-accent/10 px-3.5 py-2.5 text-xs uppercase tracking-[0.14em] text-accent transition-colors hover:bg-accent hover:text-accent-foreground"
                    >
                      <ArrowDown className="size-3.5" />
                      <span>Highlight in Timeline</span>
                    </button>
                  )}
                  {!readOnly && (
                    <Link
                      to="/entry/$entryId"
                      params={{ entryId: activeEntry.id }}
                      onClick={() => setSelected(null)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 bg-primary px-3.5 py-2.5 text-xs uppercase tracking-[0.14em] text-primary-foreground"
                    >
                      <span>Open Full Entry</span>
                      <ArrowUpRight className="size-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
