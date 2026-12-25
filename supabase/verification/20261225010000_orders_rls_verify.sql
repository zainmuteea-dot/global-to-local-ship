-- Verification for supabase/migrations/20261225010000_orders_rls_least_privilege.sql
--
-- Run AFTER applying the migration, in the Supabase SQL editor (as postgres).
-- The whole check runs inside one transaction and ends with ROLLBACK, so no seed data is kept.
-- Results are printed as NOTICE lines ("PASS [role]: ..."); any violation raises an exception
-- with a "FAIL [...]" message and aborts the run.
--
-- Needs: one admin account, one staff account and at least two non-admin/non-staff auth users.
-- If the run fails midway, the transaction aborts and nothing was kept; if the SQL editor leaves
-- the session open, run ROLLBACK; manually.

-- BEFORE snapshot (keep this output; re-run the same query after the migration)
SELECT policyname, permissive, roles::text, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'orders'
ORDER BY cmd, policyname;

BEGIN;

-- 1) Pick test identities (no auth users are created or modified)
DROP TABLE IF EXISTS _v_ids;
CREATE TEMP TABLE _v_ids AS
SELECT
  (SELECT ur.user_id FROM public.user_roles ur WHERE ur.role::text = 'admin' ORDER BY ur.user_id LIMIT 1) AS admin_id,
  (SELECT ur.user_id FROM public.user_roles ur WHERE ur.role::text = 'staff' ORDER BY ur.user_id LIMIT 1) AS staff_id,
  (SELECT u.id
     FROM auth.users u
    WHERE NOT EXISTS (
      SELECT 1 FROM public.user_roles r
      WHERE r.user_id = u.id AND r.role::text IN ('admin', 'staff')
    )
    ORDER BY u.created_at, u.id
    LIMIT 1) AS customer_a,
  (SELECT u.id
     FROM auth.users u
    WHERE NOT EXISTS (
      SELECT 1 FROM public.user_roles r
      WHERE r.user_id = u.id AND r.role::text IN ('admin', 'staff')
    )
    ORDER BY u.created_at, u.id
    LIMIT 1 OFFSET 1) AS customer_b;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM _v_ids
    WHERE admin_id IS NULL OR staff_id IS NULL OR customer_a IS NULL OR customer_b IS NULL
  ) THEN
    RAISE EXCEPTION 'SETUP: need one admin, one staff and two non-staff accounts in auth.users/user_roles';
  END IF;
END $$;

SELECT set_config('v.admin', admin_id::text, true),
       set_config('v.staff', staff_id::text, true),
       set_config('v.a', customer_a::text, true),
       set_config('v.b', customer_b::text, true)
FROM _v_ids;

-- 2) Seed two temporary orders as postgres (table owner bypasses RLS)
INSERT INTO public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
VALUES
  ('ZZTESTA' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
   'https://example.com/a', 'منتج اختبار أ', 'جديد', current_setting('v.a')::uuid),
  ('ZZTESTB' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار ب', '770000002',
   'https://example.com/b', 'منتج اختبار ب', 'جديد', current_setting('v.b')::uuid);

SELECT set_config('v.oa', id::text, true),
       set_config('v.codea', tracking_code, true)
FROM public.orders
WHERE customer_name = 'عميل اختبار أ' AND user_id = current_setting('v.a')::uuid;

SELECT set_config('v.ob', id::text, true),
       set_config('v.codeb', tracking_code, true)
FROM public.orders
WHERE customer_name = 'عميل اختبار ب' AND user_id = current_setting('v.b')::uuid;

-- ============================================================================
-- 3) Customer A (authenticated)
-- ============================================================================
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
                  json_build_object('sub', current_setting('v.a'), 'role', 'authenticated')::text, true),
       set_config('request.jwt.claim.sub', current_setting('v.a'), true);

DO $$
DECLARE
  n integer;
  v_new uuid;
  v_sms text;
BEGIN
  SELECT count(*) INTO n FROM public.orders WHERE id = current_setting('v.oa')::uuid;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL [عميل أ]: لا يرى طلبه الخاص (عدد=%)', n; END IF;
  RAISE NOTICE 'PASS [عميل أ]: يرى طلبه الخاص';

  SELECT count(*) INTO n FROM public.orders WHERE id = current_setting('v.ob')::uuid;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL [عميل أ]: يرى طلب العميل ب'; END IF;
  RAISE NOTICE 'PASS [عميل أ]: لا يرى طلب العميل ب';

  SELECT count(*) INTO n FROM public.orders WHERE user_id IS DISTINCT FROM auth.uid();
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL [عميل أ]: يرى % طلباً خارج حسابه', n; END IF;
  RAISE NOTICE 'PASS [عميل أ]: لا يرى أي طلب خارج حسابه';

  UPDATE public.orders SET status = 'ملغي' WHERE id = current_setting('v.ob')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL [عميل أ]: عدّل طلب العميل ب'; END IF;
  RAISE NOTICE 'PASS [عميل أ]: لا يعدّل طلب العميل ب';

  UPDATE public.orders SET status = 'ملغي' WHERE id = current_setting('v.oa')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL [عميل أ]: عدّل طلبه الخاص رغم منع UPDATE للعميل'; END IF;
  RAISE NOTICE 'PASS [عميل أ]: لا يعدّل طلبه الخاص';

  DELETE FROM public.orders WHERE id = current_setting('v.ob')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL [عميل أ]: حذف طلب العميل ب'; END IF;
  RAISE NOTICE 'PASS [عميل أ]: لا يحذف طلب العميل ب';

  DELETE FROM public.orders WHERE id = current_setting('v.oa')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL [عميل أ]: حذف طلبه الخاص رغم منع DELETE للعميل'; END IF;
  RAISE NOTICE 'PASS [عميل أ]: لا يحذف طلبه الخاص';

  -- Insert an order in the name of customer B
  BEGIN
    INSERT INTO public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
    VALUES ('ZZFORGB' || upper(substr(md5(random()::text), 1, 6)), 'انتحال', '770000002',
            'https://example.com/x', 'x', 'جديد', current_setting('v.b')::uuid);
    RAISE EXCEPTION 'FAIL [عميل أ]: أدخل طلباً باسم العميل ب';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS [عميل أ]: لا يدخل طلباً باسم العميل ب';
  END;

  -- Insert with a privileged status
  BEGIN
    INSERT INTO public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
    VALUES ('ZZFORGS' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/x', 'x', 'delivered', current_setting('v.a')::uuid);
    RAISE EXCEPTION 'FAIL [عميل أ]: أدخل طلباً بحالة delivered';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS [عميل أ]: لا يدخل طلباً بحالة غير «جديد»';
  END;

  -- Insert with a negative declared price
  BEGIN
    INSERT INTO public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id, total_cost_usd)
    VALUES ('ZZFORGP' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/x', 'x', 'جديد', current_setting('v.a')::uuid, -5);
    RAISE EXCEPTION 'FAIL [عميل أ]: أدخل طلباً بسعر معلن سالب';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS [عميل أ]: لا يدخل سعراً معلناً سالباً';
  END;

  -- Insert claiming an SMS was already accepted
  BEGIN
    INSERT INTO public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id, sms_status)
    VALUES ('ZZFORGM' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/x', 'x', 'جديد', current_setting('v.a')::uuid, 'accepted');
    RAISE EXCEPTION 'FAIL [عميل أ]: أدخل طلباً بحالة SMS مزيفة';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS [عميل أ]: لا يدخل حالة SMS غير pending';
  END;

  -- Valid self insert (declared price non-negative + pending SMS) must succeed
  BEGIN
    INSERT INTO public.orders (tracking_code, customer_name, phone, product_link, product_name, notes,
                               total_cost_usd, quote_currency, original_currency, status, user_id, sms_status)
    VALUES ('ZZVALID' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/a', 'منتج', 'السعر المعلن: 10 USD', 10, 'USD', 'USD', 'جديد', auth.uid(), 'pending')
    RETURNING id INTO v_new;
    PERFORM set_config('v.neworder', v_new::text, true);
    RAISE NOTICE 'PASS [عميل أ]: إدخال طلب صالح لنفسه (سعر معلن 10 USD + SMS pending)';
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'FAIL [عميل أ]: مُنع من إدخال طلب صالح: %', SQLERRM;
  END;

  -- Server-owned timestamp must not be spoofable on insert (production-only column).
  BEGIN
    INSERT INTO public.orders (tracking_code, customer_name, phone, product_link, product_name,
                               status, user_id, sms_status, sms_attempted_at)
    VALUES ('ZZATTEM' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/x', 'x', 'جديد', auth.uid(), 'pending', now());
    RAISE EXCEPTION 'FAIL [عميل أ]: أدخل طلباً بقيمة sms_attempted_at مزيفة';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS [عميل أ]: لا يدخل قيمة sms_attempted_at';
  END;

  -- Minimal insert omitting sms_status must land in the sendable state (column default).
  BEGIN
    INSERT INTO public.orders (tracking_code, customer_name, phone, product_link, product_name,
                               status, user_id)
    VALUES ('ZZDEFAU' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/b', 'منتج', 'جديد', auth.uid())
    RETURNING id, sms_status INTO v_new, v_sms;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'FAIL [عميل أ]: مُنع من إدخال طلب بأقل الحقول: %', SQLERRM;
  END;
  IF v_sms IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'FAIL [عميل أ]: الإدخال بأقل الحقول أعطى sms_status = %', coalesce(v_sms, 'NULL');
  END IF;
  RAISE NOTICE 'PASS [عميل أ]: الإدخال بأقل الحقول يأخذ sms_status = pending';
END $$;

-- ============================================================================
-- 4) Staff (authenticated)
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
                  json_build_object('sub', current_setting('v.staff'), 'role', 'authenticated')::text, true),
       set_config('request.jwt.claim.sub', current_setting('v.staff'), true);

DO $$
DECLARE
  n integer;
  v_new uuid;
BEGIN
  SELECT count(*) INTO n
  FROM public.orders
  WHERE id IN (current_setting('v.oa')::uuid, current_setting('v.ob')::uuid);
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL [موظف]: لا يرى كل الطلبات (رأى % من 2)', n; END IF;
  RAISE NOTICE 'PASS [موظف]: يرى الكل (طلبات العميل أ والعميل ب)';

  UPDATE public.orders SET updated_at = updated_at WHERE id = current_setting('v.ob')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL [موظف]: لم يستطع تعديل طلب العميل ب'; END IF;
  RAISE NOTICE 'PASS [موظف]: يعدّل طلبات العملاء';

  BEGIN
    INSERT INTO public.orders (tracking_code, customer_name, phone, product_link, product_name, status)
    VALUES ('ZZSTAFF' || upper(substr(md5(random()::text), 1, 6)), 'زائر', '770000003',
            'https://example.com/s', 'منتج', 'جديد')
    RETURNING id INTO v_new;
    PERFORM set_config('v.stafforder', v_new::text, true);
    RAISE NOTICE 'PASS [موظف]: ينشئ طلب زائر (user_id NULL)';
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'FAIL [موظف]: مُنع من إنشاء طلب زائر: %', SQLERRM;
  END;

  -- /admin-clients exposes order deletion to staff, so staff keep delete (admin/staff only).
  DELETE FROM public.orders WHERE id = current_setting('v.stafforder')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL [موظف]: لم يستطع حذف الطلب (الحذف مسموح للأدمن والموظف)'; END IF;
  RAISE NOTICE 'PASS [موظف]: يحذف الطلبات (الحذف مسموح للأدمن والموظف)';
END $$;

-- ============================================================================
-- 5) Guest (anon): no direct orders access and no direct tracking RPC access
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '', true),
       set_config('request.jwt.claim.sub', '', true);

DO $$
DECLARE
  n integer;
BEGIN
  BEGIN
    SELECT count(*) INTO n FROM public.orders;
    RAISE EXCEPTION 'FAIL [زائر]: قرأ جدول orders مباشرة (عدد=%)', n;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS [زائر]: لا يقرأ orders مباشرة';
  END;

  IF to_regprocedure('public.create_order(text,text,text)') IS NOT NULL THEN
    BEGIN
      PERFORM public.create_order('https://example.com/x', 'زائر', '770000003');
      RAISE EXCEPTION 'FAIL [زائر]: استدعى create_order(text,text,text) القديمة';
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'PASS [زائر]: create_order(text,text,text) مرفوضة';
    END;
  ELSE
    RAISE NOTICE 'INFO [زائر]: create_order(text,text,text) غير موجودة أصلاً';
  END IF;

  IF to_regprocedure('public.track_order(text)') IS NOT NULL THEN
    BEGIN
      PERFORM * FROM public.track_order(current_setting('v.codeb'));
      RAISE EXCEPTION 'FAIL [زائر]: استدعى track_order(text) القديمة';
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'PASS [زائر]: track_order(text) أحادية الوسيط مرفوضة';
    END;
  ELSE
    RAISE NOTICE 'INFO [زائر]: track_order(text) غير موجودة أصلاً';
  END IF;

  -- The phone+code RPC is called by the server tracking function (service_role), not by guests.
  BEGIN
    PERFORM * FROM public.track_order(current_setting('v.codeb'), '770000002');
    RAISE EXCEPTION 'FAIL [زائر]: استدعى track_order(text,text) مباشرة';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS [زائر]: track_order(text,text) غير متاحة للاستدعاء المباشر من anon';
  END;
END $$;

-- ============================================================================
-- 6) Service role (server tracking function): phone + code tracking still works
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE service_role;

DO $$
DECLARE
  n integer;
BEGIN
  SELECT count(*) INTO n FROM public.track_order(current_setting('v.codeb'), '770000002');
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL [خدمة التتبع]: التتبع برقم الطلب + الهاتف الصحيح أعاد % صفوف', n; END IF;
  RAISE NOTICE 'PASS [خدمة التتبع]: التتبع برقم الطلب + الهاتف الصحيح يعمل';

  SELECT count(*) INTO n FROM public.track_order(current_setting('v.codeb'), '777777777');
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL [خدمة التتبع]: التتبع بكود صحيح وهاتف خاطئ أعاد بيانات'; END IF;
  RAISE NOTICE 'PASS [خدمة التتبع]: التتبع بكود صحيح وهاتف خاطئ لا يعيد شيئاً';

  SELECT count(*) INTO n FROM public.track_order(current_setting('v.codeb'), '');
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL [خدمة التتبع]: التتبع بالكود فقط أعاد بيانات'; END IF;
  RAISE NOTICE 'PASS [خدمة التتبع]: التتبع بالكود فقط لا يعيد شيئاً';

  -- The RPC compares digits as stored; the track page tries the 9-digit, 0-prefixed and
  -- 967-prefixed candidates itself, so a 967 form of a locally stored phone must NOT match here.
  SELECT count(*) INTO n FROM public.track_order(current_setting('v.codeb'), '967770000002');
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL [خدمة التتبع]: التتبع بصيغة 967 طابق هاتفاً مخزناً محلياً'; END IF;
  RAISE NOTICE 'PASS [خدمة التتبع]: صيغة 967 لا تطابق تلقائياً هاتفاً مخزناً محلياً (المرشحات في صفحة التتبع)';
END $$;

-- ============================================================================
-- 7) Admin (authenticated): sees all, updates all, deletes
-- ============================================================================
RESET ROLE;
DO $$
DECLARE
  sig text;
BEGIN
  sig := pg_get_function_result('public.track_order(text,text)'::regprocedure);
  IF sig ILIKE '%product_link%' OR sig ~* '\bid\b' THEN
    RAISE EXCEPTION 'FAIL [نتيجة التتبع]: تحتوي أعمدة ممنوعة في %', sig;
  END IF;
  RAISE NOTICE 'PASS [نتيجة التتبع]: لا تعيد product_link ولا id (%)', sig;
END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims',
                  json_build_object('sub', current_setting('v.admin'), 'role', 'authenticated')::text, true),
       set_config('request.jwt.claim.sub', current_setting('v.admin'), true);

DO $$
DECLARE
  n integer;
BEGIN
  SELECT count(*) INTO n
  FROM public.orders
  WHERE id IN (current_setting('v.oa')::uuid, current_setting('v.ob')::uuid);
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL [أدمن]: لا يرى طلبات الجميع (رأى % من 2)', n; END IF;
  RAISE NOTICE 'PASS [أدمن]: يرى الكل';

  UPDATE public.orders SET updated_at = updated_at WHERE id = current_setting('v.ob')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL [أدمن]: لم يستطع تعديل طلب العميل ب'; END IF;
  RAISE NOTICE 'PASS [أدمن]: يعدّل أي طلب';

  DELETE FROM public.orders WHERE id = current_setting('v.ob')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL [أدمن]: لم يستطع حذف طلب العميل ب'; END IF;
  RAISE NOTICE 'PASS [أدمن]: يحذف الطلبات';
END $$;

RESET ROLE;

-- ============================================================================
-- 8) SMS column defaults expected by the customer INSERT policy
-- ============================================================================
DO $$
DECLARE
  st text;
  cnt text;
BEGIN
  SELECT column_default INTO st
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'sms_status';
  IF st IS NULL OR st NOT LIKE '''pending''%' THEN
    RAISE EXCEPTION 'FAIL [افتراضي sms_status]: متوقع pending لكن الموجود %', coalesce(st, 'NULL');
  END IF;

  SELECT column_default INTO cnt
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'sms_attempt_count';
  IF cnt IS NULL OR cnt NOT LIKE '0%' THEN
    RAISE EXCEPTION 'FAIL [افتراضي sms_attempt_count]: متوقع 0 لكن الموجود %', coalesce(cnt, 'NULL');
  END IF;

  RAISE NOTICE 'PASS [الافتراضيات]: sms_status = % و sms_attempt_count = %', st, cnt;
END $$;

-- AFTER snapshot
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

ROLLBACK;
