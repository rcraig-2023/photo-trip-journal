-- Opt-in revocable shared trip / city / album links
CREATE TABLE IF NOT EXISTS public.trip_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_token text NOT NULL UNIQUE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trip_id uuid REFERENCES public.trips(id) ON DELETE CASCADE,
  city_id uuid REFERENCES public.cities(id) ON DELETE CASCADE,
  scope text NOT NULL DEFAULT 'city' CHECK (scope IN ('trip', 'city', 'album')),
  is_enabled boolean NOT NULL DEFAULT true,
  selected_entry_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  manifest_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_shares TO authenticated;
GRANT ALL ON public.trip_shares TO service_role;
ALTER TABLE public.trip_shares ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "owners manage trip_shares" ON public.trip_shares;
CREATE POLICY "owners manage trip_shares" ON public.trip_shares
  FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "authenticated read enabled trip_shares" ON public.trip_shares;
CREATE POLICY "authenticated read enabled trip_shares" ON public.trip_shares
  FOR SELECT TO authenticated
  USING (is_enabled = true);
