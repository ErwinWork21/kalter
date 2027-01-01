-- Phase 7: RLS Fix - Add INSERT policy for transactions
-- Version: 2026-12-31
-- Location: supabase/migrations/0007_rls_transactions_insert_policy.sql
-- Dependencies: 0001_membership_schema_additive.sql

-- ============================================
-- ADD INSERT POLICY FOR transactions (missing from 0001)
-- ============================================
-- The payment-create Edge Function runs as authenticated user (not service_role)
-- and needs to INSERT into transactions. This policy was missing from 0001.

DROP POLICY IF EXISTS "transactions_insert_own" ON public.transactions;
CREATE POLICY "transactions_insert_own" ON public.transactions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- ============================================
-- VERIFICATION
-- ============================================
SELECT 'Phase 7: RLS INSERT policy for transactions added' AS summary;