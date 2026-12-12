import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { useGuestState } from "@/lib/guestStore";
import { useSession } from "@/lib/session";
import { syncGuestToSupabase } from "@/lib/uploadQueue";

const POST_AUTH_REDIRECT_KEY = "touri_post_auth_redirect";

export function sanitizeInternalRedirect(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  return trimmed;
}

export const Route = createFileRoute("/auth")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { mode?: "in" | "up" | undefined; redirect?: string | undefined } => ({
    ...(search["mode"] === "in" || search["mode"] === "up"
      ? { mode: search["mode"] }
      : {}),
    ...(typeof search["redirect"] === "string" &&
    sanitizeInternalRedirect(search["redirect"])
      ? { redirect: sanitizeInternalRedirect(search["redirect"])! }
      : {}),
  }),
  head: () => ({
    meta: [
      { title: "Sign in — Touri travel diary" },
      {
        name: "description",
        content: "Sign in to Touri to keep your multi-city trips, photos and notes in one journal.",
      },
      { property: "og:title", content: "Sign in — Touri travel diary" },
      {
        property: "og:description",
        content: "Sign in to Touri to keep your multi-city trips, photos and notes in one journal.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const search = Route.useSearch();
  const guest = useGuestState();
  const hasGuestMemories = guest.photos.length > 0 || guest.entries.length > 0;
  const [mode, setMode] = useState<"in" | "up" | "code">(
    search.mode ?? (hasGuestMemories ? "up" : "in"),
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpInput, setOtpInput] = useState("");
  const [busy, setBusy] = useState(false);
  const { user } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const safeRedirect = sanitizeInternalRedirect(search.redirect);

  function goToDestination() {
    if (typeof window !== "undefined") {
      const stored = sanitizeInternalRedirect(
        window.sessionStorage.getItem(POST_AUTH_REDIRECT_KEY),
      );
      window.sessionStorage.removeItem(POST_AUTH_REDIRECT_KEY);
      const target = safeRedirect ?? stored;
      if (target) {
        window.location.replace(target);
        return;
      }
    }
    navigate({ to: "/" });
  }

  useEffect(() => {
    if (!user) return;
    const userId = user.id;
    let active = true;
    async function syncAndRedirect() {
      const synced = await syncGuestToSupabase(userId);
      if (synced > 0) {
        toast.success(
          `Synced ${synced} guest ${synced === 1 ? "memory" : "memories"} to your journal.`,
        );
        await qc.invalidateQueries();
      }
      if (active) goToDestination();
    }
    void syncAndRedirect();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, navigate, qc, safeRedirect]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "code") {
      if (!otpSent) {
        setBusy(true);
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: {
            emailRedirectTo: safeRedirect
              ? `${window.location.origin}${safeRedirect}`
              : window.location.origin,
          },
        });
        setBusy(false);
        if (error) {
          toast.error(error.message);
          return;
        }
        setOtpSent(true);
        toast.success("Check your email for your sign-in code or link.");
        return;
      }

      const raw = otpInput.trim();
      if (!raw) return;
      setBusy(true);
      try {
        if (raw.startsWith("http://") || raw.startsWith("https://")) {
          const parsed = new URL(raw);
          const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ""));
          const accessToken = hashParams.get("access_token");
          const refreshToken = hashParams.get("refresh_token");
          if (accessToken && refreshToken) {
            const { error } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (error) throw error;
            return;
          }
          const tokenHash =
            parsed.searchParams.get("token_hash") ?? parsed.searchParams.get("token");
          if (tokenHash) {
            const { error } = await supabase.auth.verifyOtp({
              token_hash: tokenHash,
              type: "magiclink",
            });
            if (error) throw error;
            return;
          }
        }

        const { error } = await supabase.auth.verifyOtp({
          email: email.trim(),
          token: raw,
          type: "email",
        });
        if (error) throw error;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not verify code.");
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    const fn =
      mode === "in"
        ? supabase.auth.signInWithPassword({ email, password })
        : supabase.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: safeRedirect
                ? `${window.location.origin}${safeRedirect}`
                : window.location.origin,
            },
          });
    const { error } = await fn;
    setBusy(false);
    if (error) toast.error(error.message);
    else if (mode === "up") toast.success("Account created — welcome to Touri.");
  }

  async function google() {
    const isLocalhost =
      window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (isLocalhost) {
      setMode("code");
      setOtpSent(false);
      toast.info(
        "Google OAuth runs on Lovable Cloud — enter your Google email below to sign in with a 1-time email code (or set a password in Settings).",
      );
      return;
    }

    if (safeRedirect) {
      try {
        window.sessionStorage.setItem(POST_AUTH_REDIRECT_KEY, safeRedirect);
      } catch {
        // Ignore sessionStorage errors
      }
    }

    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: window.location.origin,
    });
    if (result.error) {
      toast.error("Could not sign in with Google.");
      return;
    }
    if (result.redirected) return;
    goToDestination();
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-between px-6 py-12 lg:grid lg:grid-cols-12 lg:items-center lg:gap-14">
      <div className="lg:col-span-6">
        <div className="flex items-center justify-between">
          <span className="eyebrow">Touri</span>
          <Link to="/" className="eyebrow text-accent underline underline-offset-4">
            Try Guest Preview →
          </Link>
        </div>
        <h1 className="display mt-10 text-[3.4rem] lg:text-[4rem]">
          Your trip,
          <br />
          written down
          <br />
          as it happens.
        </h1>
        <p className="mt-5 max-w-md text-sm leading-relaxed text-muted-foreground">
          Photos from your phone, a few lines at dinner, the church you couldn't name. Touri keeps
          them in order, city by city.
        </p>

        {safeRedirect && (
          <div className="mt-6 border border-accent/40 bg-paper p-4">
            <span className="eyebrow flex items-center gap-1.5 text-accent">
              <Sparkles className="size-3.5" /> Shared Travel Journal Invite
            </span>
            <p className="mt-1 text-xs leading-relaxed text-foreground">
              Sign in or create a free account below — you will return right back to the shared trip so you can browse and save favorite places.
            </p>
          </div>
        )}

        {hasGuestMemories && (
          <div className="mt-6 border border-accent/40 bg-paper p-4">
            <span className="eyebrow flex items-center gap-1.5 text-accent">
              <Sparkles className="size-3.5" /> Ready to Save to Cloud
            </span>
            <p className="mt-1 text-xs leading-relaxed text-foreground">
              You have <strong>{guest.photos.length}</strong> local{" "}
              {guest.photos.length === 1 ? "photo" : "photos"} and{" "}
              <strong>{guest.entries.length}</strong>{" "}
              {guest.entries.length === 1 ? "memory" : "memories"} in your browser preview. Sign up
              or sign in below to save them permanently and run AI place recognition.
            </p>
          </div>
        )}
      </div>

      <form
        onSubmit={submit}
        className="mt-12 lg:col-span-6 lg:mt-0 lg:border lg:border-rule lg:bg-paper lg:p-8"
      >
        <label className="eyebrow block">Email</label>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (otpSent) setOtpSent(false);
          }}
          className="mt-2 w-full border-b border-rule bg-transparent pb-2 text-lg outline-none focus:border-accent"
          placeholder="you@example.com"
        />

        {mode !== "code" ? (
          <>
            <label className="eyebrow mt-8 block">Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-2 w-full border-b border-rule bg-transparent pb-2 text-lg outline-none focus:border-accent"
              placeholder="••••••••"
            />
          </>
        ) : (
          otpSent && (
            <>
              <label className="eyebrow mt-8 block">
                6-Digit Code (or paste sign-in link from email)
              </label>
              <input
                type="text"
                required
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value)}
                className="mt-2 w-full border-b border-rule bg-transparent pb-2 text-lg outline-none focus:border-accent"
                placeholder="123456 or https://..."
              />
              <p className="mt-2 text-xs text-muted-foreground">
                If your email contains a button/link instead of a 6-digit code, right-click the button → Copy Link Address and paste it above to sign in directly on localhost.
              </p>
            </>
          )
        )}

        <button
          disabled={busy}
          className="mt-10 w-full bg-primary py-4 text-sm uppercase tracking-[0.18em] text-primary-foreground disabled:opacity-50"
        >
          {mode === "code"
            ? otpSent
              ? "Verify & Sign in"
              : "Email me a sign-in code"
            : mode === "in"
              ? "Sign in"
              : "Create free account"}
        </button>
        <button
          type="button"
          onClick={google}
          className="mt-3 w-full border border-rule py-4 text-sm uppercase tracking-[0.18em]"
        >
          Continue with Google
        </button>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
          {mode !== "code" ? (
            <>
              <button
                type="button"
                onClick={() => setMode(mode === "in" ? "up" : "in")}
                className="underline underline-offset-4 hover:text-foreground"
              >
                {mode === "in" ? "No account yet? Create one" : "Already have an account? Sign in"}
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => {
                  setMode("code");
                  setOtpSent(false);
                }}
                className="underline underline-offset-4 hover:text-foreground"
              >
                Sign in with email code
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode("in");
                setOtpSent(false);
              }}
              className="underline underline-offset-4 hover:text-foreground"
            >
              Back to email & password sign-in
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
