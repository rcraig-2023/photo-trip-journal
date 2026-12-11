import type { Entry } from "./touri";

function parseUtcDayMs(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function computeTripDayNumber(
  dayYmd: string,
  anchorStartDate: string | null | undefined,
): number | null {
  if (!anchorStartDate || !/^\d{4}-\d{2}-\d{2}$/.test(dayYmd) || !/^\d{4}-\d{2}-\d{2}$/.test(anchorStartDate)) {
    return null;
  }
  const dayNum = Math.round((parseUtcDayMs(dayYmd) - parseUtcDayMs(anchorStartDate)) / 86_400_000) + 1;
  return dayNum >= 1 ? dayNum : null;
}

export function formatTimelineDayHeading(
  dayYmd: string,
  anchorStartDate: string | null | undefined,
): string {
  const calendarLabel = new Date(dayYmd + "T00:00:00").toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
  const dayNumber = computeTripDayNumber(dayYmd, anchorStartDate);
  if (dayNumber != null) {
    return `Day ${dayNumber} · ${calendarLabel}`;
  }
  return calendarLabel;
}

export function formatDayChipLabel(
  dayYmd: string,
  anchorStartDate: string | null | undefined,
): string {
  const dayNumber = computeTripDayNumber(dayYmd, anchorStartDate);
  if (dayNumber != null) {
    return `Day ${dayNumber}`;
  }
  return new Date(dayYmd + "T00:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export function pickFirstTripPhotoPath(entries: Entry[]): string | null {
  const sorted = entries
    .filter((e) => e.status !== "pending" && e.status !== "planned" && (e.entry_photos?.length ?? 0) > 0)
    .slice()
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  return sorted[0]?.entry_photos?.[0]?.storage_path ?? null;
}

export type PromotionalSharePayload = {
  title: string;
  teaserText: string;
  fullMessage: string;
  ogTitle: string;
  ogDescription: string;
  shareUrl: string;
};

export function buildPromotionalShareSnippet(opts: {
  tripName: string;
  shareUrl: string;
  highlights?: string[] | undefined;
}): PromotionalSharePayload {
  const cleanName = opts.tripName.trim() || "my travel";
  const topHighlights = (opts.highlights ?? [])
    .map((h) => h.trim())
    .filter(Boolean)
    .slice(0, 3);

  const highlightSentence =
    topHighlights.length > 0 ? ` Highlights include ${topHighlights.join(", ")}.` : "";

  const teaserText = `I curated my ${cleanName} guide on Touri with my favorite restaurants, landmarks, and photos.${highlightSentence} Explore my itinerary and start your own travel journal:`;
  const fullMessage = `${teaserText}\n${opts.shareUrl}`;

  return {
    title: `${cleanName} — Curated on Touri`,
    teaserText,
    fullMessage,
    ogTitle: `${cleanName} · Travel Guide & Photo Journal on Touri`,
    ogDescription: `I curated my ${cleanName} guide on Touri with my favorite restaurants, landmarks, and photos.${highlightSentence} Explore the itinerary and start your own travel journal.`,
    shareUrl: opts.shareUrl,
  };
}

export function buildShareChannelLinks(opts: {
  subject: string;
  fullMessage: string;
}): {
  smsHref: string;
  whatsappHref: string;
  emailHref: string;
} {
  const encodedBody = encodeURIComponent(opts.fullMessage);
  const encodedSubject = encodeURIComponent(opts.subject);
  return {
    smsHref: `sms:?&body=${encodedBody}`,
    whatsappHref: `https://wa.me/?text=${encodedBody}`,
    emailHref: `mailto:?subject=${encodedSubject}&body=${encodedBody}`,
  };
}
