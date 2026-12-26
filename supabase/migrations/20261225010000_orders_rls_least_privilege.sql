-- Orders: least-privilege RLS + revoke legacy order RPCs.
--
-- Run this AFTER capturing the current production policies:
--   select policyname, permissive, roles::text, cmd, qual, with_check
--   from pg_policies
--   where schemaname = 'public' and tablename = 'orders'
--   order by cmd, policyname;
--
-- Design notes:
-- * Guest ordering does not exist in the app. /new-order requires a signed-in user (redirects to
--   /login otherwise) and inserts user_id = auth.uid(). Admin/staff create orders from the admin
--   screen with the screen's own rights, so their INSERT stays open through has_role().
--   Legacy orders with user_id IS NULL stay intact but are only visible to admin/staff until they
--   are linked to a customer account by phone.
-- * Declared price columns (total_cost_usd / total_cost_sar / total_cost_yer, plus the currency
--   hints) are values DECLARED BY THE CUSTOMER and are NOT verified. They are accepted on INSERT
--   only and only when non-negative; customers have no UPDATE policy, so declared prices can never
--   be changed by the customer afterwards. Admin/staff review and correct them.
-- * SMS delivery columns belong to the server. A customer insert may only leave them empty or in
--   the initial state the app sends (sms_status = 'pending'); /new-order always sends that value and
--   send-sms only works from 'pending' (or 'failed' on retry). The attempt counter check accepts
--   NULL, 0 and 1 because the orders column is nullable in the generated schema while sibling SMS
--   tables default it to 1 (NOT NULL DEFAULT 1); a default of 0 or 1 must not block customer inserts.
-- * Production defaults were checked via information_schema (2026-12-25): sms_attempt_count defaults
--   to 0, all sms_* timestamp/error/provider columns default to NULL, and sms_status defaulted to
--   'unknown'. This migration sets sms_status default to 'pending' (and pins sms_attempt_count to 0)
--   so a minimal insert (or a cached older bundle that omits sms_status) lands in the sendable state
--   instead of being rejected by the policy. Production also has an extra server-owned column
--   sms_attempted_at (default NULL) that is absent from the generated types; the policy requires it
--   to stay NULL on customer inserts.
-- * Order deletion is allowed for BOTH admin and staff: the /admin-clients screen is open to staff
--   (AdminRouteGuard allowStaff) and exposes an order delete button, and the previous production
--   policy (orders_delete_all_authenticated USING true) let any signed-in user delete any order.
--   Production check on 2026-12-25 confirmed both roles rely on this path; the policy below keeps
--   it to admin/staff and drops anonymous/customer delete completely.
-- * No call sites exist in src/ or supabase/functions/ for create_order(text,text,text) or the
--   single-argument track_order(text); both are revoked here. The phone+code track_order(text,text)
--   RPC is called only by the server tracking function (src/lib/order-tracking.functions.ts) through
--   the service-role client, so it stays restricted to service_role as hardened in 20260924025924;
--   it returns no id and no product_link.

BEGIN;

-- 1) Remove every existing policy on public.orders.
-- The five policies present in production on 2026-12-25 are dropped by name first so the audit is
-- visible in this file (orders_select_owner_or_staff and orders_update_staff_only are recreated
-- below with the same rules under the new names). The loop after them removes any other leftover
-- policy so nothing older can stay active alongside the new policies.
DROP POLICY IF EXISTS "anon_place_orders" ON public.orders;
DROP POLICY IF EXISTS "authenticated_place_own_orders" ON public.orders;
DROP POLICY IF EXISTS "orders_delete_all_authenticated" ON public.orders;
DROP POLICY IF EXISTS "orders_select_owner_or_staff" ON public.orders;
DROP POLICY IF EXISTS "orders_update_staff_only" ON public.orders;

DO $$
DECLARE
  pol record;
  dropped text := '';
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'orders'
    ORDER BY policyname
  LOOP
    dropped := dropped || pol.policyname || '; ';
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.orders', pol.policyname);
  END LOOP;
  RAISE NOTICE 'Additional orders policies dropped (not in the known production set): %',
    coalesce(nullif(dropped, ''), '(none)');
END $$;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- Table privileges: anon gets nothing; authenticated is shaped by the policies below.
REVOKE ALL ON TABLE public.orders FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.orders TO authenticated;
GRANT ALL ON TABLE public.orders TO service_role;

-- 2) Align SMS defaults with the state the app sends; see the SMS note above.
ALTER TABLE public.orders ALTER COLUMN sms_status SET DEFAULT 'pending';
ALTER TABLE public.orders ALTER COLUMN sms_attempt_count SET DEFAULT 0;

-- 3) Policies
CREATE POLICY "orders select own or staff"
ON public.orders
FOR SELECT
TO authenticated
USING (
  user_id = auth.uid()
  OR public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
);

CREATE POLICY "orders insert self or staff"
ON public.orders
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
  OR (
    user_id = auth.uid()
    AND status = 'جديد'
    AND tracking_code ~ '^[A-Z0-9-]{6,40}$'
    -- Customer-declared (unverified) price: INSERT only, never negative.
    AND (total_cost_usd IS NULL OR total_cost_usd >= 0)
    AND (total_cost_sar IS NULL OR total_cost_sar >= 0)
    AND (total_cost_yer IS NULL OR total_cost_yer >= 0)
    -- SMS delivery state is server-owned; customers only create a pending row.
    AND (sms_status IS NULL OR sms_status = 'pending')
    AND (sms_attempt_count IS NULL OR sms_attempt_count IN (0, 1))
    AND sms_accepted_at IS NULL
    AND sms_attempted_at IS NULL
    AND sms_error IS NULL
    AND sms_last_attempt_at IS NULL
    AND sms_provider_batch_id IS NULL
    AND sms_provider_response IS NULL
  )
);

CREATE POLICY "orders update admin or staff"
ON public.orders
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
)
WITH CHECK (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
);

CREATE POLICY "orders delete admin or staff"
ON public.orders
FOR DELETE
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'staff'::public.app_role)
);

-- 4) Revoke legacy order RPCs that bypass these rules.
DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.create_order(text,text,text)',
    'public.track_order(text)'
  ]
  LOOP
    IF to_regprocedure(fn) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
      RAISE NOTICE 'Revoked execute on %', fn;
    ELSE
      RAISE NOTICE 'Function % not found; skipped', fn;
    END IF;
  END LOOP;
END $$;

-- Phone + code tracking RPC is only called server-side through the service-role client, so it must
-- stay closed to anon/authenticated (never widen direct PostgREST access). Verify its result
-- columns never include id or product_link (see verification script).
DO $$
BEGIN
  IF to_regprocedure('public.track_order(text,text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.track_order(text, text) FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.track_order(text, text) TO service_role';
  ELSE
    RAISE NOTICE 'Function public.track_order(text,text) not found; skipped';
  END IF;
END $$;

-- 5) AFTER snapshot
SELECT policyname, permissive, roles::text, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'orders'
ORDER BY cmd, policyname;

SELECT p.oid::regprocedure::text AS fn,
       has_function_privilege('anon', p.oid, 'execute') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') AS auth_exec,
       p.proacl::text AS acl
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('create_order', 'track_order')
ORDER BY 1;

COMMIT;
