-- Phase 3: Auth Trigger & Frontend Guards (Additive)
-- Version: 2025-02-06
-- Location: supabase/migrations/0003_auth_trigger_and_policies.sql
-- Dependencies: 0001_membership_schema_additive.sql, 0002_membership_rls_triggers.sql

-- ============================================
-- 3.1: TRIGGER handle_new_user (auto-assign FREE tier on signup)
-- ============================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name, tier, subscription_status, is_grandfathered, created_at, updated_at)
  VALUES (
    NEW.id,
    NEW.email,
    NEW.raw_user_meta_data->>'displayName',
    'free',
    'none',
    false,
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

-- Attach trigger to auth.users
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Grant execute to auth system
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO authenticated, service_role;

-- ============================================
-- 3.2: RLS POLICY - Allow authenticated users to SELECT own profile
-- ============================================
-- (Already in 0002, but ensure it exists)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'profiles_select_own'
  ) THEN
    CREATE POLICY profiles_select_own ON public.profiles
      FOR SELECT USING (auth.uid() = id);
  END IF;
END $$;

-- ============================================
-- 3.3: RLS POLICY - Allow authenticated users to UPDATE own profile (except protected cols)
-- ============================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'profiles_update_own'
  ) THEN
    CREATE POLICY profiles_update_own ON public.profiles
      FOR UPDATE USING (auth.uid() = id)
      WITH CHECK (
        auth.uid() = id
        AND (tier IS NOT DISTINCT FROM OLD.tier)  -- cannot change tier via client
        AND (subscription_status IS NOT DISTINCT FROM OLD.subscription_status)
        AND (subscription_started_at IS NOT DISTINCT FROM OLD.subscription_started_at)
        AND (subscription_expires_at IS NOT DISTINCT FROM OLD.subscription_expires_at)
        AND (is_grandfathered IS NOT DISTINCT FROM OLD.is_grandfathered)
      );
  END IF;
END $$;

-- ============================================
-- 3.4: ENABLE RLS ON profiles (if not already)
-- ============================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- ============================================
-- 3.5: GRANT RPC access to authenticated
-- ============================================
GRANT EXECUTE ON FUNCTION public.get_my_entitlement() TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_expiry_notification() TO authenticated;

-- Verification
SELECT 'Phase 3: Auth trigger & policies applied' AS summary;