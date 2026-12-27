-- -----------------------------------------------------------------------------------
-- Block B — سكربت التراجع (Rollback) للدفعتين B1 و B2
--
-- كيف يعمل:
-- * يقرأ اللقطات المحفوظة في rls_backup (أخذتها الكتلتان B1-2 و B2-2 قبل أي تغيير):
--   - block_b_table_state: هل كانت RLS مفعّلة على كل جدول.
--   - block_b_policies: كل سياسة كانت موجودة (الاسم، الأمر، الأدوار، USING، WITH CHECK).
--   - block_b_grants: صلاحيات anon/authenticated/PUBLIC على كل جدول.
-- * لكل دفعة: يحذف السياسات الحالية على جداولها، يعيد السياسات الأصلية كما كانت،
--   يعيد الصلاحيات الأصلية، ويعيد حالة RLS الأصلية.
--
-- الكتل (نفّذ كل كتلة لحالها):
--   R-1: تراجع الدفعة الثانية (profiles, user_roles, payments, sales_invoices, mobile_app_settings)
--   R-2: تراجع الدفعة الأولى (الجداول القديمة الاثنا عشر)
--   R-3: تحقق (قراءة فقط)
-- يمكن تنفيذ R-1 أو R-2 وحدهما (مثلًا تراجع الدفعة الثانية فقط مع إبقاء الأولى).
--
-- ملاحظات:
-- * لا يُحذف أي بيانات؛ تراجع السياسات والصلاحيات فقط.
-- * الفهارس التي أنشأتها الدفعة الثانية تبقى (وجودها غير ضار).
-- * GRANT EXECUTE على الدوال يبقى كما هو (كان موجودًا أصلًا، وتأكدت منه B2-1).
-- * إن لم تكن اللقطة موجودة ترفض الكتلة التنفيذ برسالة واضحة بدلًا من تخمين الحالة القديمة.
-- * لا تحذف schema rls_backup إلا بعد أن تطمئن أن كل شيء مستقر.
-- -----------------------------------------------------------------------------------


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة R-1 — تراجع الدفعة الثانية (B2)
-- ███████████████████████████████████████████████████████████████████████████████
DO $rollback_b2$
DECLARE
  pol record;
  p record;
  g record;
  s record;
  roles_csv text;
  n_policies int := 0;
  n_grants int := 0;
BEGIN
  IF to_regclass('rls_backup.block_b_table_state') IS NULL
     OR NOT EXISTS (SELECT 1 FROM rls_backup.block_b_table_state WHERE batch = 'b2') THEN
    RAISE EXCEPTION 'No snapshot found for batch b2 — cannot roll back.';
  END IF;

  -- 1) إزالة السياسات الحالية على جداول الدفعة الثانية
  FOR s IN SELECT tablename FROM rls_backup.block_b_table_state WHERE batch = 'b2' ORDER BY tablename LOOP
    FOR pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = s.tablename
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, s.tablename);
    END LOOP;
  END LOOP;

  -- 2) إعادة إنشاء السياسات الأصلية من اللقطة
  FOR p IN
    SELECT * FROM rls_backup.block_b_policies
    WHERE batch = 'b2'
    ORDER BY tablename, policyname
  LOOP
    SELECT string_agg(quote_ident(r.role::text), ', ')
      INTO roles_csv
      FROM unnest(p.roles) AS r(role);

    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s',
      p.policyname,
      p.tablename,
      p.permissive,
      p.cmd,
      roles_csv,
      CASE WHEN p.qual IS NOT NULL THEN ' USING (' || p.qual || ')' ELSE '' END,
      CASE WHEN p.with_check IS NOT NULL THEN ' WITH CHECK (' || p.with_check || ')' ELSE '' END
    );
    n_policies := n_policies + 1;
  END LOOP;

  -- 3) إعادة صلاحيات الجداول كما كانت
  FOR s IN SELECT tablename FROM rls_backup.block_b_table_state WHERE batch = 'b2' ORDER BY tablename LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', s.tablename);
  END LOOP;

  FOR g IN SELECT * FROM rls_backup.block_b_grants WHERE batch = 'b2' LOOP
    EXECUTE format(
      'GRANT %s ON TABLE public.%I TO %s',
      g.privilege_type,
      g.tablename,
      CASE WHEN g.grantee = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(g.grantee) END
    );
    n_grants := n_grants + 1;
  END LOOP;

  -- 4) إعادة حالة RLS على كل جدول
  FOR s IN SELECT * FROM rls_backup.block_b_table_state WHERE batch = 'b2' ORDER BY tablename LOOP
    EXECUTE format(
      'ALTER TABLE public.%I %s ROW LEVEL SECURITY',
      s.tablename,
      CASE WHEN s.rls_enabled THEN 'ENABLE' ELSE 'DISABLE' END
    );
  END LOOP;

  RAISE NOTICE 'B2 rollback done: % policies restored, % grants restored.', n_policies, n_grants;
END
$rollback_b2$;


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة R-2 — تراجع الدفعة الأولى (B1)
-- ███████████████████████████████████████████████████████████████████████████████
DO $rollback_b1$
DECLARE
  pol record;
  p record;
  g record;
  s record;
  roles_csv text;
  n_policies int := 0;
  n_grants int := 0;
BEGIN
  IF to_regclass('rls_backup.block_b_table_state') IS NULL
     OR NOT EXISTS (SELECT 1 FROM rls_backup.block_b_table_state WHERE batch = 'b1') THEN
    RAISE EXCEPTION 'No snapshot found for batch b1 — cannot roll back.';
  END IF;

  -- 1) إزالة السياسات الحالية على جداول الدفعة الأولى
  FOR s IN SELECT tablename FROM rls_backup.block_b_table_state WHERE batch = 'b1' ORDER BY tablename LOOP
    FOR pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = s.tablename
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, s.tablename);
    END LOOP;
  END LOOP;

  -- 2) إعادة إنشاء السياسات الأصلية من اللقطة
  FOR p IN
    SELECT * FROM rls_backup.block_b_policies
    WHERE batch = 'b1'
    ORDER BY tablename, policyname
  LOOP
    SELECT string_agg(quote_ident(r.role::text), ', ')
      INTO roles_csv
      FROM unnest(p.roles) AS r(role);

    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s',
      p.policyname,
      p.tablename,
      p.permissive,
      p.cmd,
      roles_csv,
      CASE WHEN p.qual IS NOT NULL THEN ' USING (' || p.qual || ')' ELSE '' END,
      CASE WHEN p.with_check IS NOT NULL THEN ' WITH CHECK (' || p.with_check || ')' ELSE '' END
    );
    n_policies := n_policies + 1;
  END LOOP;

  -- 3) إعادة صلاحيات الجداول كما كانت
  FOR s IN SELECT tablename FROM rls_backup.block_b_table_state WHERE batch = 'b1' ORDER BY tablename LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', s.tablename);
  END LOOP;

  FOR g IN SELECT * FROM rls_backup.block_b_grants WHERE batch = 'b1' LOOP
    EXECUTE format(
      'GRANT %s ON TABLE public.%I TO %s',
      g.privilege_type,
      g.tablename,
      CASE WHEN g.grantee = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(g.grantee) END
    );
    n_grants := n_grants + 1;
  END LOOP;

  -- 4) إعادة حالة RLS على كل جدول
  FOR s IN SELECT * FROM rls_backup.block_b_table_state WHERE batch = 'b1' ORDER BY tablename LOOP
    EXECUTE format(
      'ALTER TABLE public.%I %s ROW LEVEL SECURITY',
      s.tablename,
      CASE WHEN s.rls_enabled THEN 'ENABLE' ELSE 'DISABLE' END
    );
  END LOOP;

  RAISE NOTICE 'B1 rollback done: % policies restored, % grants restored.', n_policies, n_grants;
END
$rollback_b1$;


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة R-3 — تحقق بعد التراجع (قراءة فقط)
-- قارن النتيجة بلقطة block_b_policies: يجب أن تتطابق أسماء السياسات لكل جدول.
-- ███████████████████████████████████████████████████████████████████████████████

-- 1) السياسات الحالية مقابل اللقطة لكل جدول في الدفعتين
SELECT coalesce(l.batch, c.batch) AS batch,
       coalesce(l.tablename, c.tablename) AS tablename,
       l.policies_in_snapshot,
       c.policies_now
FROM (
  SELECT batch, tablename, count(*) AS policies_in_snapshot
  FROM rls_backup.block_b_policies
  GROUP BY batch, tablename
) l
FULL JOIN (
  SELECT CASE WHEN tablename IN ('profiles','user_roles','payments','sales_invoices','mobile_app_settings')
              THEN 'b2' ELSE 'b1' END AS batch,
         tablename,
         count(*) AS policies_now
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = ANY (ARRAY[
      'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings',
      'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
      'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'])
  GROUP BY 1, tablename
) c ON c.batch = l.batch AND c.tablename = l.tablename
ORDER BY 1, 2;

-- 2) تفاصيل السياسات الحالية للجداول المستهدفة
SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = ANY (ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings',
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'])
ORDER BY tablename, policyname;
