-- -----------------------------------------------------------------------------------
-- Block B — الدفعة الثانية (B2): تشديد RLS على الجداول الحسّاسة
-- الجداول (5): profiles, user_roles, payments, sales_invoices, mobile_app_settings
--
-- اقرأ قبل التنفيذ:
-- 1) نفّذ الدفعة الأولى B1 أولًا (20261227010000_block_b1_legacy_lockdown.sql) وتأكد من تحققها.
-- 2) الملف مقسوم إلى 9 كتل مستقلة. نفّذها بالترتيب:
--    B2-1 (فحص prerequisites) ← B2-2 (لقطة) ← B2-3..B2-7 (جدول لكل كتلة) ← B2-8 (صلاحيات دوال) ← B2-9 (تحقق).
--    كل كتلة تُنفَّذ وحدها؛ لو فشلت كتلة جدول لا تتأثر الجداول الأخرى، ويمكن إعادة تشغيلها.
-- 3) الكتلة B2-2 تأخذ لقطة من السياسات والصلاحيات الحالية في rls_backup (batch = 'b2').
--    سكربت التراجع supabase/rollbacks/20261227010000_block_b_rollback.sql يعتمد عليها.
--    اللقطة b2 لا تكتب فوق نفسها لو أعدت تشغيل الكتلة، ولا تُعتبر مكتملة إلا بصف في block_b_snapshots.
-- 4) القرارات مبنية على استدعاءات الكود الفعلية في src/ و supabase/functions/ (فُحصت):
--    - profiles: قراءة الذات + admin/staff. upsert الذات في account/profile.tsx (insert/update للذات).
--      لا DELETE: حذف الموظفين عبر admin-delete-employee / service_role.
--    - user_roles: قراءة صف المستخدم نفسه + admin/staff. لا كتابة مباشرة.
--    - payments: العميل يرى دفعاته (user_id أو عبر orders المملوكة) ويدخل دفعة pending لطلبه فقط
--      (نفس order_id وtracking_code وamount>0 وإيصال <= 3MB كما في pay.tsx). الاعتماد/الرفض لـ admin/staff. لا DELETE.
--    - sales_invoices: قراءة admin أو finance/view أو صاحب الفاتورة/طلبها (account/invoices.tsx).
--      الإصدار admin فقط، التعديل finance/manage، الحذف finance/delete (current_user_has_permission).
--    - mobile_app_settings: قراءة عامة مقصودة (إعدادات التطبيق)، والكتابة admin فقط؛
--      تُزال السياسة المنحرفة التي كانت تسمح لكل مسجّل بالتعديل.
-- 5) لا يُحذف أي بيانات. جدول orders لا تُلمس سياساته هنا (مُطبَّقة في ترحيل 20261225010000)،
--    لكن B2-1 تتحقق من أن RLS مفعّلة عليه فعليًا في الإنتاج قبل أي تغيير.
-- 6) الفهارس الجديدة (payments_order_id_idx, sales_invoices_order_id_idx,
--    sales_invoices_tracking_code_idx) تبقى بعد التراجع؛ وجودها غير ضار.
-- -----------------------------------------------------------------------------------


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-1 من 10 — فحص تمهيدي (قراءة فقط): يتوقف بخطأ واضح إن نقص أي متطلب
-- ███████████████████████████████████████████████████████████████████████████████
DO $preflight_b2$
DECLARE
  missing text[] := ARRAY[]::text[];
  needed_table text;
  needed_cols text[] := ARRAY[
    'profiles.id',
    'user_roles.user_id',
    'user_roles.role',
    'payments.order_id',
    'payments.tracking_code',
    'payments.reviewed_at',
    'payments.receipt_image',
    'payments.user_id',
    'payments.amount',
    'payments.status',
    'sales_invoices.order_id',
    'sales_invoices.tracking_code',
    'sales_invoices.user_id',
    'orders.id',
    'orders.user_id',
    'orders.tracking_code'
  ];
  col text;
  orders_policies int;
BEGIN
  FOREACH needed_table IN ARRAY ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings', 'orders'
  ]
  LOOP
    IF to_regclass('public.' || quote_ident(needed_table)) IS NULL THEN
      missing := missing || ('TABLE ' || needed_table);
    END IF;
  END LOOP;

  IF to_regprocedure('public.has_role(uuid,public.app_role)') IS NULL THEN
    missing := missing || 'FUNCTION public.has_role(uuid,app_role)';
  END IF;
  IF to_regprocedure('public.current_user_has_permission(text,text)') IS NULL THEN
    missing := missing || 'FUNCTION public.current_user_has_permission(text,text)';
  END IF;

  FOREACH col IN ARRAY needed_cols LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = split_part(col, '.', 1)
        AND column_name = split_part(col, '.', 2)
    ) THEN
      missing := missing || ('COLUMN ' || col);
    END IF;
  END LOOP;

  -- تأكيد أن RLS على orders مفعّلة في الإنتاج (وليست افتراضًا) قبل بناء سياسات تعتمد عليها.
  IF to_regclass('public.orders') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'orders' AND c.relrowsecurity
    ) THEN
      missing := missing || 'ORDERS RLS NOT ENABLED (apply 20261225010000 first)';
    END IF;

    SELECT count(*) INTO orders_policies FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'orders';
    IF coalesce(orders_policies, 0) = 0 THEN
      missing := missing || 'ORDERS has no policies';
    END IF;
  END IF;

  IF to_regprocedure('public.has_role(uuid,public.app_role)') IS NOT NULL THEN
    IF NOT has_function_privilege('authenticated', 'public.has_role(uuid,public.app_role)', 'execute') THEN
      missing := missing || 'EXECUTE public.has_role for authenticated';
    END IF;
  END IF;
  IF to_regprocedure('public.current_user_has_permission(text,text)') IS NOT NULL THEN
    IF NOT has_function_privilege('authenticated', 'public.current_user_has_permission(text,text)', 'execute') THEN
      missing := missing || 'EXECUTE public.current_user_has_permission for authenticated';
    END IF;
  END IF;

  IF array_length(missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'B2 preflight failed — missing: %', array_to_string(missing, ', ');
  END IF;

  RAISE NOTICE 'B2 preflight PASSED. orders RLS enabled in production with % policies.', orders_policies;
END
$preflight_b2$;


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-2 من 10 — أخذ اللقطة قبل التغيير (rls_backup، batch = b2)
-- ███████████████████████████████████████████████████████████████████████████████
-- نفس بنية اللقطة التي حفظتها B1-2 بالضبط (تُستخدم نفس الجداول مع batch = 'b2')
CREATE SCHEMA IF NOT EXISTS rls_backup;
REVOKE ALL ON SCHEMA rls_backup FROM PUBLIC, anon, authenticated;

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

DO $snapshot_b2$
DECLARE
  expected_tables constant text[] := ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings'
  ];
  t            text;
  missing      text[] := '{}';
  not_table    text[] := '{}';
  n_state      int;
  n_forced     int;
  n_pol        int;
  n_acl        int;
  n_client_acl int;
  no_acl       text[];
BEGIN
  IF EXISTS (SELECT 1 FROM rls_backup.block_b_snapshots WHERE batch = 'b2') THEN
    RAISE NOTICE 'B2 snapshot already complete — skipped (original snapshot kept).';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM rls_backup.block_b_table_state WHERE batch = 'b2')
     OR EXISTS (SELECT 1 FROM rls_backup.block_b_policies  WHERE batch = 'b2')
     OR EXISTS (SELECT 1 FROM rls_backup.block_b_table_acl WHERE batch = 'b2') THEN
    RAISE EXCEPTION 'B2 snapshot NOT saved: incomplete earlier b2 rows exist without completion marker. Nothing changed — send this message before continuing.';
  END IF;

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
    RAISE EXCEPTION 'B2 snapshot NOT saved: missing tables %, not ordinary tables %', missing, not_table;
  END IF;

  INSERT INTO rls_backup.block_b_table_state
    (batch, tablename, rls_enabled, rls_forced, table_owner, relacl_is_null, relacl_text)
  SELECT 'b2', c.relname::text, c.relrowsecurity, c.relforcerowsecurity,
         pg_get_userbyid(c.relowner)::text, c.relacl IS NULL, c.relacl::text
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname::text = ANY (expected_tables);

  INSERT INTO rls_backup.block_b_policies
    (batch, tablename, policyname, permissive, roles, cmd, qual, with_check)
  SELECT 'b2', p.tablename::text, p.policyname::text, p.permissive, p.roles, p.cmd, p.qual, p.with_check
  FROM pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename::text = ANY (expected_tables);

  INSERT INTO rls_backup.block_b_table_acl
    (batch, tablename, grantor, grantee, privilege_type, is_grantable)
  SELECT 'b2', c.relname::text,
         pg_get_userbyid(a.grantor)::text,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END,
         a.privilege_type, a.is_grantable
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
  WHERE n.nspname = 'public' AND c.relname::text = ANY (expected_tables);

  SELECT count(*), count(*) FILTER (WHERE rls_forced)
    INTO n_state, n_forced
  FROM rls_backup.block_b_table_state WHERE batch = 'b2';

  SELECT count(*) INTO n_pol FROM rls_backup.block_b_policies WHERE batch = 'b2';

  SELECT count(*), count(*) FILTER (WHERE grantee IN ('anon', 'authenticated', 'PUBLIC'))
    INTO n_acl, n_client_acl
  FROM rls_backup.block_b_table_acl WHERE batch = 'b2';

  SELECT array_agg(s.tablename) INTO no_acl
  FROM rls_backup.block_b_table_state s
  WHERE s.batch = 'b2'
    AND NOT EXISTS (SELECT 1 FROM rls_backup.block_b_table_acl g
                    WHERE g.batch = 'b2' AND g.tablename = s.tablename);

  IF n_state <> cardinality(expected_tables) THEN
    RAISE EXCEPTION 'B2 snapshot NOT saved: % table states, expected %', n_state, cardinality(expected_tables);
  END IF;
  IF n_pol = 0 THEN
    RAISE EXCEPTION 'B2 snapshot NOT saved: 0 policies captured — snapshot looks incomplete';
  END IF;
  IF no_acl IS NOT NULL THEN
    RAISE EXCEPTION 'B2 snapshot NOT saved: no ACL rows for %', no_acl;
  END IF;
  IF EXISTS (SELECT 1 FROM rls_backup.block_b_table_state
             WHERE batch = 'b2' AND (rls_forced IS NULL OR relacl_is_null IS NULL)) THEN
    RAISE EXCEPTION 'B2 snapshot NOT saved: FORCE RLS / ACL state not captured';
  END IF;

  INSERT INTO rls_backup.block_b_snapshots
    (batch, table_count, policy_count, acl_count, client_acl_count, forced_count)
  VALUES ('b2', n_state, n_pol, n_acl, n_client_acl, n_forced);

  RAISE NOTICE 'B2 snapshot saved: % tables, % policies, % ACL entries (% for anon/authenticated/PUBLIC), % with FORCE RLS.',
    n_state, n_pol, n_acl, n_client_acl, n_forced;
END
$snapshot_b2$;

SELECT * FROM rls_backup.block_b_snapshots WHERE batch = 'b2';


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-3 من 10 — profiles: قراءة الذات أو admin/staff، كتابة الذات فقط (upsert)
-- ███████████████████████████████████████████████████████████████████████████████
DO $profiles_drop$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT policyname FROM pg_policies
             WHERE schemaname = 'public' AND tablename = 'profiles' ORDER BY policyname LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', pol.policyname);
  END LOOP;
END
$profiles_drop$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;

CREATE POLICY profiles_select_self_or_admin_staff
ON public.profiles FOR SELECT TO authenticated
USING (
  id = auth.uid()
  OR public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
);

CREATE POLICY profiles_insert_self
ON public.profiles FOR INSERT TO authenticated
WITH CHECK (id = auth.uid());

CREATE POLICY profiles_update_self
ON public.profiles FOR UPDATE TO authenticated
USING (id = auth.uid())
WITH CHECK (id = auth.uid());


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-4 من 10 — user_roles: قراءة صف المستخدم نفسه أو admin/staff. لا كتابة مباشرة.
-- ███████████████████████████████████████████████████████████████████████████████
DO $user_roles_drop$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT policyname FROM pg_policies
             WHERE schemaname = 'public' AND tablename = 'user_roles' ORDER BY policyname LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.user_roles', pol.policyname);
  END LOOP;
END
$user_roles_drop$;

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_roles TO authenticated;
GRANT ALL ON TABLE public.user_roles TO service_role;

CREATE POLICY user_roles_select_self_or_admin_staff
ON public.user_roles FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
);


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-5 من 10 — payments: العميل يرى/ينشئ دفعاته فقط؛ الاعتماد والرفض admin/staff
-- ███████████████████████████████████████████████████████████████████████████████
DO $payments_drop$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT policyname FROM pg_policies
             WHERE schemaname = 'public' AND tablename = 'payments' ORDER BY policyname LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.payments', pol.policyname);
  END LOOP;
END
$payments_drop$;

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.payments TO authenticated;
GRANT ALL ON TABLE public.payments TO service_role;

CREATE INDEX IF NOT EXISTS payments_order_id_idx ON public.payments (order_id);

CREATE POLICY payments_select_own_or_admin_staff
ON public.payments FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
  OR user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = payments.order_id AND o.user_id = auth.uid()
  )
);

CREATE POLICY payments_insert_own_pending
ON public.payments FOR INSERT TO authenticated
WITH CHECK (
  user_id = auth.uid()
  AND status = 'pending'
  AND reviewed_at IS NULL
  AND amount > 0
  AND char_length(coalesce(receipt_image::text, '')) <= 3000000
  AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = payments.order_id
      AND o.user_id = auth.uid()
      AND o.tracking_code = payments.tracking_code
  )
);

CREATE POLICY payments_insert_admin_staff
ON public.payments FOR INSERT TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
);

CREATE POLICY payments_update_admin_staff
ON public.payments FOR UPDATE TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
)
WITH CHECK (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
);


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-6 من 10 — sales_invoices: الإصدار admin، التعديل finance/manage، الحذف finance/delete
-- ███████████████████████████████████████████████████████████████████████████████
DO $sales_invoices_drop$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT policyname FROM pg_policies
             WHERE schemaname = 'public' AND tablename = 'sales_invoices' ORDER BY policyname LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.sales_invoices', pol.policyname);
  END LOOP;
END
$sales_invoices_drop$;

ALTER TABLE public.sales_invoices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sales_invoices FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_invoices TO authenticated;
GRANT ALL ON TABLE public.sales_invoices TO service_role;

CREATE INDEX IF NOT EXISTS sales_invoices_order_id_idx ON public.sales_invoices (order_id);
CREATE INDEX IF NOT EXISTS sales_invoices_tracking_code_idx ON public.sales_invoices (tracking_code);

CREATE POLICY sales_invoices_select_own_or_finance
ON public.sales_invoices FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.current_user_has_permission('finance', 'view')
  OR user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.user_id = auth.uid()
      AND (
        o.id = sales_invoices.order_id
        OR (sales_invoices.tracking_code IS NOT NULL AND o.tracking_code = sales_invoices.tracking_code)
      )
  )
);

CREATE POLICY sales_invoices_insert_admin_only
ON public.sales_invoices FOR INSERT TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY sales_invoices_update_finance_manage
ON public.sales_invoices FOR UPDATE TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.current_user_has_permission('finance', 'manage')
)
WITH CHECK (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.current_user_has_permission('finance', 'manage')
);

CREATE POLICY sales_invoices_delete_finance_delete
ON public.sales_invoices FOR DELETE TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.current_user_has_permission('finance', 'delete')
);


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-7 من 10 — mobile_app_settings: قراءة عامة مقصودة، والكتابة admin فقط
-- (تُزال السياسة المنحرفة التي كانت تسمح لكل مسجّل بالتعديل)
-- ███████████████████████████████████████████████████████████████████████████████
DO $mobile_app_settings_drop$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT policyname FROM pg_policies
             WHERE schemaname = 'public' AND tablename = 'mobile_app_settings' ORDER BY policyname LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.mobile_app_settings', pol.policyname);
  END LOOP;
END
$mobile_app_settings_drop$;

ALTER TABLE public.mobile_app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mobile_app_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.mobile_app_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.mobile_app_settings TO authenticated;
GRANT ALL ON TABLE public.mobile_app_settings TO service_role;

CREATE POLICY mobile_app_settings_public_read
ON public.mobile_app_settings FOR SELECT TO anon, authenticated
USING (true);

CREATE POLICY mobile_app_settings_admin_insert
ON public.mobile_app_settings FOR INSERT TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY mobile_app_settings_admin_update
ON public.mobile_app_settings FOR UPDATE TO authenticated
USING (public.has_role(auth.uid(), 'admin'::public.app_role))
WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-8 من 10 — تأكيد صلاحيات تنفيذ الدوال المستخدمة داخل السياسات
-- ███████████████████████████████████████████████████████████████████████████████
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_has_permission(text, text) TO authenticated;


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-9 من 10 — تحقق: سياسات الجداول الخمسة (نفّذ كل استعلام لحاله)
-- المتوقع: 4 لـ profiles، 1 لـ user_roles، 4 لـ payments، 4 لـ sales_invoices، 3 لـ mobile_app_settings.
-- ███████████████████████████████████████████████████████████████████████████████
SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = ANY (ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings'])
ORDER BY tablename, cmd, policyname;


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة B2-10 من 10 — تحقق: لا سياسة مفتوحة (using/with check = true أو anon/public)
-- متبقية على جداول Block B كلها إلا قراءة mobile_app_settings العامة.
-- المتوقع: صف واحد فقط (mobile_app_settings_public_read).
-- ███████████████████████████████████████████████████████████████████████████████
SELECT tablename, policyname, cmd, roles::text AS roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = ANY (ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings',
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'])
  AND (
    regexp_replace(coalesce(qual, ''), '\s', '', 'g') IN ('true', '(true)')
    OR regexp_replace(coalesce(with_check, ''), '\s', '', 'g') IN ('true', '(true)')
    OR array_to_string(roles, ',') ~ '(^|,)(anon|public)(,|$)'
  )
ORDER BY tablename, policyname;

-- RLS مفعّلة على الجداول الخمسة + orders، وصلاحيات anon/authenticated على الحسّاسة
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
  AND c.relname = ANY (ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings', 'orders'])
ORDER BY c.relname;

SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name = ANY (ARRAY['profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings'])
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;
