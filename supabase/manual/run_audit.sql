-- A. RLS aktif?
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='public' AND tablename in ('profiles','transactions','payment_audit_log','membership_tiers');

-- B. Semua policy
SELECT tablename, policyname, cmd, roles, qual, with_check FROM pg_policies WHERE schemaname='public' AND tablename in ('profiles','transactions','payment_audit_log','membership_tiers') ORDER BY tablename, policyname;

-- C. Grant tabel untuk anon/authenticated
SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name in ('profiles','transactions','payment_audit_log','membership_tiers') AND grantee in ('anon','authenticated') ORDER BY table_name, grantee, privilege_type;

-- D. Fungsi: security definer, search_path, hak eksekusi
SELECT p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef as security_definer, p.proconfig, has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname='public' AND p.proname in ('process_payment_verification','get_my_entitlement','check_expiry_notification');

-- F. Kolom + constraint transactions
SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='transactions' ORDER BY ordinal_position;
SELECT conname, contype, pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='public.transactions'::regclass;
SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='transactions';
