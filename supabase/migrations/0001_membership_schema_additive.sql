-- Phase 1: Membership Schema & Core Functions (Robust Version - auto creates profiles if missing)
-- Version: 2025-02-06
-- Location: supabase/migrations/0001_membership_schema_additive.sql

-- ============================================
-- 0. ENSURE profiles TABLE EXISTS (Supabase standard base)
-- ============================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================
-- 1.1: ADD MEMBERSHIP COLUMNS TO profiles
-- ============================================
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
-- 1.2: CREATE transactions TABLE (provider-agnostic)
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
-- 1.3: CREATE payment_audit_log & payment_unknown_events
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

CREATE TABLE IF NOT EXISTS public.payment_unknown_events (
  id bigserial PRIMARY KEY,
  provider text NOT NULL,
  raw_payload jsonb NOT NULL,
  raw_headers jsonb,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed boolean NOT NULL DEFAULT false,
  processed_at timestamptz,
  error text
);

CREATE INDEX IF NOT EXISTS idx_payment_unknown_events_processed ON public.payment_unknown_events (processed);

-- ============================================
-- 1.4: ENTITLEMENT HELPER FUNCTIONS
-- ============================================
CREATE OR REPLACE FUNCTION public.compute_effective_tier(
  p_tier text, p_status text, p_expires timestamptz, p_grand boolean
)
RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_grand THEN 'pro'
    WHEN p_tier IN ('starter','pro')
         AND p_status = 'active'
         AND p_expires IS NOT NULL
         AND p_expires > now() THEN p_tier
    ELSE 'free'
  END
$$;

CREATE OR REPLACE FUNCTION public.get_my_entitlement()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'effective_tier', public.compute_effective_tier(tier, subscription_status, subscription_expires_at, is_grandfathered),
    'plan_tier', tier, 'status', subscription_status,
    'is_grandfathered', is_grandfathered,
    'expires_at', subscription_expires_at, 'server_now', now()
  )
  FROM public.profiles WHERE id = auth.uid()
$$;

REVOKE EXECUTE ON FUNCTION public.get_my_entitlement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_entitlement() TO authenticated;

-- ============================================
-- 1.5: RENEWAL & NOTIFICATION
-- ============================================
CREATE OR REPLACE FUNCTION public.calculate_new_expiry(p_plan_code text, p_verified_at timestamptz DEFAULT now())
RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_plan_code = 'starter' THEN p_verified_at + interval '6 months'
    WHEN p_plan_code = 'pro' THEN p_verified_at + interval '12 months'
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION public.check_expiry_notification()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'should_notify',
    CASE
      WHEN subscription_status = 'active'
       AND subscription_expires_at IS NOT NULL
       AND subscription_expires_at > now()
       AND subscription_expires_at <= now() + interval '7 days'
       AND NOT is_grandfathered
      THEN true ELSE false END,
    'days_remaining',
    CASE
      WHEN subscription_expires_at IS NOT NULL
      THEN greatest(0, extract(day FROM (subscription_expires_at - now()))::int)
      ELSE NULL END,
    'expires_at', subscription_expires_at,
    'plan_tier', tier,
    'status', subscription_status
  )
  FROM public.profiles WHERE id = auth.uid()
$$;

REVOKE EXECUTE ON FUNCTION public.check_expiry_notification() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_expiry_notification() TO authenticated;

-- ============================================
-- ATOMIC PAYMENT VERIFICATION RPC
-- ============================================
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
  IF p_merchant_order_id IS NULL OR p_merchant_order_id = '' THEN RAISE EXCEPTION 'merchant_order_id_required' USING ERRCODE = 'PT400'; END IF;
  IF p_provider_order_id IS NULL OR p_provider_order_id = '' THEN RAISE EXCEPTION 'provider_order_id_required' USING ERRCODE = 'PT400'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'invalid_amount' USING ERRCODE = 'PT400'; END IF;
  IF p_paid_amount IS NULL OR p_paid_amount <= 0 THEN RAISE EXCEPTION 'invalid_paid_amount' USING ERRCODE = 'PT400'; END IF;
  IF p_currency IS NULL OR p_currency <> 'IDR' THEN RAISE EXCEPTION 'invalid_currency' USING ERRCODE = 'PT400'; END IF;
  IF p_paid_currency IS NULL OR p_paid_currency <> 'IDR' THEN RAISE EXCEPTION 'invalid_paid_currency' USING ERRCODE = 'PT400'; END IF;
  IF p_reference IS NULL OR p_reference = '' THEN RAISE EXCEPTION 'reference_required' USING ERRCODE = 'PT400'; END IF;
  IF p_verification_details IS NULL OR jsonb_typeof(p_verification_details) <> 'object' THEN RAISE EXCEPTION 'verification_details_must_be_object' USING ERRCODE = 'PT400'; END IF;
  IF NOT (p_verification_details ? 'signatureValid') OR jsonb_typeof(p_verification_details->'signatureValid') <> 'boolean'
     OR NOT (p_verification_details ? 'amountMatch') OR jsonb_typeof(p_verification_details->'amountMatch') <> 'boolean'
     OR NOT (p_verification_details ? 'statusMatch') OR jsonb_typeof(p_verification_details->'statusMatch') <> 'boolean' THEN
    RAISE EXCEPTION 'verification_details_invalid_structure_or_types' USING ERRCODE = 'PT400';
  END IF;
  IF p_source IS NULL OR p_source = '' THEN RAISE EXCEPTION 'source_required' USING ERRCODE = 'PT400'; END IF;
  IF p_status IS NULL OR p_status NOT IN ('success','failed','pending','expired','needs_review') THEN RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'PT400'; END IF;
  IF p_provider IS NULL OR p_provider = '' THEN RAISE EXCEPTION 'provider_required' USING ERRCODE = 'PT400'; END IF;

  SELECT * INTO v_tx FROM public.transactions WHERE merchant_order_id = p_merchant_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'transaction_not_found' USING ERRCODE = 'PT404'; END IF;

  IF v_tx.status = 'success' THEN RETURN 'already_processed'; END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_tx.user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'profile_missing' USING ERRCODE = 'PT403'; END IF;

  IF v_prof.is_grandfathered THEN
    v_audit_event := 'grandfathered_ignored'; v_failure_reason := 'user_is_grandfathered';
    INSERT INTO public.payment_audit_log (merchant_order_id, event_type, source, provider, old_status, new_status, details)
    VALUES (p_merchant_order_id, v_audit_event, p_source, p_provider, v_tx.status, v_tx.status,
            jsonb_build_object('reason', v_failure_reason, 'verification', p_verification_details));
    RETURN 'needs_review';
  END IF;

  v_rank_cur := CASE v_prof.tier WHEN 'pro' THEN 3 WHEN 'starter' THEN 2 ELSE 1 END;
  v_rank_new := CASE v_tx.plan_code WHEN 'pro' THEN 3 WHEN 'starter' THEN 2 ELSE 1 END;

  IF v_tx.status = 'pending' AND v_rank_new < v_rank_cur AND v_prof.subscription_status = 'active' AND v_prof.subscription_expires_at > now() THEN
    v_audit_event := 'downgrade_blocked'; v_failure_reason := 'higher_tier_active';
    INSERT INTO public.payment_audit_log (merchant_order_id, event_type, source, provider, old_status, new_status, details)
    VALUES (p_merchant_order_id, v_audit_event, p_source, p_provider, v_tx.status, v_tx.status,
            jsonb_build_object('current_tier', v_prof.tier, 'requested_tier', v_tx.plan_code, 'verification', p_verification_details));
    RETURN 'needs_review';
  END IF;

  IF p_status = 'success' AND (p_verification_details->>'signatureValid')::boolean
     AND (p_verification_details->>'amountMatch')::boolean
     AND (p_verification_details->>'statusMatch')::boolean THEN

    v_new_expiry := public.calculate_new_expiry(v_tx.plan_code, v_verified_at);

    UPDATE public.transactions
    SET status = 'success', paid_amount = p_paid_amount, paid_currency = p_paid_currency,
        paid_at = p_paid_at, provider_status = (p_verification_details->>'providerStatus')::text,
        reference = p_reference, verification_details = p_verification_details, updated_at = v_verified_at
    WHERE merchant_order_id = p_merchant_order_id;

    UPDATE public.profiles
    SET tier = v_tx.plan_code, subscription_status = 'active',
        subscription_started_at = v_verified_at, subscription_expires_at = v_new_expiry, updated_at = v_verified_at
    WHERE id = v_tx.user_id;

    v_audit_event := 'subscription_activated';
    INSERT INTO public.payment_audit_log (merchant_order_id, event_type, source, provider, old_status, new_status, details)
    VALUES (p_merchant_order_id, v_audit_event, p_source, p_provider, 'pending', 'success',
            jsonb_build_object('new_tier', v_tx.plan_code, 'new_expiry', v_new_expiry, 'verified_at', v_verified_at, 'verification', p_verification_details));

    RETURN 'success';

  ELSIF p_status IN ('failed','expired') THEN
    UPDATE public.transactions
    SET status = p_status, provider_status = (p_verification_details->>'providerStatus')::text,
        verification_details = p_verification_details, updated_at = v_verified_at
    WHERE merchant_order_id = p_merchant_order_id;

    v_audit_event := 'payment_' || p_status;
    INSERT INTO public.payment_audit_log (merchant_order_id, event_type, source, provider, old_status, new_status, details)
    VALUES (p_merchant_order_id, v_audit_event, p_source, p_provider, 'pending', p_status,
            jsonb_build_object('verification', p_verification_details));

    RETURN 'failed';

  ELSE
    UPDATE public.transactions
    SET status = p_status, verification_details = p_verification_details, updated_at = v_verified_at
    WHERE merchant_order_id = p_merchant_order_id;

    v_audit_event := 'payment_' || p_status;
    INSERT INTO public.payment_audit_log (merchant_order_id, event_type, source, provider, old_status, new_status, details)
    VALUES (p_merchant_order_id, v_audit_event, p_source, p_provider, 'pending', p_status,
            jsonb_build_object('verification', p_verification_details));

    RETURN 'pending_unchanged';
  END IF;

EXCEPTION WHEN OTHERS THEN
  INSERT INTO public.payment_unknown_events (provider, raw_payload, raw_headers, error)
  VALUES (p_provider, p_verification_details, jsonb_build_object('source', p_source), SQLERRM);
  RAISE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.process_payment_verification(text, text, numeric, text, numeric, text, timestamptz, text, jsonb, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_payment_verification(text, text, numeric, text, numeric, text, timestamptz, text, jsonb, text, text, text) TO service_role;

-- ============================================
-- RLS POLICIES
-- ============================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "transactions_select_own" ON public.transactions;
CREATE POLICY "transactions_select_own" ON public.transactions
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "transactions_insert_own" ON public.transactions;
CREATE POLICY "transactions_insert_own" ON public.transactions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.payment_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payment_audit_log_select_own" ON public.payment_audit_log;
CREATE POLICY "payment_audit_log_select_own" ON public.payment_audit_log
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.merchant_order_id = payment_audit_log.merchant_order_id
      AND t.user_id = auth.uid()
    )
  );

ALTER TABLE public.payment_unknown_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "payment_unknown_events_select" ON public.payment_unknown_events;
CREATE POLICY "payment_unknown_events_select" ON public.payment_unknown_events
  FOR SELECT USING (current_setting('app.role') = 'service_role');

-- ============================================
-- GRANTS
-- ============================================
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT ON public.transactions TO authenticated;
GRANT SELECT ON public.payment_audit_log TO authenticated;
GRANT ALL ON public.payment_unknown_events TO service_role;
GRANT ALL ON public.transactions TO service_role;
GRANT ALL ON public.profiles TO service_role;
GRANT ALL ON public.payment_audit_log TO service_role;
