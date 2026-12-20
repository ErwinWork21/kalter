-- Phase 4: Calculation RPCs (Additive)
-- Version: 2026-12-13
-- Location: supabase/migrations/0004_calculation_rpcs.sql
-- Dependencies: 0001_membership_schema_additive.sql, 0002_membership_rls_triggers.sql, 0003_auth_trigger_and_policies.sql

-- ============================================
-- 1. HELPER FUNCTIONS
-- ============================================

-- Blank monthly incomes template (12 months, each with 1 empty entry)
CREATE OR REPLACE FUNCTION public.blank_monthly_incomes() RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_agg('[{"hospital":"","source":"","amount":0}]'::jsonb) FROM generate_series(1,12)
$$;

-- Count unique hospitals in a month's entries
-- Only counts entries with non-empty hospital AND amount > 0 (valid positive number)
CREATE OR REPLACE FUNCTION public.count_unique_hospitals(p_entries jsonb) RETURNS int
LANGUAGE sql IMMUTABLE AS $$
  SELECT count(DISTINCT regexp_replace(lower(btrim(e->>'hospital')), '\s+', ' ', 'g'))::int
  FROM jsonb_array_elements(
         CASE WHEN jsonb_typeof(p_entries) IS DISTINCT FROM 'array' THEN '[]'::jsonb ELSE p_entries END
       ) e
  WHERE btrim(COALESCE(e->>'hospital','')) <> ''
    AND CASE
          WHEN (e->>'amount') ~ '^[0-9]+(\.[0-9]+)?$' THEN (e->>'amount')::numeric > 0
          ELSE false
        END
$$;

-- Jakarta month index (absolute month index since year 0)
CREATE OR REPLACE FUNCTION public.jakarta_month_index(p_ts timestamptz DEFAULT now())
RETURNS int LANGUAGE sql STABLE AS $$
  SELECT (extract(year  FROM p_ts AT TIME ZONE 'Asia/Jakarta'))::int * 12
       + (extract(month FROM p_ts AT TIME ZONE 'Asia/Jakarta'))::int - 1
$$;

-- Is period writable for effective tier?
-- Free/Expired: all periods writable (quantity limits enforced in save_calculations_patch)
-- Starter/Pro active: all periods writable
-- Starter/Pro expired: fall back to Free (handled by compute_effective_tier returning 'free')
CREATE OR REPLACE FUNCTION public.is_period_writable(p_tier text, p_year int, p_month int)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_month < 0 OR p_month > 11 THEN false   -- validate month range 0-11
    WHEN p_tier = 'pro' THEN true
    WHEN p_tier = 'starter' THEN true
    ELSE true  -- Free & Expired: period writable, quantity limits in save_calculations_patch
  END
$$;

-- ============================================
-- 2. SECURE READ RPC
-- ============================================

-- get_calculations_secure: Read ALL history for authenticated user
-- ALL TIERS can read entire history. No tier filter on READ.
CREATE OR REPLACE FUNCTION public.get_calculations_secure() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles%ROWTYPE;
  v_tier text;
  v_row public.calculations%ROWTYPE;
  v_years jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = 'PT401'; END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile_missing' USING ERRCODE = 'PT403'; END IF;
  v_tier := public.compute_effective_tier(v_prof.tier, v_prof.subscription_status,
                                          v_prof.subscription_expires_at, v_prof.is_grandfathered);

  SELECT * INTO v_row FROM public.calculations WHERE user_id = v_uid;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('version', 0, 'tier', v_tier, 'years', '{}'::jsonb);
  END IF;
  IF NOT (v_row.saved_data ? 'years') THEN
    RAISE EXCEPTION 'legacy_format' USING ERRCODE = 'PT422';
  END IF;

  -- ALL TIERS CAN READ ENTIRE HISTORY - NO MASK_YEAR FOR READ
  v_years := v_row.saved_data->'years';

  RETURN jsonb_build_object('version', v_row.version, 'tier', v_tier, 'years', v_years);
END $$;

-- ============================================
-- 3. SECURE WRITE RPC (PATCH)
-- ============================================

-- save_calculations_patch: read-merge-validate-write in single transaction
-- Payload: year + only changed months + base_version from last read
CREATE OR REPLACE FUNCTION public.save_calculations_patch(
  p_year int,
  p_months jsonb,              -- { "3": [ {hospital,source,amount}, ... ], "4": [...] }
  p_year_saved_data jsonb,     -- savedData for the year (optional / NULL)
  p_base_version bigint        -- 0 if never saved before
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles%ROWTYPE;
  v_tier text;
  v_row public.calculations%ROWTYPE;
  v_data jsonb;
  v_year jsonb;
  v_monthly jsonb;
  v_key text;
  v_new jsonb;
  v_idx int;
  v_before int;
  v_after int;
  v_all_accessible boolean;
  v_version bigint;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'unauthorized' USING ERRCODE = 'PT401'; END IF;
  IF p_year NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'invalid_year' USING ERRCODE = 'PT400'; END IF;
  IF jsonb_typeof(p_months) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid_payload' USING ERRCODE = 'PT400';
  END IF;
  IF p_base_version IS NULL THEN
    RAISE EXCEPTION 'base_version_required' USING ERRCODE = 'PT400';
  END IF;

  -- LOCK per-user: profiles row first (same order as payment webhook)
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile_missing' USING ERRCODE = 'PT403'; END IF;
  v_tier := public.compute_effective_tier(v_prof.tier, v_prof.subscription_status,
                                          v_prof.subscription_expires_at, v_prof.is_grandfathered);

  SELECT * INTO v_row FROM public.calculations WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    IF COALESCE(p_base_version, 0) <> 0 THEN
      RAISE EXCEPTION 'version_conflict' USING ERRCODE = 'PT409';
    END IF;
    v_data := jsonb_build_object('years', '{}'::jsonb);
  ELSE
    IF v_row.version IS DISTINCT FROM p_base_version THEN
      RAISE EXCEPTION 'version_conflict' USING ERRCODE = 'PT409';
    END IF;
    IF NOT (v_row.saved_data ? 'years') THEN
      RAISE EXCEPTION 'legacy_format' USING ERRCODE = 'PT422';
    END IF;
    v_data := v_row.saved_data;
  END IF;

  v_year := COALESCE(v_data->'years'->(p_year::text), '{}'::jsonb);
  v_monthly := COALESCE(v_year->'monthlyIncomes', public.blank_monthly_incomes());
  IF jsonb_typeof(v_monthly) IS DISTINCT FROM 'array' OR jsonb_array_length(v_monthly) <> 12 THEN
    RAISE EXCEPTION 'corrupt_data' USING ERRCODE = 'PT422';
  END IF;

  FOR v_key, v_new IN SELECT key, value FROM jsonb_each(p_months) LOOP
    IF v_key !~ '^(0|[1-9]|1[01])$' THEN RAISE EXCEPTION 'invalid_month' USING ERRCODE = 'PT400'; END IF;
    v_idx := v_key::int;
    IF jsonb_typeof(v_new) IS DISTINCT FROM 'array' OR jsonb_array_length(v_new) > 50 THEN
      RAISE EXCEPTION 'invalid_payload' USING ERRCODE = 'PT400';
    END IF;

    -- WRITE ENFORCEMENT: only allow write if period writable for this tier
    IF NOT public.is_period_writable(v_tier, p_year, v_idx) THEN
      RAISE EXCEPTION 'period_not_allowed' USING ERRCODE = 'PT403';
    END IF;

    -- Validate each element in the month array:
    -- Empty form entries (hospital empty AND amount 0) are skipped (placeholder).
    -- Full validation only for filled entries. Hospital filled but amount 0 (placeholder option B) allowed.
    -- Only reject amount < 0 or invalid format.
    DECLARE v_elem jsonb; v_hosp text; v_src text; v_amt numeric; BEGIN
      FOR v_elem IN SELECT value FROM jsonb_array_elements(v_new) LOOP
        IF jsonb_typeof(v_elem) IS DISTINCT FROM 'object' THEN
          RAISE EXCEPTION 'invalid_entry_type' USING ERRCODE = 'PT400';
        END IF;
        v_hosp := btrim(COALESCE(v_elem->>'hospital',''));
        v_amt := COALESCE((v_elem->>'amount')::numeric, 0);

        -- If empty form entry (hospital empty AND amount 0), skip validation (store as placeholder)
        IF v_hosp = '' AND v_amt = 0 THEN
          CONTINUE;
        END IF;

        -- Full validation for filled entries
        IF v_hosp = '' THEN RAISE EXCEPTION 'missing_hospital' USING ERRCODE = 'PT400'; END IF;
        IF NOT (v_elem ? 'source') THEN RAISE EXCEPTION 'missing_source' USING ERRCODE = 'PT400'; END IF;
        IF (v_elem->>'amount') IS NULL OR (v_elem->>'amount') !~ '^[0-9]+(\.[0-9]+)?$' THEN
          RAISE EXCEPTION 'invalid_amount' USING ERRCODE = 'PT400';
        END IF;
        -- Amount must be positive for unique RS count; but if hospital filled & amount = 0 (placeholder option B), allow
        IF v_amt < 0 THEN
          RAISE EXCEPTION 'amount_must_be_positive' USING ERRCODE = 'PT400';
        END IF;
      END LOOP;
    END;

    v_before := public.count_unique_hospitals(v_monthly->v_idx);
    v_after  := public.count_unique_hospitals(v_new);
    IF v_tier = 'free' AND v_after > 2 AND v_after > v_before THEN
      RAISE EXCEPTION 'free_hospital_limit' USING ERRCODE = 'PT403';
    END IF;

    v_monthly := jsonb_set(v_monthly, ARRAY[v_idx::text], v_new);
  END LOOP;

  v_year := jsonb_set(v_year, '{monthlyIncomes}', v_monthly, true);

  -- savedData for the year only accepted if ALL 12 months of that year are writable
  SELECT bool_and(public.is_period_writable(v_tier, p_year, g)) INTO v_all_accessible
  FROM generate_series(0,11) g;
  IF p_year_saved_data IS NOT NULL AND v_all_accessible THEN
    v_year := jsonb_set(v_year, '{savedData}', p_year_saved_data, true);
  ELSIF p_year_saved_data IS NOT NULL AND NOT v_all_accessible THEN
    RAISE EXCEPTION 'year_saved_data_not_allowed' USING ERRCODE = 'PT403';
  END IF;

  v_data := jsonb_set(v_data, ARRAY['years', p_year::text], v_year, true);

  INSERT INTO public.calculations (user_id, saved_data, version, updated_at)
  VALUES (v_uid, v_data, 1, now())
  ON CONFLICT (user_id) DO UPDATE
    SET saved_data = EXCLUDED.saved_data,
        version = public.calculations.version + 1,
        updated_at = now()
  RETURNING version INTO v_version;

  RETURN jsonb_build_object('version', v_version, 'tier', v_tier);
END $$;

-- ============================================
-- 4. GRANTS
-- ============================================

REVOKE EXECUTE ON FUNCTION public.get_calculations_secure() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.save_calculations_patch(int, jsonb, jsonb, bigint) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.get_calculations_secure() TO authenticated;
GRANT  EXECUTE ON FUNCTION public.save_calculations_patch(int, jsonb, jsonb, bigint) TO authenticated;

SELECT 'Phase 4: Calculation RPCs applied' AS summary;