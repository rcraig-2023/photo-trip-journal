import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Lock, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { PricingComparisonTable } from "@/components/PricingComparisonTable";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TIER_LIMITS, useTierAccess, type AccessTier } from "@/lib/tiers";

export function UpgradeDialog({
  open,
  onOpenChange,
  tripId,
  tripTitle,
  reason,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId?: string | null | undefined;
  tripTitle?: string | null | undefined;
  reason?: string | null | undefined;
}) {
  const access = useTierAccess(tripId);
  const navigate = useNavigate();
  const [selectedPlan, setSelectedPlan] = useState<"trip_pass" | "pro">("pro");
  const [busy, setBusy] = useState(false);

  async function handlePlanAction(targetTier: AccessTier) {
    if (targetTier === "guest") return;

    if (!access.isAuthenticated) {
      if (targetTier !== "free") {
        toast.info("Create your free account first to unlock this plan.");
      }
      onOpenChange(false);
      navigate({ to: "/auth" });
      return;
    }

    if (targetTier === "free") return;

    setSelectedPlan(targetTier);
    if (!access.isCreator) {
      toast.info(
        targetTier === "pro"
          ? "Yearly Plan ($29/yr) checkout is coming soon!"
          : "Single Trip Pass ($9) checkout is coming soon!",
      );
      return;
    }

    setBusy(true);
    try {
      await access.updatePlan(targetTier, tripId);
      toast.success(
        targetTier === "pro"
          ? "Creator Preview: Yearly Plan unlocked ($0)"
          : `Creator Preview: Single Trip Pass unlocked for ${tripTitle ?? "this trip"} ($0)!`,
      );
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-4xl overflow-y-auto rounded-sm border-rule bg-paper p-5 sm:p-6">
        <DialogHeader className="text-left">
          <span className="eyebrow flex items-center gap-1.5 text-accent">
            {access.isAuthenticated ? (
              <>
                <Lock className="size-3.5" /> Touri Membership & Plans
              </>
            ) : (
              <>
                <Sparkles className="size-3.5" /> Guest Preview · {access.photosUsed}/
                {TIER_LIMITS.guest.maxPhotos} Local Photos
              </>
            )}
          </span>
          <DialogTitle className="display mt-2 text-3xl font-normal leading-tight">
            {access.isAuthenticated
              ? "Compare plans and unlock your journal"
              : "Save your journal to the cloud"}
          </DialogTitle>
          <DialogDescription className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {reason ??
              (access.isAuthenticated
                ? "Compare all four Touri tiers side-by-side — from Guest preview to unlimited trips and exports with the Yearly Plan."
                : "Your memories are currently stored only in this browser tab. Create a free account or upgrade anytime to unlock AI parsing, cloud sync, and album exports.")}
          </DialogDescription>
        </DialogHeader>

        {/* Current Usage Summary */}
        <div className="mt-2 grid grid-cols-2 gap-3 border border-rule bg-background/60 px-3.5 py-2.5 text-xs">
          <div>
            <span className="eyebrow block text-[0.6rem]">
              {access.isAuthenticated ? "Cloud Photos" : "Local Browser Photos"}
            </span>
            <span className="timecode mt-0.5 block text-foreground">
              {access.photosUsed} / {access.limits.maxPhotos} used
            </span>
          </div>
          <div>
            <span className="eyebrow block text-[0.6rem]">AI Place Scans</span>
            <span className="timecode mt-0.5 block text-foreground">
              {access.aiScansUsed} / {access.limits.maxAiScans} used
            </span>
          </div>
        </div>

        {/* Vertical 4-Tier Comparison Table */}
        <div className="mt-3">
          <PricingComparisonTable
            currentTier={access.tier}
            selectedTier={access.isAuthenticated ? selectedPlan : undefined}
            onSelectTier={access.isAuthenticated ? setSelectedPlan : undefined}
            isAuthenticated={access.isAuthenticated}
            busy={busy}
            tripTitle={tripTitle}
            onAction={handlePlanAction}
          />
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[0.7rem] text-muted-foreground">
            {access.isCreator
              ? "Creator account ($0) · Instant tier switching is also available in Settings."
              : !access.isAuthenticated
                ? "Your guest photos automatically transfer to your cloud account on sign-up."
                : "One-time Single Trip Pass or annual Yearly Plan · Cancel anytime."}
          </p>
          {!access.isAuthenticated && (
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="shrink-0 text-xs uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground"
            >
              Keep browsing guest preview
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
