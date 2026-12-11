import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Share2,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Photo } from "@/components/Photo";
import {
  buildPromotionalShareSnippet,
  buildShareChannelLinks,
  pickFirstTripPhotoPath,
} from "@/lib/share";
import {
  formatDestinationShareText,
  shouldSelectForPreset,
  type SharePreset as Preset,
} from "@/lib/tiers";
import { PRICE_LABEL, type Entry } from "@/lib/touri";
import { cn } from "@/lib/utils";

export { formatDestinationShareText, shouldSelectForPreset, type Preset };

export function ShareCityGuideDialog({
  open,
  onOpenChange,
  entries,
  initialCityId,
  tripTitle,
  shareUrl,
  coverPhotoPath,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: Entry[];
  initialCityId?: string | "all" | undefined;
  tripTitle?: string | null | undefined;
  shareUrl?: string | undefined;
  coverPhotoPath?: string | null | undefined;
}) {
  const cities = useMemo(() => {
    const map = new Map<string, { id: string; name: string; country: string | null }>();
    for (const e of entries) {
      if (e.cities && e.city_id) {
        map.set(e.city_id, {
          id: e.city_id,
          name: e.cities.name,
          country: e.cities.country ?? null,
        });
      }
    }
    return [...map.values()];
  }, [entries]);

  const [selectedCityId, setSelectedCityId] = useState<string>("");
  const [preset, setPreset] = useState<Preset>("8plus");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [includeFullList, setIncludeFullList] = useState(false);

  useEffect(() => {
    if (!open) return;
    const targetCity =
      initialCityId && initialCityId !== "all"
        ? initialCityId
        : (cities[0]?.id ?? "");
    setSelectedCityId(targetCity);
  }, [open, initialCityId, cities]);

  const cityEntries = useMemo(() => {
    const scoped = selectedCityId
      ? entries.filter((e) => e.city_id === selectedCityId)
      : entries;
    return scoped
      .filter(
        (e) =>
          (e.kind === "restaurant" || e.kind === "landmark") &&
          Boolean(e.title),
      )
      .slice()
      .sort((a, b) => (b.personal_rating ?? -1) - (a.personal_rating ?? -1));
  }, [entries, selectedCityId]);

  useEffect(() => {
    const matching = cityEntries
      .filter((e) => shouldSelectForPreset(e, preset))
      .map((e) => e.id);
    if (matching.length === 0 && preset === "8plus") {
      setSelectedIds(new Set(cityEntries.map((e) => e.id)));
    } else {
      setSelectedIds(new Set(matching));
    }
  }, [cityEntries, preset]);

  const activeCity = cities.find((c) => c.id === selectedCityId) ?? null;
  const chosenEntries = cityEntries.filter((e) => selectedIds.has(e.id));

  const guideName =
    tripTitle?.trim() ||
    (activeCity
      ? `${activeCity.name}${activeCity.country ? `, ${activeCity.country}` : ""}`
      : "Travel");

  const resolvedUrl = useMemo(() => {
    if (shareUrl) return shareUrl;
    if (typeof window === "undefined") return "https://touri.app";
    if (activeCity?.id) {
      return `${window.location.origin}/city/${activeCity.id}`;
    }
    return window.location.href;
  }, [shareUrl, activeCity?.id]);

  const resolvedCover = useMemo(
    () => coverPhotoPath ?? pickFirstTripPhotoPath(entries),
    [coverPhotoPath, entries],
  );

  const highlightTitles = useMemo(
    () =>
      chosenEntries
        .slice(0, 3)
        .map((e) => e.title ?? "")
        .filter(Boolean),
    [chosenEntries],
  );

  const promo = useMemo(
    () =>
      buildPromotionalShareSnippet({
        tripName: guideName,
        shareUrl: resolvedUrl,
        highlights: highlightTitles,
      }),
    [guideName, resolvedUrl, highlightTitles],
  );

  const composedMessage = useMemo(() => {
    if (!includeFullList || chosenEntries.length === 0) {
      return promo.fullMessage;
    }
    const listBlock = formatDestinationShareText({
      cityName: activeCity?.name ?? guideName,
      country: activeCity?.country ?? null,
      entries: chosenEntries,
    });
    return `${promo.teaserText}\n${resolvedUrl}\n\n${listBlock}`;
  }, [includeFullList, chosenEntries, promo, activeCity, guideName, resolvedUrl]);

  const channelLinks = useMemo(
    () =>
      buildShareChannelLinks({
        subject: promo.title,
        fullMessage: composedMessage,
      }),
    [promo.title, composedMessage],
  );

  function toggleEntry(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleNativeOrCopyShare(copyOnly = false) {
    if (!copyOnly && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: promo.title,
          text: includeFullList && chosenEntries.length > 0
            ? `${promo.teaserText}\n\n${formatDestinationShareText({
                cityName: activeCity?.name ?? guideName,
                country: activeCity?.country ?? null,
                entries: chosenEntries,
              })}`
            : promo.teaserText,
          url: resolvedUrl,
        });
        onOpenChange(false);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(composedMessage);
      toast.success("Invite snippet & link copied — paste it into any chat!");
      onOpenChange(false);
    } catch {
      toast.error("Could not copy share invite.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto rounded-sm border-rule bg-paper p-6">
        <DialogHeader className="text-left">
          <span className="eyebrow text-accent">Share Travel Guide</span>
          <DialogTitle className="display mt-1 text-3xl font-normal leading-tight">
            Share {guideName}
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Send a rich link preview and teaser snippet inviting friends to explore your itinerary on Touri.
          </DialogDescription>
        </DialogHeader>

        {/* Rich Open Graph Link Preview Card */}
        <div className="mt-2 overflow-hidden border border-rule bg-background">
          {resolvedCover ? (
            <Photo
              path={resolvedCover}
              alt={promo.ogTitle}
              className="aspect-[16/9] w-full border-b border-rule"
            />
          ) : (
            <div className="flex aspect-[16/6] w-full items-center justify-center border-b border-rule bg-muted/50">
              <span className="display text-3xl text-muted-foreground/45">Touri</span>
            </div>
          )}
          <div className="p-3.5">
            <p className="timecode truncate text-[0.62rem] uppercase tracking-[0.14em] text-accent">
              {resolvedUrl.replace(/^https?:\/\//, "")}
            </p>
            <p className="display mt-1 text-lg leading-snug text-foreground">
              {promo.ogTitle}
            </p>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
              {promo.ogDescription}
            </p>
          </div>
        </div>

        {/* Teaser Snippet Preview */}
        <div className="mt-3 border border-rule bg-background/60 p-3 text-xs leading-relaxed text-foreground">
          <span className="eyebrow mb-1 block text-[0.58rem] text-muted-foreground">
            Message Snippet
          </span>
          <p className="whitespace-pre-wrap">{promo.teaserText}</p>
          <p className="mt-1 truncate font-medium text-accent">{resolvedUrl}</p>
        </div>

        {/* Destination Picker when multiple destinations exist */}
        {cities.length > 1 && (
          <div className="mt-2">
            <span className="eyebrow block text-[0.62rem]">Highlight Destination</span>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {cities.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCityId(c.id)}
                  className={cn(
                    "border px-3 py-1 text-xs uppercase tracking-[0.12em]",
                    selectedCityId === c.id
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-rule text-muted-foreground hover:text-foreground",
                  )}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Curated Favorites Checklist (when restaurants or landmarks exist) */}
        {cityEntries.length > 0 && (
          <div className="mt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="eyebrow text-[0.62rem]">
                Featured Favorites ({chosenEntries.length})
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[0.68rem] text-muted-foreground hover:text-foreground">
                <input
                  type="checkbox"
                  checked={includeFullList}
                  onChange={(e) => setIncludeFullList(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Append full list in text</span>
              </label>
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {(
                [
                  { id: "9plus", label: "9.0+ Must-Visits" },
                  { id: "8plus", label: "8.0+ Recommended" },
                  { id: "all", label: "Select All" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  className={cn(
                    "border px-2.5 py-1 text-[0.64rem] uppercase tracking-[0.12em]",
                    preset === p.id
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-rule text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="mt-2.5 max-h-44 divide-y divide-rule overflow-y-auto border border-rule bg-background/50">
              {cityEntries.map((entry) => {
                const checked = selectedIds.has(entry.id);
                const isRestaurant = entry.kind === "restaurant";
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => toggleEntry(entry.id)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-paper"
                  >
                    <span
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center border",
                        checked
                          ? "border-accent bg-accent text-accent-foreground"
                          : "border-rule bg-paper",
                      )}
                    >
                      {checked && <Check className="size-3" strokeWidth={2.5} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {isRestaurant ? (
                          <UtensilsCrossed className="size-3 text-accent" />
                        ) : (
                          <MapPin className="size-3 text-accent" />
                        )}
                        <span className="display truncate text-base leading-tight">
                          {entry.title}
                        </span>
                      </div>
                      <p className="timecode mt-0.5 truncate text-[0.65rem] text-muted-foreground">
                        {[
                          isRestaurant ? (entry.cuisine_type ?? "Restaurant") : "Landmark",
                          isRestaurant && entry.price_tier ? PRICE_LABEL[entry.price_tier] : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    {entry.personal_rating != null && (
                      <span
                        className={cn(
                          "shrink-0 px-1.5 py-0.5 text-[0.68rem] font-semibold tabular-nums",
                          Number(entry.personal_rating) >= 8
                            ? "bg-accent text-accent-foreground"
                            : "border border-rule text-muted-foreground",
                        )}
                      >
                        {Number(entry.personal_rating).toFixed(1)}/10
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Direct Share Channels: Messages, WhatsApp, Email, Native Share, Copy */}
        <div className="mt-4 space-y-2.5">
          <div className="grid grid-cols-3 gap-2">
            <a
              href={channelLinks.smsHref}
              className="inline-flex items-center justify-center gap-1.5 border border-rule bg-background py-2.5 text-[0.68rem] uppercase tracking-[0.12em] text-foreground transition-colors hover:border-accent hover:text-accent"
            >
              <MessageSquare className="size-3.5 text-accent" />
              <span>Messages</span>
            </a>
            <a
              href={channelLinks.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 border border-rule bg-background py-2.5 text-[0.68rem] uppercase tracking-[0.12em] text-foreground transition-colors hover:border-accent hover:text-accent"
            >
              <MessageCircle className="size-3.5 text-accent" />
              <span>WhatsApp</span>
            </a>
            <a
              href={channelLinks.emailHref}
              className="inline-flex items-center justify-center gap-1.5 border border-rule bg-background py-2.5 text-[0.68rem] uppercase tracking-[0.12em] text-foreground transition-colors hover:border-accent hover:text-accent"
            >
              <Mail className="size-3.5 text-accent" />
              <span>Email</span>
            </a>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleNativeOrCopyShare(false)}
              className="inline-flex flex-1 items-center justify-center gap-2 bg-primary py-3 text-xs uppercase tracking-[0.16em] text-primary-foreground"
            >
              <Share2 className="size-3.5" />
              <span>Share Invite</span>
            </button>
            <button
              type="button"
              onClick={() => void handleNativeOrCopyShare(true)}
              className="inline-flex items-center justify-center gap-1.5 border border-rule px-4 py-3 text-xs uppercase tracking-[0.14em] text-foreground transition-colors hover:border-accent"
            >
              <Copy className="size-3.5" />
              <span>Copy</span>
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
