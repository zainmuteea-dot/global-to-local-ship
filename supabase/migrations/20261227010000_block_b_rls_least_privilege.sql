-- Block B — إصلاح السياسات المفتوحة (RLS least-privilege) للجداول الحسّاسة والقديمة.
-- شغّل هذا الملف يدويًا في Supabase SQL Editor (الإنتاج) بعد قراءة الملاحظات أدناه.
-- لا يحذف بيانات ولا يعيد تسمية أعمدة؛ يبدّل السياسات وصلاحيات الجدول فقط.
--
-- لماذا هذه الشكل:
-- * كل جدول مستهدف تُحذف سياساته القديمة كلها أولًا (بأسمائها الإنتاجية التي أظهرها فحص
--   pg_policies، ثم حلقة عامة تلتقط أي سياسة منحرفة إضافية) ثم تُنشأ المجموعة الصحيحة فقط،
--   فلا تبقى سياسة permissive قديمة تتحد بـ OR مع الجديدة.
-- * القرارات مبنية على استدعاءات الكود الفعلية في src/ و supabase/functions/ (فُحصت):
--   - profiles: قراءة الذات فقط + admin/staff (لوحة العملاء، تقارير العملاء، إشعارات SMS).
--     لا كتابة إدارية مباشرة: admin-customers/admin-create-employee تستخدمان service_role.
--   - user_roles: قراءة صف المستخدم نفسه + admin/staff. لا كتابة للمستخدم (حماية آخر admin تبقى).
--   - payments: قراءة المالِك عبر user_id أو عبر orders المملوكة، وكل الصفوف لـ admin/staff.
--     الإدخال: العميل يُدخل دفعة pending لطلبه فقط بنفس tracking_code وحد حجم الإيصال؛ admin/staff
--     يُدخلون بحرية. التعديل (approve/reject في payments.tsx) لـ admin/staff فقط. لا DELETE.
--   - sales_invoices: قراءة admin أو finance/view أو صاحب الفاتورة/طلبها. الإصدار admin فقط
--     (كما في sales-invoices.tsx)، التعديل finance/manage، الحذف finance/delete — عبر نفس دالة
--     current_user_has_permission التي يستدعيها checkPermission في اللوحة.
--   - mobile_app_settings: قراءة عامة (إعدادات التطبيق)، وinsert/update لـ admin فقط
--     (كما في ترحيل 20261208010000)؛ السياسة المنحرفة التي سمحت لكل مسجّل بالتعديل تُحذف.
--   - الجداول القديمة غير المستخدمة في أي مكان بالكود/الترحيلات/الدوال
--     (clients, customers, employees, favorites, funds, invoices, messages, prices,
--      properties, shipments, vouchers, sidebar_buttons): تُقفل تمامًا لـ anon/authenticated
--     (RLS بلا سياسات + سحب كل الصلاحيات). service_role والدوال الأمنية الداخلية تعمل كالمعتاد.
--     إن كان تطبيق جوال خارجي يقرأ prices/properties/favorites/messages مباشرة بمفتاح anon،
--     فأخبرني لإضافة قراءة آمنة مخصصة له بدل الإغلاق الكامل.
-- * الجداول التي لم تظهر في Block B أو ظهرت بقراءة عامة مقصودة (products, storefront_*, merchant_*,
--   offer_page_products, site_ticker_messages, international_products, orders) لا تُلمس هنا.
-- * ملف المسودة supabase/migrations/<timestamp>_sales-invoices-rls.sql (إن أردت تشغيله) متوافق:
--   يشدّد current_user_has_permission للماليات، وهذا الترحيل يستدعي الدالة نفسها في السياسات.

BEGIN;

-- =====================================================================================
-- 0) فحص تمهيدي: إن نقص أي جدول/عمود/دالة مطلوبة يتوقف الترحيل قبل أي تغيير.
-- =====================================================================================
DO $preflight$
DECLARE
  missing text[] := ARRAY[]::text[];
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN missing := missing || 'TABLE profiles'; END IF;
  IF to_regclass('public.user_roles') IS NULL THEN missing := missing || 'TABLE user_roles'; END IF;
  IF to_regclass('public.payments') IS NULL THEN missing := missing || 'TABLE payments'; END IF;
  IF to_regclass('public.sales_invoices') IS NULL THEN missing := missing || 'TABLE sales_invoices'; END IF;
  IF to_regclass('public.mobile_app_settings') IS NULL THEN missing := missing || 'TABLE mobile_app_settings'; END IF;
  IF to_regclass('public.orders') IS NULL THEN missing := missing || 'TABLE orders'; END IF;

  IF to_regprocedure('public.has_role(uuid,public.app_role)') IS NULL THEN
    missing := missing || 'FUNCTION has_role(uuid,app_role)';
  END IF;
  IF to_regprocedure('public.current_user_has_permission(text,text)') IS NULL THEN
    missing := missing || 'FUNCTION current_user_has_permission(text,text)';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'order_id'
  ) THEN missing := missing || 'COLUMN payments.order_id'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'tracking_code'
  ) THEN missing := missing || 'COLUMN payments.tracking_code'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'reviewed_at'
  ) THEN missing := missing || 'COLUMN payments.reviewed_at'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'receipt_image'
  ) THEN missing := missing || 'COLUMN payments.receipt_image'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sales_invoices' AND column_name = 'tracking_code'
  ) THEN missing := missing || 'COLUMN sales_invoices.tracking_code'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sales_invoices' AND column_name = 'order_id'
  ) THEN missing := missing || 'COLUMN sales_invoices.order_id'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'sales_invoices' AND column_name = 'user_id'
  ) THEN missing := missing || 'COLUMN sales_invoices.user_id'; END IF;

  -- سياسات الدفعات والفواتير تعتمد على سياسة orders (المالِك أو admin/staff) من ترحيل 20261225010000.
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'orders' AND c.relrowsecurity
  ) THEN missing := missing || 'ORDERS RLS not enabled (apply 20261225010000 first)'; END IF;

  IF array_length(missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Block B RLS migration aborted; missing prerequisites: %',
      array_to_string(missing, ', ');
  END IF;

  -- الدالة المستخدمة داخل السياسات يجب أن تكون قابلة للتنفيذ من authenticated (تُستدعى أيضًا من اللوحة عبر rpc).
  IF NOT has_function_privilege('authenticated', 'public.has_role(uuid,public.app_role)', 'execute') THEN
    missing := missing || 'EXECUTE has_role for authenticated';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.current_user_has_permission(text,text)', 'execute') THEN
    missing := missing || 'EXECUTE current_user_has_permission for authenticated';
  END IF;
  IF array_length(missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Block B RLS migration aborted; missing execute grants: %',
      array_to_string(missing, ', ');
  END IF;
END
$preflight$;

-- =====================================================================================
-- 1) إزالة كل السياسات الحالية على الجداول المستهدفة (تُسجَّل الأسماء المزالة في NOTICE).
-- =====================================================================================
DO $drop$
DECLARE
  pol record;
  dropped text := '';
BEGIN
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = ANY (ARRAY[
        'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings',
        'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
        'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
      ])
    ORDER BY tablename, policyname
  LOOP
    dropped := dropped || pol.tablename || '.' || pol.policyname || '; ';
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
  RAISE NOTICE 'Block B — dropped policies: %', coalesce(nullif(dropped, ''), '(none)');
END
$drop$;

-- =====================================================================================
-- 2) profiles — PII (الاسم/الهاتف): قراءة الذات أو admin/staff، كتابة الذات فقط.
-- =====================================================================================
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

-- account/profile.tsx يحفظ بـ upsert على id = user.id، لذا نحتاج insert/update للذات.
CREATE POLICY profiles_insert_self
ON public.profiles FOR INSERT TO authenticated
WITH CHECK (id = auth.uid());

CREATE POLICY profiles_update_self
ON public.profiles FOR UPDATE TO authenticated
USING (id = auth.uid())
WITH CHECK (id = auth.uid());

-- لا سياسة DELETE: الحذف يتم عبر admin-delete-employee / service_role فقط.

-- =====================================================================================
-- 3) user_roles — قراءة صف المستخدم نفسه + admin/staff. لا كتابة مباشرة.
-- =====================================================================================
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

-- =====================================================================================
-- 4) payments — العميل يرى/ينشئ دفعاته فقط؛ الاعتماد والرفض والقراءة الكاملة لـ admin/staff.
-- =====================================================================================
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

-- pay.tsx يُرسل: order_id + tracking_code من الطلب المملوك، status = 'pending'، إيصال <= 3MB.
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

-- payments.tsx: الاعتماد/الرفض عبر UPDATE مشروط بـ status معلّقة؛ admin/staff فقط.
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

-- =====================================================================================
-- 5) sales_invoices — فواتير المبيعات: الإصدار admin، التعديل finance/manage، الحذف finance/delete.
-- =====================================================================================
ALTER TABLE public.sales_invoices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sales_invoices FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_invoices TO authenticated;
GRANT ALL ON TABLE public.sales_invoices TO service_role;

CREATE INDEX IF NOT EXISTS sales_invoices_order_id_idx ON public.sales_invoices (order_id);
CREATE INDEX IF NOT EXISTS sales_invoices_tracking_code_idx ON public.sales_invoices (tracking_code);

-- account/invoices.tsx يطابق الفاتورة بربط user_id أو order_id أو tracking_code لطلب يملكه العميل.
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

-- =====================================================================================
-- 6) mobile_app_settings — قراءة عامة مقصودة، وكتابة admin فقط.
--    (تُزال هنا السياسة المنحرفة التي كانت تسمح لكل حساب مسجّل بالتعديل)
-- =====================================================================================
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

-- =====================================================================================
-- 7) الجداول القديمة غير المستخدمة: إغلاق كامل لـ anon/authenticated (RLS بلا أي سياسة).
--    لا مرجع لها في src/ ولا supabase/functions/ ولا scripts/ ولا أي ترحيل.
-- =====================================================================================
DO $legacy$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
  ]
  LOOP
    IF to_regclass('public.' || quote_ident(t)) IS NULL THEN
      RAISE NOTICE 'Block B — legacy table % not found; skipped', t;
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    RAISE NOTICE 'Block B — legacy table % locked (service_role only)', t;
  END LOOP;
END
$legacy$;

-- =====================================================================================
-- 8) تأكيد صلاحيات تنفيذ الدوال المستخدمة داخل السياسات.
-- =====================================================================================
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_has_permission(text, text) TO authenticated;

COMMIT;

-- =====================================================================================
-- تحقق بعد التنفيذ (للقراءة فقط).
-- =====================================================================================

-- 8-أ) سياسات الجداول المستهدفة: يجب أن تظهر فقط السياسات الجديدة + mobile_app_settings_public_read.
SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = ANY (ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings',
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
  ])
ORDER BY tablename, cmd, policyname;

-- 8-ب) لا سياسة using/with check = true ولا anon/public على الجداول المستهدفة إلا قراءة الإعدادات العامة.
-- المتوقع: صف واحد فقط (mobile_app_settings_public_read).
SELECT tablename, policyname, cmd, roles::text AS roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = ANY (ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings',
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
  ])
  AND (
    regexp_replace(coalesce(qual, ''), '\s', '', 'g') IN ('true', '(true)')
    OR regexp_replace(coalesce(with_check, ''), '\s', '', 'g') IN ('true', '(true)')
    OR array_to_string(roles, ',') ~ '(^|,)(anon|public)(,|$)'
  )
ORDER BY tablename, policyname;

-- 8-ج) RLS مفعّلة على كل الجداول المستهدفة الموجودة.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname = ANY (ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings',
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
  ])
ORDER BY c.relname;

-- 8-د) صلاحيات الجداول القديمة: المتوقع ألا يعود أي صف لـ anon/authenticated/PUBLIC.
SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name = ANY (ARRAY[
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'
  ])
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;

-- 8-هـ) إعادة فحص الكتلة B كاملة: ما يتبقى يجب أن يكون فقط جداول القراءة العامة المقصودة
-- (products/storefront_*/merchant_*/offer_page_products/site_ticker_messages/international_products
--  وmobile_app_settings قراءة الإعدادات) — ولا شيء من الجداول الحسّاسة.
SELECT tablename, policyname, cmd, roles::text AS roles
FROM pg_policies
WHERE schemaname = 'public'
  AND (
    regexp_replace(coalesce(qual, ''), '\s', '', 'g') IN ('true', '(true)')
    OR regexp_replace(coalesce(with_check, ''), '\s', '', 'g') IN ('true', '(true)')
    OR array_to_string(roles, ',') ~ '(^|,)(anon|public)(,|$)'
  )
ORDER BY tablename, cmd, policyname;
