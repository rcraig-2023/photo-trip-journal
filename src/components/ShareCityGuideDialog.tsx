import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Check,
  Copy,
  Globe,
  Link2Off,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  RefreshCw,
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
import { useSession } from "@/lib/session";
import {
  buildPromotionalShareSnippet,
  buildShareChannelLinks,
  pickFirstTripPhotoPath,
} from "@/lib/share";
import {
  buildSharedTripUrl,
  disableShareLink,
  getOwnerShareRecord,
  makeShareScopeKey,
  publishOrUpdateShareLink,
  type ShareScope,
  type StoredShareRecord,
} from "@/lib/sharedTrips";
import {
  formatDestinationShareText,
  shouldSelectForPreset,
  type SharePreset as Preset,
} from "@/lib/tiers";
import { PRICE_LABEL, type City, type Entry, type Trip } from "@/lib/touri";
import { cn } from "@/lib/utils";

export { formatDestinationShareText, shouldSelectForPreset, type Preset };

function setsEqual(a: Set<string>, b: string[]): boolean {
  if (a.size !== b.length) return false;
  for (const item of b) {
    if (!a.has(item)) return false;
  }
  return true;
}

export function ShareCityGuideDialog({
  open,
  onOpenChange,
  entries,
  initialCityId,
  tripTitle,
  shareUrl,
  coverPhotoPath,
  scope = "city",
  trip = null,
  cities: providedCities,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: Entry[];
  initialCityId?: string | "all" | undefined;
  tripTitle?: string | null | undefined;
  shareUrl?: string | undefined;
  coverPhotoPath?: string | null | undefined;
  scope?: ShareScope | undefined;
  trip?: Pick<Trip, "id" | "title" | "subtitle" | "start_date" | "end_date"> | null | undefined;
  cities?: City[] | undefined;
}) {
  const { user } = useSession();

  const derivedCities = useMemo<City[]>(() => {
    if (providedCities && providedCities.length > 0) return providedCities;
    const map = new Map<string, City>();
    let idx = 0;
    for (const e of entries) {
      if (e.cities && e.city_id && !map.has(e.city_id)) {
        map.set(e.city_id, {
          id: e.city_id,
          trip_id: e.trip_id ?? trip?.id ?? "",
          name: e.cities.name,
          country: e.cities.country ?? null,
          start_date: null,
          end_date: null,
          sort_order: idx++,
          lat: null,
          lng: null,
        });
      }
    }
    return [...map.values()];
  }, [providedCities, entries, trip?.id]);

  const [selectedCityId, setSelectedCityId] = useState<string>("");
  const [preset, setPreset] = useState<Preset>("8plus");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [includeFullList, setIncludeFullList] = useState(false);
  const [shareRecord, setShareRecord] = useState<StoredShareRecord | null>(null);
  const [busyLink, setBusyLink] = useState(false);

  const effectiveScope: ShareScope =
    scope === "city" && derivedCities.length === 0 ? "trip" : scope;

  useEffect(() => {
    if (!open) return;
    if (effectiveScope === "city") {
      const targetCity =
        initialCityId && initialCityId !== "all"
          ? initialCityId
          : (derivedCities[0]?.id ?? "");
      setSelectedCityId(targetCity);
    } else {
      setSelectedCityId(
        initialCityId && initialCityId !== "all" ? initialCityId : "",
      );
    }
  }, [open, effectiveScope, initialCityId, derivedCities]);

  const scopeKey = useMemo(
    () =>
      makeShareScopeKey({
        scope: effectiveScope,
        tripId: trip?.id ?? entries[0]?.trip_id ?? null,
        cityId: effectiveScope === "city" ? selectedCityId : null,
      }),
    [effectiveScope, trip?.id, entries, selectedCityId],
  );

  // Place candidates within the chosen scope (city vs. whole trip/album)
  const placeCandidates = useMemo(() => {
    const scoped =
      effectiveScope === "city" && selectedCityId
        ? entries.filter((e) => e.city_id === selectedCityId)
        : entries;
    return scoped
      .filter(
        (e) =>
          e.status === "confirmed" &&
          (e.kind === "restaurant" || e.kind === "landmark") &&
          Boolean(e.title),
      )
      .slice()
      .sort((a, b) => (b.personal_rating ?? -1) - (a.personal_rating ?? -1));
  }, [entries, effectiveScope, selectedCityId]);

  // Load saved share record for this scope when opened or scope changes
  useEffect(() => {
    if (!open) return;
    const rec = getOwnerShareRecord(
      user?.id,
      scopeKey,
      (user?.user_metadata as Record<string, unknown> | undefined) ?? null,
    );
    setShareRecord(rec);
    if (rec && rec.selectedPlaceIds.length > 0) {
      const validSaved = rec.selectedPlaceIds.filter((id) =>
        placeCandidates.some((p) => p.id === id),
      );
      if (validSaved.length > 0) {
        setSelectedIds(new Set(validSaved));
        return;
      }
    }
    const matching = placeCandidates
      .filter((e) => shouldSelectForPreset(e, preset))
      .map((e) => e.id);
    if (matching.length === 0 && preset === "8plus") {
      setSelectedIds(new Set(placeCandidates.map((e) => e.id)));
    } else {
      setSelectedIds(new Set(matching));
    }
  }, [open, user?.id, user?.user_metadata, scopeKey, placeCandidates, preset]);

  function applyPreset(nextPreset: Preset) {
    setPreset(nextPreset);
    const matching = placeCandidates
      .filter((e) => shouldSelectForPreset(e, nextPreset))
      .map((e) => e.id);
    if (matching.length === 0 && nextPreset === "8plus") {
      setSelectedIds(new Set(placeCandidates.map((e) => e.id)));
    } else {
      setSelectedIds(new Set(matching));
    }
  }

  const activeCity = derivedCities.find((c) => c.id === selectedCityId) ?? null;
  const chosenEntries = placeCandidates.filter((e) => selectedIds.has(e.id));

  const ownerDisplayName = useMemo(() => {
    const metaName =
      (user?.user_metadata?.["full_name"] as string | undefined) ||
      (user?.user_metadata?.["display_name"] as string | undefined) ||
      (user?.user_metadata?.["name"] as string | undefined);
    if (metaName?.trim()) return metaName.trim().split(" ")[0] ?? metaName.trim();
    if (user?.email) return user.email.split("@")[0] ?? "Traveler";
    return "Traveler";
  }, [user]);

  const guideName = useMemo(() => {
    if (effectiveScope === "city" && activeCity) {
      return `${activeCity.name}${activeCity.country ? `, ${activeCity.country}` : ""}`;
    }
    return (
      tripTitle?.trim() ||
      trip?.title?.trim() ||
      (activeCity
        ? `${activeCity.name}${activeCity.country ? `, ${activeCity.country}` : ""}`
        : "Travel")
    );
  }, [effectiveScope, activeCity, tripTitle, trip?.title]);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://touri.app";

  const activeSharedUrl = useMemo(() => {
    if (shareRecord?.enabled && shareRecord.accessKey) {
      return buildSharedTripUrl({
        origin,
        shareId: shareRecord.shareId,
        accessKey: shareRecord.accessKey,
        guideTitle: guideName,
        ownerDisplayName,
        scope: effectiveScope,
      });
    }
    return shareUrl ?? `${origin}/trip`;
  }, [shareRecord, origin, guideName, ownerDisplayName, effectiveScope, shareUrl]);

  const selectionDirty =
    Boolean(shareRecord?.enabled) &&
    !setsEqual(selectedIds, shareRecord?.selectedPlaceIds ?? []);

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
        shareUrl: activeSharedUrl,
        highlights: highlightTitles,
      }),
    [guideName, activeSharedUrl, highlightTitles],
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
    return `${promo.teaserText}\n${activeSharedUrl}\n\n${listBlock}`;
  }, [includeFullList, chosenEntries, promo, activeCity, guideName, activeSharedUrl]);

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

  async function ensureEnabledAndSynced(): Promise<string | null> {
    if (!user) return null;
    if (shareRecord?.enabled && !selectionDirty) {
      return buildSharedTripUrl({
        origin,
        shareId: shareRecord.shareId,
        accessKey: shareRecord.accessKey,
        guideTitle: guideName,
        ownerDisplayName,
        scope: effectiveScope,
      });
    }
    setBusyLink(true);
    try {
      const rec = await publishOrUpdateShareLink({
        userId: user.id,
        ownerDisplayName,
        scope: effectiveScope,
        trip: trip ?? (entries[0]?.trip_id ? { id: entries[0].trip_id, title: guideName, subtitle: null, start_date: null, end_date: null } : null),
        cities: derivedCities,
        entries,
        selectedCityId: effectiveScope === "city" ? selectedCityId : null,
        selectedPlaceIds: selectedIds,
        guideTitle: guideName,
        existingRecord: shareRecord,
      });
      setShareRecord(rec);
      return buildSharedTripUrl({
        origin,
        shareId: rec.shareId,
        accessKey: rec.accessKey,
        guideTitle: guideName,
        ownerDisplayName,
        scope: effectiveScope,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not enable share link.");
      return null;
    } finally {
      setBusyLink(false);
    }
  }

  async function handleEnableOrSyncClick() {
    const wasEnabled = Boolean(shareRecord?.enabled);
    const url = await ensureEnabledAndSynced();
    if (url) {
      toast.success(
        wasEnabled
          ? "Updated shared guide selections."
          : "Sharing link enabled — recipients sign in free to view & save places.",
      );
    }
  }

  async function handleDisableClick() {
    if (!user || !shareRecord?.enabled || busyLink) return;
    setBusyLink(true);
    try {
      const disabled = await disableShareLink({ userId: user.id, record: shareRecord });
      setShareRecord(disabled);
      toast.success("Share link disabled — this journal is private again.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not disable share link.");
    } finally {
      setBusyLink(false);
    }
  }

  async function handleNativeOrCopyShare(copyOnly = false) {
    let liveUrl = activeSharedUrl;
    if (user) {
      const synced = await ensureEnabledAndSynced();
      if (!synced) return;
      liveUrl = synced;
    }

    const latestPromo = buildPromotionalShareSnippet({
      tripName: guideName,
      shareUrl: liveUrl,
      highlights: highlightTitles,
    });
    const latestFull =
      includeFullList && chosenEntries.length > 0
        ? `${latestPromo.teaserText}\n${liveUrl}\n\n${formatDestinationShareText({
            cityName: activeCity?.name ?? guideName,
            country: activeCity?.country ?? null,
            entries: chosenEntries,
          })}`
        : latestPromo.fullMessage;

    if (!copyOnly && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: latestPromo.title,
          text:
            includeFullList && chosenEntries.length > 0
              ? `${latestPromo.teaserText}\n\n${formatDestinationShareText({
                  cityName: activeCity?.name ?? guideName,
                  country: activeCity?.country ?? null,
                  entries: chosenEntries,
                })}`
              : latestPromo.teaserText,
          url: liveUrl,
        });
        onOpenChange(false);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(latestFull);
      toast.success(
        user
          ? "Share link & invite copied — recipients can sign in free to view and save your places!"
          : "Recommendations copied to clipboard.",
      );
      onOpenChange(false);
    } catch {
      toast.error("Could not copy share invite.");
    }
  }

  const isLinkActive = Boolean(user && shareRecord?.enabled);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto rounded-sm border-rule bg-paper p-6">
        <DialogHeader className="text-left">
          <span className="eyebrow text-accent">
            {effectiveScope === "album"
              ? "Share Digital Album"
              : effectiveScope === "trip"
                ? "Share Trip Journal"
                : "Share Destination Guide"}
          </span>
          <DialogTitle className="display mt-1 text-3xl font-normal leading-tight">
            Share {guideName}
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Trips are private until shared. Friends sign in free to read your timeline and save favorite places to their own Saved Ideas.
          </DialogDescription>
        </DialogHeader>

        {/* Opt-In Link Permission Control */}
        {!user ? (
          <div className="mt-2 border border-accent/40 bg-background p-3.5 text-xs leading-relaxed">
            <p className="font-medium text-foreground">
              Sign in free to create a live shareable journal link
            </p>
            <p className="mt-0.5 text-muted-foreground">
              Guest preview keeps photos on this browser only. Create a free account so friends can open your journal and save places.
            </p>
            <Link
              to="/auth"
              search={{ mode: "up" }}
              onClick={() => onOpenChange(false)}
              className="mt-2.5 inline-block bg-primary px-3.5 py-2 text-[0.66rem] uppercase tracking-[0.15em] text-primary-foreground"
            >
              Create Free Account →
            </Link>
          </div>
        ) : (
          <div
            className={cn(
              "mt-2 flex flex-wrap items-center justify-between gap-3 border p-3.5",
              isLinkActive
                ? "border-accent/50 bg-accent/5"
                : "border-rule bg-background",
            )}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                {isLinkActive ? (
                  <Globe className="size-3.5 shrink-0 text-accent" />
                ) : (
                  <Lock className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="text-xs font-medium text-foreground">
                  {isLinkActive
                    ? "Sharing Link Active (Account required)"
                    : "Private · Sharing Link Off"}
                </span>
              </div>
              <p className="mt-0.5 text-[0.68rem] leading-snug text-muted-foreground">
                {isLinkActive
                  ? "Anyone with this link can sign in to view and save your checked places."
                  : "Enable a revocable link when you are ready to share."}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {!isLinkActive ? (
                <button
                  type="button"
                  disabled={busyLink}
                  onClick={() => void handleEnableOrSyncClick()}
                  className="inline-flex items-center gap-1.5 bg-accent px-3 py-2 text-[0.66rem] font-medium uppercase tracking-[0.14em] text-accent-foreground disabled:opacity-50"
                >
                  {busyLink && <Loader2 className="size-3 animate-spin" />}
                  <span>Enable Link</span>
                </button>
              ) : (
                <>
                  {selectionDirty && (
                    <button
                      type="button"
                      disabled={busyLink}
                      onClick={() => void handleEnableOrSyncClick()}
                      className="inline-flex items-center gap-1 border border-accent bg-accent/10 px-2.5 py-1.5 text-[0.64rem] uppercase tracking-[0.12em] text-accent disabled:opacity-50"
                    >
                      {busyLink ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <RefreshCw className="size-3" />
                      )}
                      <span>Update</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyLink}
                    onClick={() => void handleDisableClick()}
                    className="inline-flex items-center gap-1 border border-rule bg-paper px-2.5 py-1.5 text-[0.64rem] uppercase tracking-[0.12em] text-muted-foreground transition-colors hover:border-destructive hover:text-destructive disabled:opacity-50"
                  >
                    <Link2Off className="size-3" />
                    <span>Disable</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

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
              {isLinkActive ? `${origin.replace(/^https?:\/\//, "")}/shared/${shareRecord?.shareId}` : "touri · private preview"}
            </p>
            <p className="display mt-1 text-lg leading-snug text-foreground">
              {promo.ogTitle}
            </p>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
              {promo.ogDescription}
            </p>
          </div>
        </div>

        {/* Destination Picker when sharing a single city from multi-city context */}
        {effectiveScope === "city" && derivedCities.length > 1 && (
          <div className="mt-2">
            <span className="eyebrow block text-[0.62rem]">Destination Scope</span>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {derivedCities.map((c) => (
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

        {/* Curated Favorites Checklist (shared page respects these exact selections!) */}
        {placeCandidates.length > 0 && (
          <div className="mt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="eyebrow text-[0.62rem]">
                Places Included on Shared Page ({chosenEntries.length}/{placeCandidates.length})
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[0.68rem] text-muted-foreground hover:text-foreground">
                <input
                  type="checkbox"
                  checked={includeFullList}
                  onChange={(e) => setIncludeFullList(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                <span>Append text list</span>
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
                  onClick={() => applyPreset(p.id)}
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
              {placeCandidates.map((entry) => {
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
                          entry.cities?.name,
                          isRestaurant ? (entry.cuisine_type ?? "Food & Drink") : "Sight & Culture",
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
          {isLinkActive && !selectionDirty && (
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
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={busyLink}
              onClick={() => void handleNativeOrCopyShare(false)}
              className="inline-flex flex-1 items-center justify-center gap-2 bg-primary py-3 text-xs uppercase tracking-[0.16em] text-primary-foreground disabled:opacity-50"
            >
              {busyLink ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Share2 className="size-3.5" />
              )}
              <span>
                {user && !isLinkActive ? "Enable & Share Invite" : "Share Invite"}
              </span>
            </button>
            <button
              type="button"
              disabled={busyLink}
              onClick={() => void handleNativeOrCopyShare(true)}
              className="inline-flex items-center justify-center gap-1.5 border border-rule px-4 py-3 text-xs uppercase tracking-[0.14em] text-foreground transition-colors hover:border-accent disabled:opacity-50"
            >
              <Copy className="size-3.5" />
              <span>{user && !isLinkActive ? "Enable & Copy" : "Copy"}</span>
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
