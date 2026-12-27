-- -----------------------------------------------------------------------------------
-- Block B — الدفعة الأولى (B1): إغلاق الجداول القديمة غير المستخدمة
-- الجداول (12): clients, customers, employees, favorites, funds, invoices, messages,
--               prices, properties, shipments, vouchers, sidebar_buttons
--
-- اقرأ قبل التنفيذ:
-- 1) الملف مقسوم إلى 4 كتل مستقلة. نفّذ كل كتلة لحالها بالترتيب:
--    B1-1 (فحص) ← B1-2 (لقطة) ← B1-3 (قفل) ← B1-4 (تحقق).
-- 2) الكتلة B1-2 تأخذ لقطة من السياسات والصلاحيات الحالية في schema اسمه rls_backup.
--    سكربت التراجع supabase/rollbacks/20261227010000_block_b_rollback.sql يعتمد عليها.
--    لا تحذف schema rls_backup قبل أن تطمئن أن كل شيء تمام.
-- 3) B1-2 و B1-3 آمنتان لإعادة التشغيل: اللقطة الموجودة لا تُستبدل، والقفل يُعاد تطبيقه.
-- 4) لا يُحذف أي بيانات؛ فقط تُحذف السياسات وتُسحب الصلاحيات وتُفعَّل RLS.
--    service_role (والدوال security definer) يظل قادرًا على القراءة والكتابة.
-- 5) إن كان تطبيق جوال منشور يقرأ prices/properties/favorites/messages مباشرة بمفتاح anon
--    فسيتأثر بهذه الدفعة (التطبيق الجديد غير المنشور: افحص مشروع Supabase الذي يشير إليه أولًا).
-- -----------------------------------------------------------------------------------


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B1-1 من 4 — فحص تمهيدي (قراءة فقط، لا تغيّر شيئًا)
-- ███████████████████████████████████████████████████████████████████████████████
SELECT t.tablename AS "الجدول",
       to_regclass('public.' || quote_ident(t.tablename)) IS NOT NULL AS "موجود",
       (SELECT count(*) FROM pg_policies p
         WHERE p.schemaname = 'public' AND p.tablename = t.tablename) AS "عدد السياسات الحالية",
       (SELECT c.relrowsecurity
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = t.tablename) AS "RLS مفعّلة"
FROM unnest(ARRAY[
  'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
  'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
]) AS t(tablename)
ORDER BY t.tablename;


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B1-2 من 4 — أخذ اللقطة قبل التغيير (إنشاء rls_backup + حفظ الحالة الأصلية)
-- ███████████████████████████████████████████████████████████████████████████████
CREATE SCHEMA IF NOT EXISTS rls_backup;
REVOKE ALL ON SCHEMA rls_backup FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS rls_backup.block_b_table_state (
  batch text NOT NULL,
  tablename text NOT NULL,
  rls_enabled boolean NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch, tablename)
);

CREATE TABLE IF NOT EXISTS rls_backup.block_b_policies (
  batch text NOT NULL,
  tablename text NOT NULL,
  policyname text NOT NULL,
  permissive text NOT NULL,
  roles name[] NOT NULL,
  cmd text NOT NULL,
  qual text,
  with_check text,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch, tablename, policyname)
);

CREATE TABLE IF NOT EXISTS rls_backup.block_b_grants (
  batch text NOT NULL,
  tablename text NOT NULL,
  grantee text NOT NULL,
  privilege_type text NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch, tablename, grantee, privilege_type)
);

REVOKE ALL ON ALL TABLES IN SCHEMA rls_backup FROM PUBLIC, anon, authenticated;

DO $snapshot_b1$
DECLARE
  t text;
  n_pol int;
  n_state int;
  n_grant int;
BEGIN
  IF EXISTS (SELECT 1 FROM rls_backup.block_b_table_state WHERE batch = 'b1') THEN
    RAISE NOTICE 'B1 snapshot already exists — skipped (original snapshot kept).';
    RETURN;
  END IF;

  FOREACH t IN ARRAY ARRAY[
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
  ]
  LOOP
    IF to_regclass('public.' || quote_ident(t)) IS NULL THEN
      RAISE NOTICE 'B1 snapshot — table % not found; skipped', t;
      CONTINUE;
    END IF;

    INSERT INTO rls_backup.block_b_table_state (batch, tablename, rls_enabled)
    SELECT 'b1', t, c.relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = t
    ON CONFLICT DO NOTHING;

    INSERT INTO rls_backup.block_b_policies
      (batch, tablename, policyname, permissive, roles, cmd, qual, with_check)
    SELECT 'b1', tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = t
    ON CONFLICT DO NOTHING;

    INSERT INTO rls_backup.block_b_grants (batch, tablename, grantee, privilege_type)
    SELECT 'b1', table_name, grantee, privilege_type
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public' AND table_name = t
      AND grantee IN ('anon', 'authenticated', 'PUBLIC')
    ON CONFLICT DO NOTHING;
  END LOOP;

  SELECT count(*) INTO n_state FROM rls_backup.block_b_table_state WHERE batch = 'b1';
  SELECT count(*) INTO n_pol   FROM rls_backup.block_b_policies    WHERE batch = 'b1';
  SELECT count(*) INTO n_grant FROM rls_backup.block_b_grants      WHERE batch = 'b1';
  RAISE NOTICE 'B1 snapshot saved: % tables, % policies, % grants.', n_state, n_pol, n_grant;
END
$snapshot_b1$;


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B1-3 من 4 — القفل: حذف كل سياسات الجداول القديمة + تفعيل RLS + سحب الصلاحيات
-- ذرّية: أي خطأ داخل هذه الكتلة يتراجع كاملها.
-- ███████████████████████████████████████████████████████████████████████████████
DO $lock_legacy$
DECLARE
  t text;
  pol record;
  dropped text := '';
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
  ]
  LOOP
    IF to_regclass('public.' || quote_ident(t)) IS NULL THEN
      RAISE NOTICE 'B1 lockdown — table % not found; skipped', t;
      CONTINUE;
    END IF;

    FOR pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
      ORDER BY policyname
    LOOP
      dropped := dropped || t || '.' || pol.policyname || '; ';
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, t);
    END LOOP;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    RAISE NOTICE 'B1 lockdown — % locked (service_role only)', t;
  END LOOP;

  RAISE NOTICE 'B1 lockdown — dropped policies: %', coalesce(nullif(dropped, ''), '(none)');
END
$lock_legacy$;


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B1-4 من 4 — تحقق بعد التنفيذ (قراءة فقط): نفّذ كل استعلام لحاله
-- المتوقع: (1) صفر صفوف، (2) الكل true، (3) صفر صفوف، (4) صف b1 باعدادات غير صفرية.
-- ███████████████████████████████████████████████████████████████████████████████

-- 1) سياسات متبقية على الجداول القديمة
SELECT tablename, policyname, cmd, roles::text AS roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = ANY (ARRAY[
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'])
ORDER BY tablename, policyname;

-- 2) RLS مفعّلة على كل الجداول القديمة الموجودة
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
  AND c.relname = ANY (ARRAY[
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'])
ORDER BY c.relname;

-- 3) صلاحيات anon/authenticated/PUBLIC على الجداول القديمة
SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name = ANY (ARRAY[
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'])
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;

-- 4) تأكيد وجود لقطة التراجع
SELECT g.batch,
       (SELECT count(*) FROM rls_backup.block_b_table_state s WHERE s.batch = g.batch) AS tables,
       (SELECT count(*) FROM rls_backup.block_b_policies p WHERE p.batch = g.batch) AS policies,
       (SELECT count(*) FROM rls_backup.block_b_grants r WHERE r.batch = g.batch) AS grants
FROM (SELECT DISTINCT batch FROM rls_backup.block_b_table_state) g
ORDER BY g.batch;
