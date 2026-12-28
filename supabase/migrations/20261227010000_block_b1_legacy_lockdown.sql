-- -----------------------------------------------------------------------------------
-- Block B — الدفعة الأولى (B1): إغلاق الجداول القديمة غير المستخدمة
-- الجداول (12): clients, customers, employees, favorites, funds, invoices, messages,
--               prices, properties, shipments, vouchers, sidebar_buttons
--
-- اقرأ قبل التنفيذ:
-- 1) الملف مقسوم إلى 4 كتل مستقلة. نفّذ كل كتلة لحالها بالترتيب:
--    B1-1 (فحص) ← B1-2 (لقطة) ← B1-3 (قفل) ← B1-4 (تحقق).
-- 2) الكتلة B1-2 تأخذ لقطة في schema اسمه rls_backup: block_b_snapshots (علامة الاكتمال)،
--    block_b_table_state (RLS + FORCE RLS + المالك)، block_b_policies، block_b_table_acl
--    (صلاحيات الجداول لكل الأدوار من relacl). سكربت التراجع
--    supabase/rollbacks/20261227010000_block_b_rollback.sql يعتمد عليها (rls_backup.restore_batch).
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
-- ملاحظة: هذه هي النسخة المصححة التي نُفِّذت فعلًا وحفظت اللقطة:
-- 12 tables, 26 policies, 384 ACL entries (192 for anon/authenticated/PUBLIC), 0 with FORCE RLS.
CREATE SCHEMA IF NOT EXISTS rls_backup;
REVOKE ALL ON SCHEMA rls_backup FROM PUBLIC, anon, authenticated;

-- حالة كل جدول: RLS وFORCE RLS والمالك ونص ACL الخام
CREATE TABLE IF NOT EXISTS rls_backup.block_b_table_state (
  batch text NOT NULL,
  tablename text NOT NULL,
  rls_enabled boolean NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch, tablename)
);
ALTER TABLE rls_backup.block_b_table_state
  ADD COLUMN IF NOT EXISTS rls_forced boolean,
  ADD COLUMN IF NOT EXISTS table_owner text,
  ADD COLUMN IF NOT EXISTS relacl_is_null boolean,
  ADD COLUMN IF NOT EXISTS relacl_text text;

-- السياسات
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

-- صلاحيات الجداول من pg_class.relacl (كل الأدوار، مع المانح وGRANT OPTION)
CREATE TABLE IF NOT EXISTS rls_backup.block_b_table_acl (
  batch text NOT NULL,
  tablename text NOT NULL,
  grantor text NOT NULL,
  grantee text NOT NULL,
  privilege_type text NOT NULL,
  is_grantable boolean NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (batch, tablename, grantor, grantee, privilege_type)
);

-- علامة الاكتمال: لا تُكتب إلا بعد نجاح كل التحققات
CREATE TABLE IF NOT EXISTS rls_backup.block_b_snapshots (
  batch text PRIMARY KEY,
  table_count int NOT NULL,
  policy_count int NOT NULL,
  acl_count int NOT NULL,
  client_acl_count int NOT NULL,
  forced_count int NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON ALL TABLES IN SCHEMA rls_backup FROM PUBLIC, anon, authenticated;

DO $snapshot_b1$
DECLARE
  expected_tables   constant text[] := ARRAY[
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
  ];
  expected_policies constant int := 26;
  t            text;
  missing      text[] := '{}';
  not_table    text[] := '{}';
  n_live_pol   int;
  n_state      int;
  n_forced     int;
  n_pol        int;
  n_acl        int;
  n_client_acl int;
  no_acl       text[];
BEGIN
  -- 1) لقطة مكتملة سابقًا؟ لا نكتب فوقها
  IF EXISTS (SELECT 1 FROM rls_backup.block_b_snapshots WHERE batch = 'b1') THEN
    RAISE NOTICE 'B1 snapshot already complete — skipped (original snapshot kept).';
    RETURN;
  END IF;

  -- 2) صفوف b1 بدون علامة اكتمال = لقطة قديمة/ناقصة؛ نتوقف ولا نلمسها
  IF EXISTS (SELECT 1 FROM rls_backup.block_b_table_state WHERE batch = 'b1')
     OR EXISTS (SELECT 1 FROM rls_backup.block_b_policies  WHERE batch = 'b1')
     OR EXISTS (SELECT 1 FROM rls_backup.block_b_table_acl WHERE batch = 'b1') THEN
    RAISE EXCEPTION 'B1 snapshot NOT saved: incomplete earlier b1 rows exist without completion marker. Nothing changed — send this message before continuing.';
  END IF;

  -- 3) التحقق من وجود الجداول الـ12 كجداول فعلية قبل أي حفظ
  FOREACH t IN ARRAY expected_tables LOOP
    IF to_regclass(format('public.%I', t)) IS NULL THEN
      missing := missing || t;
    ELSIF NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = t AND c.relkind IN ('r', 'p')
    ) THEN
      not_table := not_table || t;
    END IF;
  END LOOP;

  IF cardinality(missing) > 0 OR cardinality(not_table) > 0 THEN
    RAISE EXCEPTION 'B1 snapshot NOT saved: missing tables %, not ordinary tables %', missing, not_table;
  END IF;

  -- 4) عدد السياسات الحي لازم يطابق B1-1
  SELECT count(*) INTO n_live_pol
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename::text = ANY (expected_tables);

  IF n_live_pol <> expected_policies THEN
    RAISE EXCEPTION 'B1 snapshot NOT saved: found % live policies, expected %', n_live_pol, expected_policies;
  END IF;

  -- 5) الحفظ (قراءة فقط من الجداول الأصلية)
  INSERT INTO rls_backup.block_b_table_state
    (batch, tablename, rls_enabled, rls_forced, table_owner, relacl_is_null, relacl_text)
  SELECT 'b1', c.relname::text, c.relrowsecurity, c.relforcerowsecurity,
         pg_get_userbyid(c.relowner)::text, c.relacl IS NULL, c.relacl::text
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname::text = ANY (expected_tables);

  INSERT INTO rls_backup.block_b_policies
    (batch, tablename, policyname, permissive, roles, cmd, qual, with_check)
  SELECT 'b1', p.tablename::text, p.policyname::text, p.permissive, p.roles, p.cmd, p.qual, p.with_check
  FROM pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename::text = ANY (expected_tables);

  INSERT INTO rls_backup.block_b_table_acl
    (batch, tablename, grantor, grantee, privilege_type, is_grantable)
  SELECT 'b1', c.relname::text,
         pg_get_userbyid(a.grantor)::text,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END,
         a.privilege_type, a.is_grantable
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
  WHERE n.nspname = 'public' AND c.relname::text = ANY (expected_tables);

  -- 6) التحقق مما حُفظ فعلًا
  SELECT count(*), count(*) FILTER (WHERE rls_forced)
    INTO n_state, n_forced
  FROM rls_backup.block_b_table_state WHERE batch = 'b1';

  SELECT count(*) INTO n_pol FROM rls_backup.block_b_policies WHERE batch = 'b1';

  SELECT count(*), count(*) FILTER (WHERE grantee IN ('anon', 'authenticated', 'PUBLIC'))
    INTO n_acl, n_client_acl
  FROM rls_backup.block_b_table_acl WHERE batch = 'b1';

  SELECT array_agg(s.tablename) INTO no_acl
  FROM rls_backup.block_b_table_state s
  WHERE s.batch = 'b1'
    AND NOT EXISTS (SELECT 1 FROM rls_backup.block_b_table_acl g
                    WHERE g.batch = 'b1' AND g.tablename = s.tablename);

  IF n_state <> cardinality(expected_tables) THEN
    RAISE EXCEPTION 'B1 snapshot NOT saved: % table states, expected %', n_state, cardinality(expected_tables);
  END IF;
  IF n_pol <> expected_policies THEN
    RAISE EXCEPTION 'B1 snapshot NOT saved: % policies saved, expected %', n_pol, expected_policies;
  END IF;
  IF no_acl IS NOT NULL THEN
    RAISE EXCEPTION 'B1 snapshot NOT saved: no ACL rows for %', no_acl;
  END IF;
  IF EXISTS (SELECT 1 FROM rls_backup.block_b_table_state
             WHERE batch = 'b1' AND (rls_forced IS NULL OR relacl_is_null IS NULL)) THEN
    RAISE EXCEPTION 'B1 snapshot NOT saved: FORCE RLS / ACL state not captured';
  END IF;

  -- 7) علامة الاكتمال
  INSERT INTO rls_backup.block_b_snapshots
    (batch, table_count, policy_count, acl_count, client_acl_count, forced_count)
  VALUES ('b1', n_state, n_pol, n_acl, n_client_acl, n_forced);

  RAISE NOTICE 'B1 snapshot saved: % tables, % policies, % ACL entries (% for anon/authenticated/PUBLIC), % with FORCE RLS.',
    n_state, n_pol, n_acl, n_client_acl, n_forced;
END
$snapshot_b1$;

-- عرض النتيجة في تبويب Results (قراءة فقط)
SELECT * FROM rls_backup.block_b_snapshots WHERE batch = 'b1';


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

-- 3) صلاحيات anon/authenticated/PUBLIC على الجداول القديمة (من relacl مباشرة)
--    المتوقع: لا صفوف إطلاقًا. أي صف هنا = صلاحية لم تُسحب.
SELECT c.relname AS table_name,
       CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END AS grantee,
       string_agg(a.privilege_type, ', ' ORDER BY a.privilege_type) AS privileges
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
WHERE n.nspname = 'public'
  AND c.relname = ANY (ARRAY[
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'])
  AND (a.grantee = 0 OR pg_get_userbyid(a.grantee) IN ('anon', 'authenticated'))
GROUP BY 1, 2
ORDER BY 1, 2;

-- 4) تأكيد وجود لقطة التراجع مكتملة (علامة الاكتمال + جدول الصلاحيات)
SELECT s.batch, s.table_count, s.policy_count, s.acl_count, s.client_acl_count, s.forced_count, s.completed_at,
       (SELECT count(*) FROM rls_backup.block_b_table_state st WHERE st.batch = s.batch) AS state_rows,
       (SELECT count(*) FROM rls_backup.block_b_policies   p  WHERE p.batch  = s.batch) AS policy_rows,
       (SELECT count(*) FROM rls_backup.block_b_table_acl  g  WHERE g.batch  = s.batch) AS acl_rows
FROM rls_backup.block_b_snapshots s
ORDER BY s.batch;
