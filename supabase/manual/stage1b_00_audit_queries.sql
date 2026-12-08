-- STAGE 1B: AUDIT QUERIES
-- Jalankan ini di Supabase SQL Editor untuk memperoleh data asli dari DB.

-- A. RLS aktif?
SELECT
    tablename,
    rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('profiles', 'transactions', 'payment_audit_log', 'membership_tiers')
ORDER BY tablename;

-- B. Semua policy
SELECT
    tablename,
    policyname,
    cmd,
    roles,
    qual,
    with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('profiles', 'transactions', 'payment_audit_log', 'membership_tiers')
ORDER BY tablename, policyname;

-- C. Grant tabel untuk anon/authenticated
SELECT
    table_name,
    grantee,
    privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN ('profiles', 'transactions', 'payment_audit_log', 'membership_tiers')
  AND grantee IN ('anon', 'authenticated')
ORDER BY table_name, grantee, privilege_type;

-- D. Fungsi: security definer, search_path, hak eksekusi
SELECT
    p.proname,
    pg_get_function_identity_arguments(p.oid) AS args,
    p.prosecdef AS security_definer,
    p.proconfig,
    has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('process_payment_verification', 'get_my_entitlement', 'check_expiry_notification');

-- E. Isi lengkap fungsi, untuk baca logikanya
SELECT
    p.proname,
    pg_get_functiondef(p.oid) AS function_definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN ('process_payment_verification', 'get_my_entitlement', 'check_expiry_notification');
