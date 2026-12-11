import { Link } from "@tanstack/react-router";
import { MapPin, UtensilsCrossed } from "lucide-react";
import { Photo } from "@/components/Photo";
import { PRICE_LABEL, fmtReviewCount, fmtTime, type Entry } from "@/lib/touri";

export function RankedPlaceCard({ entry }: { entry: Entry }) {
  const photo = entry.entry_photos?.[0];
  const isRestaurant = entry.kind === "restaurant";
  const metadata = [
    isRestaurant ? entry.cuisine_type : "Landmark",
    isRestaurant && entry.price_tier ? PRICE_LABEL[entry.price_tier] : null,
    entry.place_name && entry.place_name !== entry.title ? entry.place_name : null,
  ].filter(Boolean);

  return (
    <Link
      to="/entry/$entryId"
      params={{ entryId: entry.id }}
      className="group block overflow-hidden border border-rule bg-paper transition-colors hover:border-accent md:flex md:items-stretch"
    >
      {photo && (
        <Photo
          path={photo.storage_path}
          alt={entry.title ?? (isRestaurant ? "Restaurant" : "Landmark")}
          className="aspect-[16/9] w-full md:aspect-auto md:min-h-[13.5rem] md:w-72 md:shrink-0 md:border-r md:border-rule lg:w-80"
        />
      )}

      <div className="relative flex min-w-0 flex-1 flex-col p-5">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <span className="eyebrow inline-flex items-center gap-1.5">
              {isRestaurant ? <UtensilsCrossed size={12} /> : <MapPin size={12} />}
              {isRestaurant ? "Restaurant" : "Landmark"}
            </span>
            <h3 className="display mt-2 text-[1.9rem] leading-tight">
              {entry.title ?? (isRestaurant ? "Untitled restaurant" : "Untitled landmark")}
            </h3>
          </div>

          {(entry.personal_rating != null || entry.google_rating != null) && (
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              {entry.personal_rating != null && (
                <span className="bg-accent px-3 py-2 text-sm font-semibold tabular-nums text-accent-foreground">
                  {Number(entry.personal_rating).toFixed(1)}/10
                </span>
              )}
              {entry.google_rating != null && (
                <span
                  className="timecode border border-rule px-2 py-1 text-xs tabular-nums text-foreground"
                  title="Google rating"
                >
                  ★ {Number(entry.google_rating).toFixed(1)}
                  {entry.google_review_count ? ` (${fmtReviewCount(entry.google_review_count)})` : ""}
                  <span className="ml-1 text-muted-foreground">Google</span>
                </span>
              )}
            </div>
          )}
        </div>

        {!!metadata.length && (
          <p className="eyebrow mt-3 text-foreground">{metadata.join(" · ")}</p>
        )}

        {entry.body && (
          <p className="mt-4 line-clamp-3 border-t border-rule pt-4 text-sm leading-relaxed text-muted-foreground">
            {entry.body}
          </p>
        )}

        <span className="timecode mt-auto pt-4 block">{fmtTime(entry.occurred_at)}</span>
      </div>
    </Link>
  );
}
