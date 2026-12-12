import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  extractValidatedShareObjectPath,
  type SharedTripManifest,
} from "./sharedTrips";

const LoadShareInput = z.object({
  shareId: z.string().min(6).max(32),
  accessKey: z.string().min(20).max(2048),
});

export type LoadSharedTripResult =
  | { status: "ok"; manifest: SharedTripManifest }
  | { status: "disabled" }
  | { status: "invalid" };

/**
 * Server-enforced shared trip loader:
 * 1. Requires a valid signed-in Supabase user session via requireSupabaseAuth.
 * 2. Validates the signed capability token points strictly to `memories/<owner>/shares/<shareId>.json`.
 * 3. Fetches the manifest (returning `disabled` immediately if the owner revoked/deleted the link).
 */
export const loadSharedTrip = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => LoadShareInput.parse(d))
  .handler(async ({ data }): Promise<LoadSharedTripResult> => {
    const SUPABASE_URL = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"];
    if (!SUPABASE_URL) {
      throw new Error("Missing SUPABASE_URL");
    }

    const objectPath = extractValidatedShareObjectPath(data.shareId, data.accessKey);
    if (!objectPath) {
      return { status: "invalid" };
    }

    const signedObjectUrl = `${SUPABASE_URL.replace(/\/$/, "")}/storage/v1/object/sign/${objectPath}?token=${encodeURIComponent(data.accessKey)}&t=${Date.now()}`;
    const res = await fetch(signedObjectUrl, {
      method: "GET",
      headers: { "Cache-Control": "no-cache" },
    });

    if (!res.ok) {
      // 400 or 404 from Supabase Storage means the owner deleted/disabled the share manifest or it expired
      return { status: "disabled" };
    }

    try {
      const manifest = (await res.json()) as SharedTripManifest;
      if (!manifest || manifest.version !== 1 || manifest.shareId !== data.shareId) {
        return { status: "invalid" };
      }
      return { status: "ok", manifest };
    } catch {
      return { status: "invalid" };
    }
  });
