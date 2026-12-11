export type AlbumMode = "auto" | "feature" | "magazine" | "contact";
export type AlbumDensity = Exclude<AlbumMode, "auto">;

export const LONG_STORY_CHAR_THRESHOLD = 120;
export const HERO_RATING_THRESHOLD = 9;

/** Use the larger count so multi-photo memories also influence print density. */
export function albumDensity(mode: AlbumMode, entryCount: number, photoCount: number): AlbumDensity {
  if (mode !== "auto") return mode;
  const count = Math.max(entryCount, photoCount);
  if (count <= 5) return "feature";
  if (count <= 16) return "magazine";
  return "contact";
}

/**
 * Picks the overall trip base density automatically from photo/entry volume,
 * story richness, and trip pacing so preview, print PDF, and shared links
 * always use the best editorial layout without manual toggles.
 */
export function autoAlbumDensity(opts: {
  entryCount: number;
  photoCount: number;
  richStoryCount?: number | undefined;
  dayCount?: number | undefined;
}): AlbumDensity {
  const base = albumDensity("auto", opts.entryCount, opts.photoCount);
  if (base !== "contact") return base;

  const richStories = opts.richStoryCount ?? 0;
  const days = Math.max(1, opts.dayCount ?? 1);
  const avgPhotosPerDay = opts.photoCount / days;
  const storyRatio = opts.entryCount > 0 ? richStories / opts.entryCount : 0;

  // Story-heavy or unhurried multi-day journals stay in a 2-column magazine layout
  // up to 24 photos so detailed captions remain airy and legible.
  if (opts.photoCount <= 24 && (storyRatio >= 0.45 || avgPhotosPerDay <= 2.5)) {
    return "magazine";
  }

  return "contact";
}

/**
 * Adapts an individual day's column count within a trip so single-photo or
 * two-photo days never leave awkward empty columns in a 3-column trip.
 */
export function autoDayDensity(opts: {
  tripDensity: AlbumDensity;
  dayPhotoCount: number;
  dayRichStoryCount?: number | undefined;
}): AlbumDensity {
  const { tripDensity, dayPhotoCount } = opts;
  const richCount = opts.dayRichStoryCount ?? 0;

  if (dayPhotoCount <= 1) {
    return "feature";
  }
  if (dayPhotoCount === 2) {
    return tripDensity === "feature" ? "feature" : "magazine";
  }
  if (tripDensity === "contact" && dayPhotoCount <= 4 && richCount >= 1) {
    return "magazine";
  }
  return tripDensity;
}

/**
 * Promotes standout memories (rated 9.0+ or carrying a detailed written story)
 * to a 2-column hero plate inside dense 3-column contact days.
 */
export function shouldFeatureHeroPlate(opts: {
  dayDensity: AlbumDensity;
  dayPhotoCount: number;
  isPrimaryPhoto: boolean;
  personalRating: number | null | undefined;
  bodyLength: number;
}): boolean {
  if (opts.dayDensity !== "contact" || opts.dayPhotoCount < 4 || !opts.isPrimaryPhoto) {
    return false;
  }
  const highRated =
    opts.personalRating != null && Number(opts.personalRating) >= HERO_RATING_THRESHOLD;
  const richStory = opts.bodyLength >= LONG_STORY_CHAR_THRESHOLD;
  return highRated || richStory;
}
