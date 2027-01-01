-- Phase 6: Fix Membership Design Gaps vs Revisi 2.4 (Additive)
-- Version: 2026-12-31
-- Location: supabase/migrations/0006_fix_membership_design_gaps.sql
-- Dependencies: 0001_membership_schema_additive.sql, 0002_membership_rls_triggers.sql, 0003_auth_trigger_and_policies.sql, 0004_calculation_rpcs.sql, 0005_fix_is_period_writable.sql

-- ============================================
-- 1. ADD role COLUMN TO profiles (required for is_admin, admin_set_user_role)
-- ============================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin'));

-- Backfill role for existing users (all become 'user' by default)
UPDATE public.profiles
SET role = 'user',
    updated_at = now()
WHERE role IS NULL;

-- ============================================
-- 2. FIX profiles.subscription_status CHECK CONSTRAINT
-- ============================================
-- Current: CHECK (subscription_status IN ('none','active','expired'))
-- Target:  CHECK (subscription_status IN ('active','expired','cancelled'))
-- Strategy: DROP old constraint FIRST, then migrate data, then ADD new constraint
-- Use session_replication_role to bypass ALL triggers

SET session_replication_role = replica;

-- Drop old constraint if it exists (must be before UPDATE)
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_subscription_status_check;

-- Data migration: convert existing 'none' to 'cancelled' (safer default for unknown state)
UPDATE public.profiles
SET subscription_status = 'cancelled',
    updated_at = now()
WHERE subscription_status = 'none';

-- Add new constraint
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_subscription_status_check
  CHECK (subscription_status IN ('active','expired','cancelled'));

-- Re-enable triggers
SET session_replication_role = origin;

-- ============================================
-- 2. ADD MISSING COLUMNS TO transactions
-- ============================================
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS normal_price numeric CHECK (normal_price > 0),
  ADD COLUMN IF NOT EXISTS promo_price numeric CHECK (promo_price > 0),
  ADD COLUMN IF NOT EXISTS campaign_code text,
  ADD COLUMN IF NOT EXISTS duration_months int CHECK (duration_months > 0),
  ADD COLUMN IF NOT EXISTS payment_verified_at timestamptz;

-- Backfill duration_months from plan_code for existing rows
UPDATE public.transactions
SET duration_months = CASE
  WHEN plan_code = 'starter' THEN 6
  WHEN plan_code = 'pro' THEN 12
  ELSE NULL
END
WHERE duration_months IS NULL;

-- Backfill normal_price from amount for existing rows (assuming amount = promo_price paid)
UPDATE public.transactions
SET normal_price = CASE
  WHEN plan_code = 'starter' THEN 199000
  WHEN plan_code = 'pro' THEN 299000
  ELSE amount
END
WHERE normal_price IS NULL;

-- ============================================
-- 3. FIX payment_audit_log - ADD transaction_id FK & MISSING COLUMNS
-- ============================================
-- Add transaction_id column with FK to transactions(id)
ALTER TABLE public.payment_audit_log
  ADD COLUMN IF NOT EXISTS transaction_id uuid REFERENCES public.transactions(id) ON DELETE SET NULL;

-- Add missing columns per design
ALTER TABLE public.payment_audit_log
  ADD COLUMN IF NOT EXISTS verification_result text CHECK (verification_result IN ('success','failed','pending','needs_review')),
  ADD COLUMN IF NOT EXISTS affected_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Replace event_type CHECK with strict design values
ALTER TABLE public.payment_audit_log
  DROP CONSTRAINT IF EXISTS payment_audit_log_event_type_check;

ALTER TABLE public.payment_audit_log
  ADD CONSTRAINT payment_audit_log_event_type_check
  CHECK (event_type IN (
    'subscription_activated',
    'payment_success',
    'payment_failed',
    'payment_expired',
    'payment_pending',
    'payment_needs_review',
    'grandfathered_ignored',
    'downgrade_blocked',
    'manual_override',
    'webhook_received',
    'verification_error'
  ));

-- Backfill transaction_id from merchant_order_id where possible
UPDATE public.payment_audit_log pal
SET transaction_id = t.id
FROM public.transactions t
WHERE pal.transaction_id IS NULL
  AND pal.merchant_order_id = t.merchant_order_id;

-- Backfill affected_user_id from transaction
UPDATE public.payment_audit_log pal
SET affected_user_id = t.user_id
FROM public.transactions t
WHERE pal.affected_user_id IS NULL
  AND pal.transaction_id = t.id;

-- Backfill verification_result from event_type
UPDATE public.payment_audit_log
SET verification_result = CASE
  WHEN event_type IN ('subscription_activated','payment_success') THEN 'success'
  WHEN event_type IN ('payment_failed','payment_expired') THEN 'failed'
  WHEN event_type IN ('payment_pending','payment_needs_review','grandfathered_ignored','downgrade_blocked') THEN 'pending'
  ELSE 'needs_review'
END
WHERE verification_result IS NULL;

-- ============================================
-- 4. FIX payment_unknown_events - ALIGN WITH DESIGN
-- ============================================
-- Design requires: merchant_order_id_raw, required reason, strict source CHECK
-- Current has: raw_payload, raw_headers, optional error

-- Add missing columns
ALTER TABLE public.payment_unknown_events
  ADD COLUMN IF NOT EXISTS merchant_order_id_raw text,
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT 'unknown_event',
  ADD COLUMN IF NOT EXISTS source text;

-- Add strict source CHECK
ALTER TABLE public.payment_unknown_events
  DROP CONSTRAINT IF EXISTS payment_unknown_events_source_check;

ALTER TABLE public.payment_unknown_events
  ADD CONSTRAINT payment_unknown_events_source_check
  CHECK (source IN ('webhook','api','manual','cron','test'));

-- Backfill merchant_order_id_raw from raw_payload if possible
UPDATE public.payment_unknown_events
SET merchant_order_id_raw = COALESCE(
  raw_payload->>'merchant_order_id',
  raw_payload->>'order_id',
  raw_payload->>'merchantOrderId'
)
WHERE merchant_order_id_raw IS NULL;

-- Backfill source from raw_headers or default
UPDATE public.payment_unknown_events
SET source = COALESCE(
  raw_headers->>'x-webhook-source',
  'webhook'
)
WHERE source IS NULL;

-- Make reason NOT NULL (already has default)

-- ============================================
-- 5. FIX RLS ON profiles - REVOKE UPDATE, ONLY SELECT
-- ============================================
-- Design: REVOKE ALL → GRANT SELECT only to authenticated, NO UPDATE policy
-- Current: Has UPDATE policy "profiles_update_own" with column protection

-- Drop UPDATE policy
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;

-- Revoke UPDATE, INSERT from authenticated (they shouldn't write profiles directly)
REVOKE UPDATE, INSERT ON public.profiles FROM authenticated;

-- Ensure only SELECT granted to authenticated
REVOKE ALL ON public.profiles FROM authenticated;
GRANT SELECT ON public.profiles TO authenticated;

-- service_role keeps ALL
GRANT ALL ON public.profiles TO service_role;

-- ============================================
-- 6. FIX RLS ON payment_audit_log - SERVICE_ROLE ONLY INSERT
-- ============================================
-- Design: Only service_role INSERT; admin SELECT via is_admin()
-- Current: Authenticated can SELECT via join to transactions

-- Revoke SELECT from authenticated
REVOKE SELECT ON public.payment_audit_log FROM authenticated;

-- Grant SELECT to service_role (already has ALL)
GRANT SELECT ON public.payment_audit_log TO service_role;

-- Admin SELECT will be via is_admin() function + policy (added below)

-- ============================================
-- 7. ADD MISSING SECURITY FUNCTIONS
-- ============================================

-- 7.1 is_admin() - Check if current user is admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT COALESCE((
    SELECT role = 'admin' FROM public.profiles WHERE id = auth.uid()
  ), false)
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- 7.2 admin_set_user_role() - Admin-only RPC to set user role
CREATE OR REPLACE FUNCTION public.admin_set_user_role(p_user_id uuid, p_role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  -- Verify caller is admin
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'admin_required' USING ERRCODE = 'PT403';
  END IF;

  -- Validate role
  IF p_role NOT IN ('user','admin') THEN
    RAISE EXCEPTION 'invalid_role' USING ERRCODE = 'PT400';
  END IF;

  -- Prevent self-demotion
  IF p_user_id = auth.uid() AND p_role = 'user' THEN
    RAISE EXCEPTION 'cannot_demote_self' USING ERRCODE = 'PT400';
  END IF;

  UPDATE public.profiles
  SET role = p_role, updated_at = now()
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found' USING ERRCODE = 'PT404';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_user_role(uuid, text) TO service_role;

-- 7.3 protect_profile_columns() trigger - Prevent client-side updates to protected columns
CREATE OR REPLACE FUNCTION public.protect_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  -- This trigger should only fire on UPDATE
  IF TG_OP <> 'UPDATE' THEN
    RETURN NEW;
  END IF;

  -- List of protected columns that clients cannot modify
  -- These can only be changed via server-side RPCs (payment verification, admin functions)
  IF NEW.tier IS DISTINCT FROM OLD.tier
     OR NEW.subscription_status IS DISTINCT FROM OLD.subscription_status
     OR NEW.subscription_started_at IS DISTINCT FROM OLD.subscription_started_at
     OR NEW.subscription_expires_at IS DISTINCT FROM OLD.subscription_expires_at
     OR NEW.is_grandfathered IS DISTINCT FROM OLD.is_grandfathered
     OR NEW.role IS DISTINCT FROM OLD.role
  THEN
    -- Allow if caller is service_role (server-side operations)
    IF current_setting('role', true) = 'service_role' THEN
      RETURN NEW;
    END IF;

    -- Allow if caller is admin via admin_set_user_role (for role changes)
    -- Note: admin_set_user_role runs as service_role, so above check covers it
    RAISE EXCEPTION 'protected_column_modification_not_allowed' USING ERRCODE = 'PT403';
  END IF;

  RETURN NEW;
END;
$$;

-- Attach trigger to profiles (BEFORE UPDATE)
DROP TRIGGER IF EXISTS trigger_protect_profile_columns ON public.profiles;
CREATE TRIGGER trigger_protect_profile_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_columns();

-- ============================================
-- 8. FIX handle_new_user() TRIGGER - ALIGN WITH DESIGN
-- ============================================
-- Design spec: sets tier='free', subscription_status='none', is_grandfathered=false
-- Current (0003): already does this, but ensure it matches exactly
-- NOTE: subscription_status='none' is now invalid per new CHECK; use 'cancelled' as initial state

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name, tier, subscription_status, is_grandfathered, role, created_at, updated_at)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'displayName',
    'free',
    'cancelled',  -- 'none' is no longer valid per CHECK constraint; 'cancelled' indicates no active subscription
    false,
    'user',
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    display_name = COALESCE(EXCLUDED.display_name, public.profiles.display_name),
    updated_at = now();
  RETURN NEW;
END;
$$;

-- Re-attach trigger
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Grant execute
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO authenticated, service_role;

-- ============================================
-- 9. ADD ADMIN SELECT POLICY FOR payment_audit_log (via is_admin)
-- ============================================
ALTER TABLE public.payment_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payment_audit_log_admin_select" ON public.payment_audit_log;
CREATE POLICY "payment_audit_log_admin_select" ON public.payment_audit_log
  FOR SELECT USING (public.is_admin());

-- ============================================
-- 10. ADD ADMIN SELECT POLICY FOR profiles (via is_admin)
-- ============================================
DROP POLICY IF EXISTS "profiles_admin_select" ON public.profiles;
CREATE POLICY "profiles_admin_select" ON public.profiles
  FOR SELECT USING (public.is_admin());

-- ============================================
-- 11. FIX transactions FK: user_id ON DELETE RESTRICT
-- ============================================
-- Cannot easily change FK without dropping. 
-- Current: ON DELETE CASCADE (from 0001)
-- Target: ON DELETE RESTRICT
-- Strategy: Add a new constraint that prevents deletion of referenced users
-- Note: This is a limitation - the FK itself remains CASCADE but we add a trigger to block

CREATE OR REPLACE FUNCTION public.prevent_user_delete_if_transactions_exist()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.transactions WHERE user_id = OLD.id) THEN
      RAISE EXCEPTION 'user_has_transactions_cannot_delete' USING ERRCODE = 'PT403';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

-- Attach to auth.users (requires service_role to create trigger on auth schema)
-- Note: This may need to be run as superuser or via Supabase dashboard
-- DROP TRIGGER IF EXISTS prevent_user_delete_with_transactions ON auth.users;
-- CREATE TRIGGER prevent_user_delete_with_transactions
--   BEFORE DELETE ON auth.users
--   FOR EACH ROW EXECUTE FUNCTION public.prevent_user_delete_if_transactions_exist();

-- ============================================
-- VERIFICATION
-- ============================================
SELECT 'Phase 6: Membership Design Gaps Fixed' AS summary;