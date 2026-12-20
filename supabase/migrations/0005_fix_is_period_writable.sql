-- Fix is_period_writable() to match MEMBERSHIP_DESIGN.md Rev 2.4 acceptance criteria
-- Reference date: 2026-12-13 Asia/Jakarta
-- Rules:
--   Free/Expired: current calendar year only
--   Starter (active): current calendar year UNION last 6 rolling calendar months
--   Pro/Grandfathered: all periods (month 0-11 only)

CREATE OR REPLACE FUNCTION public.is_period_writable(p_tier text, p_year int, p_month int)
RETURNS boolean
LANGUAGE sql
STABLE AS $$
  SELECT CASE
    -- Validasi rentang bulan 0-11
    WHEN p_month < 0 OR p_month > 11 THEN false
    -- Pro & Grandfathered: semua periode
    WHEN p_tier = 'pro' THEN true
    -- Starter aktif: tahun berjalan UNION 6 bulan bergulir (inklusif current month)
    WHEN p_tier = 'starter' THEN
      p_year = (extract(year FROM now() AT TIME ZONE 'Asia/Jakarta'))::int
      OR public.jakarta_month_index(make_timestamptz(p_year, p_month + 1, 1, 0, 0, 0, 'Asia/Jakarta'))
         >= public.jakarta_month_index(now()) - 5
    -- Free & Expired (effective_tier = 'free'): hanya tahun berjalan
    ELSE
      p_year = (extract(year FROM now() AT TIME ZONE 'Asia/Jakarta'))::int
  END
$$;

-- Grant remains unchanged (already granted to authenticated in 0004)
-- GRANT EXECUTE ON FUNCTION public.is_period_writable(text, int, int) TO authenticated;