-- -----------------------------------------------------------------------------------
-- تشديد جداول المرتجعات والمستودعات + إنشاء sales_return_items
--
-- الخلفية: sales_returns و purchase_returns و warehouses أُنشئت يدويًا في لوحة Supabase
-- ولم تكن مشمولة في Block B1، فكانت مفتوحة لأي زائر (anon). كذلك sales_return_items
-- يستخدمه /sales-returns لكنه غير موجود في قاعدة الإنتاج.
--
-- التنفيذ: SQL Editor في مشروع الإنتاج (أو supabase db push). كل الكتل قابلة لإعادة
-- التشغيل (IF EXISTS / IF NOT EXISTS).
-- -----------------------------------------------------------------------------------

-- 1) sales_return_items — أصناف مرتجع البيع
CREATE TABLE IF NOT EXISTS public.sales_return_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id uuid NOT NULL,
  product_id uuid,
  quantity numeric NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price numeric NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total_price numeric,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sales_return_items_return_id_idx
  ON public.sales_return_items (return_id);

DO $fk$
BEGIN
  IF to_regclass('public.sales_returns') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'sales_return_items_return_id_fkey'
         AND conrelid = 'public.sales_return_items'::regclass
     )
  THEN
    ALTER TABLE public.sales_return_items
      ADD CONSTRAINT sales_return_items_return_id_fkey
      FOREIGN KEY (return_id) REFERENCES public.sales_returns(id) ON DELETE CASCADE;
  END IF;
END
$fk$;

ALTER TABLE public.sales_return_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.sales_return_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_return_items TO authenticated;

DROP POLICY IF EXISTS sales_return_items_finance_select ON public.sales_return_items;
CREATE POLICY sales_return_items_finance_select
  ON public.sales_return_items
  FOR SELECT
  TO authenticated
  USING (public.current_user_has_permission('finance', 'view'));

DROP POLICY IF EXISTS sales_return_items_finance_insert ON public.sales_return_items;
CREATE POLICY sales_return_items_finance_insert
  ON public.sales_return_items
  FOR INSERT
  TO authenticated
  WITH CHECK (public.current_user_has_permission('finance', 'manage'));

DROP POLICY IF EXISTS sales_return_items_finance_update ON public.sales_return_items;
CREATE POLICY sales_return_items_finance_update
  ON public.sales_return_items
  FOR UPDATE
  TO authenticated
  USING (public.current_user_has_permission('finance', 'manage'))
  WITH CHECK (public.current_user_has_permission('finance', 'manage'));

DROP POLICY IF EXISTS sales_return_items_finance_delete ON public.sales_return_items;
CREATE POLICY sales_return_items_finance_delete
  ON public.sales_return_items
  FOR DELETE
  TO authenticated
  USING (public.current_user_has_permission('finance', 'delete'));

-- 2) sales_returns / purchase_returns / warehouses — إزالة السياسات المفتوحة وقفل anon
DO $lock_tables$
DECLARE
  t text;
  pol record;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_returns', 'purchase_returns', 'warehouses']
  LOOP
    IF to_regclass('public.' || quote_ident(t)) IS NULL THEN
      RAISE NOTICE 'table public.% not found; skipped', t;
      CONTINUE;
    END IF;

    FOR pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, t);
    END LOOP;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
  END LOOP;
END
$lock_tables$;

-- 3) سياسات sales_returns — مطابقة لصفحة /sales-returns المحمية بصلاحية finance
DO $sales_returns_policies$
BEGIN
  IF to_regclass('public.sales_returns') IS NULL THEN
    RAISE NOTICE 'table public.sales_returns not found; policies skipped';
    RETURN;
  END IF;

  DROP POLICY IF EXISTS sales_returns_finance_select ON public.sales_returns;
  CREATE POLICY sales_returns_finance_select
    ON public.sales_returns
    FOR SELECT
    TO authenticated
    USING (public.current_user_has_permission('finance', 'view'));

  DROP POLICY IF EXISTS sales_returns_finance_insert ON public.sales_returns;
  CREATE POLICY sales_returns_finance_insert
    ON public.sales_returns
    FOR INSERT
    TO authenticated
    WITH CHECK (public.current_user_has_permission('finance', 'manage'));

  DROP POLICY IF EXISTS sales_returns_finance_update ON public.sales_returns;
  CREATE POLICY sales_returns_finance_update
    ON public.sales_returns
    FOR UPDATE
    TO authenticated
    USING (public.current_user_has_permission('finance', 'manage'))
    WITH CHECK (public.current_user_has_permission('finance', 'manage'));

  DROP POLICY IF EXISTS sales_returns_finance_delete ON public.sales_returns;
  CREATE POLICY sales_returns_finance_delete
    ON public.sales_returns
    FOR DELETE
    TO authenticated
    USING (public.current_user_has_permission('finance', 'delete'));
END
$sales_returns_policies$;

-- 4) سياسات purchase_returns (صفحة نزاعات المتاجر) — admin/staff فقط
DO $purchase_returns_policies$
BEGIN
  IF to_regclass('public.purchase_returns') IS NULL THEN
    RAISE NOTICE 'table public.purchase_returns not found; policies skipped';
    RETURN;
  END IF;

  DROP POLICY IF EXISTS purchase_returns_staff_all ON public.purchase_returns;
  CREATE POLICY purchase_returns_staff_all
    ON public.purchase_returns
    FOR ALL
    TO authenticated
    USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'staff'::public.app_role)
    )
    WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'staff'::public.app_role)
    );
END
$purchase_returns_policies$;

-- 5) سياسات warehouses — admin/staff (توافق AdminRouteGuard في /warehouses)
DO $warehouses_policies$
BEGIN
  IF to_regclass('public.warehouses') IS NULL THEN
    RAISE NOTICE 'table public.warehouses not found; policies skipped';
    RETURN;
  END IF;

  DROP POLICY IF EXISTS warehouses_staff_all ON public.warehouses;
  CREATE POLICY warehouses_staff_all
    ON public.warehouses
    FOR ALL
    TO authenticated
    USING (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'staff'::public.app_role)
    )
    WITH CHECK (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'staff'::public.app_role)
    );
END
$warehouses_policies$;

-- 6) تحقق (قراءة فقط)
SELECT c.relname AS table_name,
       c.relrowsecurity AS rls_enabled,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon_can_select,
       has_table_privilege('authenticated', c.oid, 'SELECT') AS auth_can_select
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('sales_returns', 'sales_return_items', 'purchase_returns', 'warehouses')
ORDER BY c.relname;
