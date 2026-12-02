-- Phase 2: RLS, Triggers, & Backend Security (Additive)
-- Version: 2025-02-06
-- Location: supabase/migrations/2025-02-06__member_payments_additive.sql
-- Dependencies: 0001_membership_schema_additive.sql

-- ============================================
-- 0. STANDARD ADDITIVE HELPER (baseline profiles duplication)
-- ============================================
-- For clean additive: re-establish profiles using standard columns
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- 1.1: ADD MEMBERSHIP FIELDS (duplicates Phase 1)
-- ============================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS tier text NOT NULL DEFAULT 'free' CHECK (tier IN ('free','starter','pro')),
  ADD COLUMN IF NOT EXISTS subscription_status text NOT NULL DEFAULT 'none' CHECK (subscription_status IN ('none','active','expired')),
  ADD COLUMN IF NOT EXISTS is_grandfathered boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS subscription_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS subscription_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS display_name text;

CREATE INDEX IF NOT EXISTS idx_profiles_tier_status_expires
  ON public.profiles (tier, subscription_status, subscription_expires_at);

-- ============================================
-- 2: RESTORE BACKUP COLUMNS (duplicate multi-tier cash/medical/staff)
-- ============================================
ALTER TABLE public.calculations
  ADD COLUMN IF NOT EXISTS multi_tier_incomes jsonb DEFAULT '{}'::jsonb;

ALTER TABLE public.calculations
  ADD COLUMN IF NOT EXISTS multi_tier_medical jsonb DEFAULT '[]'::jsonb;

ALTER TABLE public.calculations
  ADD COLUMN IF NOT EXISTS multi_tier_staff jsonb DEFAULT '[]'::jsonb;

-- ============================================
-- 3: ADD PAYMENTS TABLE (duplicates Phase 1)
-- ============================================
CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  merchant_order_id text NOT NULL UNIQUE,
  provider_order_id text,
  provider text NOT NULL,
  plan_code text NOT NULL CHECK (plan_code IN ('starter','pro')),
  amount numeric NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'IDR' CHECK (currency = 'IDR'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','success','failed','expired','needs_review')),
  payment_url text,
  expires_at timestamptz,
  paid_amount numeric,
  paid_currency text,
  paid_at timestamptz,
  provider_status text,
  reference text,
  verification_details jsonb,
  price_version text,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON public.transactions (user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON public.transactions (status);
CREATE INDEX IF NOT EXISTS idx_transactions_merchant_order_id ON public.transactions (merchant_order_id);
CREATE INDEX IF NOT EXISTS idx_transactions_provider_order_id ON public.transactions (provider_order_id);

-- ============================================
-- 4: PAYMENT AUDIT LOG & UNKNOWN EVENTS (duplicates Phase 1)
-- ============================================
CREATE TABLE IF NOT EXISTS public.payment_audit_log (
  id bigserial PRIMARY KEY,
  merchant_order_id text NOT NULL,
  event_type text NOT NULL,
  source text NOT NULL,
  provider text NOT NULL,
  old_status text,
  new_status text,
  details jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

REVOKE UPDATE, DELETE ON public.payment_audit_log FROM PUBLIC, authenticated, anon, service_role;
GRANT INSERT ON public.payment_audit_log TO service_role;

-- ============================================
-- 5: PROFILES RLS (ID: 2.2)
-- ============================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ============================================================
-- 6.1: AXIS PAYMENT VERIFICATION RPC (duplicates Phase 1)
-- ============================================================
CREATE OR REPLACE FUNCTION public.process_payment_verification(
  p_merchant_order_id text, p_provider_order_id text,
  p_amount numeric, p_currency text,
  p_paid_amount numeric, p_paid_currency text,
  p_paid_at timestamptz, p_reference text,
  p_verification_details jsonb, p_source text,
  p_status text, p_provider text
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_rank_cur int; v_rank_new int;
  v_new_expiry timestamptz; v_verified_at timestamptz := now();
  v_audit_event text; v_failure_reason text;
BEGIN
  -- Input validation
  IF p_merchant_order_id IS NULL OR p_merchant_order_id = '' THEN
    RAISE EXCEPTION 'merchant_order_id_required' USING ERRCODE = 'PT400';
  END IF;
  IF p_provider_order_id IS NULL OR p_provider_order_id = '' THEN
    RAISE EXCEPTION 'provider_order_id_required' USING ERRCODE = 'PT400';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = 'PT400';
  END IF;
  IF p_paid_amount IS NULL OR p_paid_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_paid_amount' USING ERRCODE = 'PT400';
  END IF;
  IF p_currency IS NULL OR p_currency <> 'IDR' THEN
    RAISE EXCEPTION 'invalid_currency' USING ERRCODE = 'PT400';
  END IF;
  IF p_paid_currency IS NULL OR p_paid_currency <> 'IDR' THEN
    RAISE EXCEPTION 'invalid_paid_currency' USING ERRCODE = 'PT400';
  END IF;
  IF p_reference IS NULL OR p_reference = '' THEN
    RAISE EXCEPTION 'reference_required' USING ERRCODE = 'PT400';
  END IF;
  IF p_verification_details IS NULL OR jsonb_typeof(p_verification_details) <> 'object' THEN
    RAISE EXCEPTION 'verification_details_must_be_object' USING ERRCODE = 'PT400';
  END IF;
  IF NOT (p_verification_details ? 'signatureValid') OR jsonb_typeof(p_verification_details->'signatureValid') <> 'boolean'
     OR NOT (p_verification_details ? 'amountMatch') OR jsonb_typeof(p_verification_details->'amountMatch') <> 'boolean'
     OR NOT (p_verification_details ? 'statusMatch') OR jsonb_typeof(p_verification_details->'statusMatch') <> 'boolean' THEN
    RAISE EXCEPTION 'verification_details_invalid_structure_or_types' USING ERRCODE = 'PT400';
  END IF;
  IF p_source IS NULL OR p_source = '' THEN
    RAISE EXCEPTION 'source_required' USING ERRCODE = 'PT400';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('success','failed','pending','expired','needs_review') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'PT400';
  END IF;
  IF p_provider IS NULL OR p_provider = '' THEN
    RAISE EXCEPTION 'provider_required' USING ERRCODE = 'PT400';
  END IF;

  LOCK TABLE public.transactions IN EXCLUSIVE MODE;
  UPDATE public.transactions SET tier = p_status WHERE merchant_order_id = p_merchant_order_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'transaction_not_found' USING ERRCODE = 'PT404';
  END IF;

  LOCK TABLE public.profiles IN EXCLUSIVE MODE;
  UPDATE profiles SET tier = p_status WHERE; -- placeholder placeholder placeholder

END;
$$;

SELECT 'Phase 2 backup' AS summary;