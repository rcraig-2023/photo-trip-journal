import { fetchGoogleRatings } from "@/lib/ai.functions";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { Require } from "@/components/Require";
import { addGuestEntry } from "@/lib/guestStore";
import { useActiveTrip, useCities, useCity, type Kind } from "@/lib/touri";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/add/$kind")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    city?: string | undefined;
    cityId?: string | undefined;
    returnTo?: string | undefined;
  } => ({
    ...(typeof search["city"] === "string" ? { city: search["city"] } : {}),
    ...(typeof search["cityId"] === "string" ? { cityId: search["cityId"] } : {}),
    ...(typeof search["returnTo"] === "string" ? { returnTo: search["returnTo"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "New entry — Touri" },
      { name: "description", content: "Write a note or log a landmark or restaurant." },
      { property: "og:title", content: "New entry — Touri" },
      { property: "og:description", content: "Write a note or log a landmark or restaurant." },
    ],
  }),
  component: () => (
    <Require>
      <AppShell>
        <AddEntry />
      </AppShell>
    </Require>
  ),
});

const COPY: Record<string, { heading: string; titlePh: string; bodyPh: string }> = {
  jot: { heading: "A note", titlePh: "", bodyPh: "Walked along the Thames…" },
  landmark: { heading: "Sight & Culture", titlePh: "Tower Bridge, Phillips…", bodyPh: "What it felt like…" },
  restaurant: { heading: "Food & Drink", titlePh: "Canyon Coffee, Dishoom…", bodyPh: "What you had…" },
};

const QUICK_SPOT_TYPES = ["Restaurant", "Café", "Bakery", "Bar", "Dessert"] as const;

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function toLocalInput(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function nowLocal() {
  return toLocalInput(new Date());
}

function AddEntry() {
  const { kind } = Route.useParams();
  const { city: cityParam, cityId: cityIdParam, returnTo } = Route.useSearch();
  const initialCityId = cityIdParam ?? cityParam ?? null;
  const k: Kind = kind === "landmark" || kind === "restaurant" ? kind : "jot";
  const copy = COPY[k]!;
  const { trip } = useActiveTrip();
  const cities = useCities(trip?.id);
  const [cityId, setCityId] = useState<string | null>(initialCityId);

  useEffect(() => {
    if (initialCityId) setCityId(initialCityId);
  }, [initialCityId]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [when, setWhen] = useState(nowLocal);
  const [cuisine, setCuisine] = useState("");
  const [priceTier, setPriceTier] = useState<number | null>(null);
  const [rating, setRating] = useState(7);
  const [rated, setRated] = useState(false);
  const [busy, setBusy] = useState(false);
  const touchedWhen = useRef(false);
  const navigate = useNavigate();
  const router = useRouter();
  const qc = useQueryClient();

  const returnCityId = initialCityId ?? returnTo?.match(/^\/city\/([^/#?]+)/)?.[1] ?? null;
  const fallbackReturnCity = useCity(returnCityId ?? undefined);
  const returnCityName =
    (returnCityId ? cities.data?.find((c) => c.id === returnCityId)?.name : null) ??
    fallbackReturnCity.data?.name ??
    null;

  function handleBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.history.back();
    } else {
      navigate({ to: "/" });
    }
  }

  const chosenCity = cityId ?? cities.data?.[0]?.id ?? null;
  const city = cities.data?.find((c) => c.id === chosenCity) ?? null;

  // While reading a city chapter, start the clock at that chapter's first day.
  useEffect(() => {
    if (touchedWhen.current) return;
    if (city?.start_date) setWhen(`${city.start_date}T12:00`);
    else setWhen(nowLocal());
  }, [city?.start_date]);

  function navigateAfterSave(savedId: string) {
    const hash = `entry-${savedId}`;
    const returnCityMatch = returnTo?.match(/^\/city\/([^/#?]+)/)?.[1];
    const targetCityId = chosenCity ?? returnCityMatch ?? null;
    if (targetCityId) {
      navigate({
        to: "/city/$cityId",
        params: { cityId: targetCityId },
        hash,
      });
    } else if (returnTo) {
      navigate({ to: returnTo, hash });
    } else {
      navigate({ to: "/" });
    }
  }

  async function save() {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id ?? null;
    setBusy(true);
    const occurred = when ? new Date(when) : new Date();
    const occurredIso = (isNaN(occurred.getTime()) ? new Date() : occurred).toISOString();

    if (!uid) {
      const guestEntry = addGuestEntry({
        trip_id: trip?.id ?? null,
        city_id: chosenCity,
        kind: k,
        title: title.trim() || null,
        body: body.trim() || null,
        status: "confirmed",
        occurred_at: occurredIso,
        ...(k === "restaurant"
          ? {
              cuisine_type: cuisine.trim() || null,
              price_tier: priceTier,
              personal_rating: rated ? rating : null,
            }
          : k === "landmark"
            ? {
                personal_rating: rated ? rating : null,
              }
            : {}),
      });
      setBusy(false);
      await qc.invalidateQueries();
      navigateAfterSave(guestEntry.id);
      return;
    }

    const { data: saved, error } = await supabase.from("entries").insert({
      user_id: uid,
      trip_id: trip?.id ?? null,
      city_id: chosenCity,
      kind: k,
      title: title.trim() || null,
      body: body.trim() || null,
      status: "confirmed",
      occurred_at: occurredIso,
      ...(k === "restaurant"
        ? {
            cuisine_type: cuisine.trim() || null,
            price_tier: priceTier,
            personal_rating: rated ? rating : null,
          }
        : k === "landmark"
          ? {
              personal_rating: rated ? rating : null,
            }
          : {}),
    }).select("id").single();
    setBusy(false);
    if (!error && saved && k === "restaurant")
      void fetchGoogleRatings({ data: { entryIds: [saved.id] } })
        .then(() => qc.invalidateQueries())
        .catch(() => {});
    if (error || !saved) {
      toast.error(error?.message ?? "Could not save entry.");
      return;
    }
    await qc.invalidateQueries();
    navigateAfterSave(saved.id);
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-6 pt-10 pb-6">
      <div className="mb-6">
        {returnCityId ? (
          <Link
            to="/city/$cityId"
            params={{ cityId: returnCityId }}
            className="eyebrow inline-flex items-center gap-1.5 hover:text-accent"
          >
            {returnCityName ? `← Back to ${returnCityName}` : "← Back"}
          </Link>
        ) : returnTo ? (
          <Link
            to={returnTo}
            className="eyebrow inline-flex items-center gap-1.5 hover:text-accent"
          >
            ← Back
          </Link>
        ) : (
          <button
            type="button"
            onClick={handleBack}
            className="eyebrow inline-flex items-center gap-1.5 hover:text-accent"
          >
            ← Back
          </button>
        )}
      </div>
      <span className="eyebrow block">{copy.heading}</span>
      {k !== "jot" && (
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={copy.titlePh}
          className="display mt-5 w-full bg-transparent text-[2.6rem] outline-none placeholder:text-muted-foreground/40"
        />
      )}
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={7}
        placeholder={copy.bodyPh}
        className={cn(
          "mt-6 w-full resize-none bg-transparent outline-none",
          k === "jot"
            ? "font-[var(--font-display)] text-2xl leading-snug placeholder:text-muted-foreground/40"
            : "text-[1.05rem] leading-relaxed",
        )}
      />

      <h2 className="eyebrow mt-8">When</h2>
      <input
        type="datetime-local"
        value={when}
        onChange={(e) => {
          touchedWhen.current = true;
          setWhen(e.target.value);
        }}
        className="mt-2 w-full border-b border-rule bg-transparent pb-2 outline-none"
      />

      {k === "restaurant" && (
        <>
          <h2 className="eyebrow mt-8">Spot Type or Cuisine</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {QUICK_SPOT_TYPES.map((t) => {
              const active = cuisine.trim().toLowerCase() === t.toLowerCase();
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setCuisine(active ? "" : t)}
                  className={cn(
                    "border px-3 py-1.5 text-xs uppercase tracking-[0.12em] transition-colors",
                    active
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-rule text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t}
                </button>
              );
            })}
          </div>
          <input
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            placeholder="Café, bakery, Sicilian, ramen, bar…"
            className="mt-3 w-full border-b border-rule bg-transparent pb-2 outline-none placeholder:text-muted-foreground/40"
          />

          <h2 className="eyebrow mt-8">Price</h2>
          <div className="mt-3 flex gap-2">
            {[1, 2, 3, 4].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setPriceTier(priceTier === t ? null : t)}
                className={cn(
                  "border border-rule px-4 py-2 text-sm tracking-[0.08em]",
                  priceTier === t && "border-accent text-accent",
                )}
              >
                {"$".repeat(t)}
              </button>
            ))}
          </div>
        </>
      )}

      {(k === "restaurant" || k === "landmark") && (
        <>
          <div className="mt-8 flex items-baseline justify-between">
            <h2 className="eyebrow">Rating</h2>
            <span className="display text-2xl">
              {rated ? rating.toFixed(1) : "—"}
              <span className="text-sm text-muted-foreground">/10</span>
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={10}
            step={0.5}
            value={rating}
            onChange={(e) => {
              setRated(true);
              setRating(Number(e.target.value));
            }}
            className="mt-3 w-full accent-[var(--color-accent,currentColor)]"
          />
        </>
      )}

      <h2 className="eyebrow mt-8">City</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {cities.data?.map((c) => (
          <button
            key={c.id}
            onClick={() => setCityId(c.id)}
            className={cn(
              "border border-rule px-4 py-2 text-sm",
              chosenCity === c.id && "border-accent text-accent",
            )}
          >
            {c.name}
          </button>
        ))}
      </div>

      <button
        onClick={save}
        disabled={busy || (!body.trim() && !title.trim())}
        className="mt-10 w-full bg-primary py-4 text-xs uppercase tracking-[0.18em] text-primary-foreground disabled:opacity-40"
      >
        Add to Trip
      </button>
    </div>
  );
}
