-- -----------------------------------------------------------------------------------
-- Block B — سكربت التراجع (Rollback) للدفعتين B1 و B2
--
-- يقرأ من اللقطة الفعلية المحفوظة في schema اسمه rls_backup:
--   * rls_backup.block_b_snapshots    : علامة اكتمال اللقطة + الأعداد (table_count, policy_count,
--                                       acl_count, client_acl_count, forced_count, completed_at).
--   * rls_backup.block_b_table_state  : لكل جدول rls_enabled + rls_forced + table_owner.
--   * rls_backup.block_b_policies     : كل سياسة كانت موجودة (permissive, roles, cmd, qual, with_check).
--   * rls_backup.block_b_table_acl    : كل صلاحيات الجداول من pg_class.relacl (grantor, grantee,
--                                       privilege_type, is_grantable) لكل الأدوار.
--
-- الطريقة:
--   R-0: تثبيت دالة التراجع rls_backup.restore_batch(p_batch text, p_dry_run boolean) — مرة واحدة.
--   R-2: معاينة تراجع الدفعة الأولى (b1):  SELECT rls_backup.restore_batch('b1', true);
--   R-1: معاينة تراجع الدفعة الثانية (b2): SELECT rls_backup.restore_batch('b2', true);
--   R-EXEC: التنفيذ الفعلي: بدّل true إلى false.
--
-- ماذا يرجع بالضبط:
--   * السياسات: يحذف أي سياسة جديدة أو معدّلة (الاسم نفسه بخلاف في USING/WITH CHECK/roles/cmd)،
--     ويعيد إنشاء أي سياسة ناقصة أو معدّلة بنفس الاسم و permissive و cmd و roles و qual و with_check.
--   * الصلاحيات: يقارن صلاحيات الجداول الفعلية (aclexplode على relacl) مع اللقطة لكل جدول/دور/صلاحية:
--     يسحب أي صلاحية زائدة، ويمنح أي صلاحية ناقصة (مع WITH GRANT OPTION إذا كانت في اللقطة)،
--     ويضبط خيار المنح (GRANT OPTION) إذا اختلف.
--   * إعداد RLS لكل جدول (ENABLE / DISABLE ROW LEVEL SECURITY).
--   * وضع FORCE RLS لكل جدول (FORCE / NO FORCE ROW LEVEL SECURITY).
--
-- ضمانات:
--   * لا يُنفَّذ أي أوامر إلا بعد التحقق: وجود علامة الاكتمال، تطابق الأعداد مع السطر المحفوظ،
--     ووجود الجداول الـ12 في public. أي خلل = إيقاف قبل أي تغيير.
--   * التنفيذ الفعلي كله داخل معاملة فرعية واحدة: إذا فشل أي أمر أو لم يطابق الواقع اللقطة بعده،
--     تُلغى كل الأوامر ولا يتغير شيء.
--   * إعادة تشغيل المعاينة آمنة ولا تغيّر شيئًا (p_dry_run = true).
--   * لا يُحذف أي بيانات. الفهارس الجديدة (من B2) تبقى بعد التراجع.
--
-- حدود معروفة (مذكورة في تنبيهات بعد التنفيذ):
--   * "المانح" (grantor) في ACL: الصلاحية تُمنح من الدور الذي يشغّل التراجع (postgres) وليس بالضرورة
--     من المانح الأصلي؛ الصلاحية الفعلية نفسها تعود مطابقة. تنبيه فقط، لا يمنع التراجع.
--   * مالك الجدول لا يتغيّر (owner)؛ تنبيه إذا اختلف عن اللقطة.
--   * صلاحيات الأعمدة (column-level grants) غير مشمولة في اللقطة أصلًا.
--   * لا يشمل البيانات ولا الدوال/التريغرات.
--
-- ملاحظة: لا تحذف schema rls_backup إلا بعد أن تطمئن أن كل شيء مستقر.
-- -----------------------------------------------------------------------------------


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة R-0 — تثبيت دالة التراجع (تُنفَّذ مرة واحدة؛ إعادة تنفيذها آمنة)
-- ███████████████████████████████████████████████████████████████████████████████
CREATE OR REPLACE FUNCTION rls_backup.restore_batch(p_batch text, p_dry_run boolean DEFAULT true)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_snap         rls_backup.block_b_snapshots%ROWTYPE;
  v_tbls         text[];
  v_missing      text[];
  v_stmts        text[] := '{}';
  v_stmt         text;
  v_roles_csv    text;
  v_r            record;
  v_d_rls        int;
  v_d_pol        int;
  v_d_acl        int;
  v_d_grantor    int;
  v_d_owner      int;
BEGIN
  IF to_regclass('rls_backup.block_b_snapshots') IS NULL THEN
    RAISE NOTICE 'RESTORE [%]: snapshot tables not found in rls_backup — nothing to restore.', p_batch;
    RETURN;
  END IF;

  SELECT * INTO v_snap FROM rls_backup.block_b_snapshots WHERE batch = p_batch;
  IF NOT FOUND THEN
    RAISE NOTICE 'RESTORE [%]: no completed snapshot for this batch — nothing to restore.', p_batch;
    RETURN;
  END IF;

  SELECT array_agg(st.tablename ORDER BY st.tablename) INTO v_tbls
  FROM rls_backup.block_b_table_state st
  WHERE st.batch = p_batch;

  IF v_tbls IS NULL
     OR cardinality(v_tbls) <> v_snap.table_count
     OR (SELECT count(*) FROM rls_backup.block_b_policies  WHERE batch = p_batch) <> v_snap.policy_count
     OR (SELECT count(*) FROM rls_backup.block_b_table_acl WHERE batch = p_batch) <> v_snap.acl_count THEN
    RAISE EXCEPTION 'RESTORE [%]: snapshot rows do not match its completion marker — aborting before any change.', p_batch;
  END IF;

  SELECT array_agg(u.t) INTO v_missing
  FROM unnest(v_tbls) AS u(t)
  WHERE to_regclass(format('public.%I', u.t)) IS NULL;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'RESTORE [%]: snapshot tables missing from public: % — aborting.', p_batch, v_missing;
  END IF;

  -- 1) RLS و FORCE RLS
  FOR v_r IN
    SELECT st.tablename,
           st.rls_enabled,
           st.rls_forced,
           c.relrowsecurity      AS cur_rls,
           c.relforcerowsecurity AS cur_forced
    FROM rls_backup.block_b_table_state st
    JOIN pg_class c ON c.oid = to_regclass(format('public.%I', st.tablename))
    WHERE st.batch = p_batch
    ORDER BY st.tablename
  LOOP
    IF v_r.rls_enabled IS DISTINCT FROM v_r.cur_rls THEN
      v_stmts := v_stmts || format('ALTER TABLE public.%I %s ROW LEVEL SECURITY',
        v_r.tablename, CASE WHEN v_r.rls_enabled THEN 'ENABLE' ELSE 'DISABLE' END);
    END IF;
    IF v_r.rls_forced IS DISTINCT FROM v_r.cur_forced THEN
      v_stmts := v_stmts || format('ALTER TABLE public.%I %s ROW LEVEL SECURITY',
        v_r.tablename, CASE WHEN v_r.rls_forced THEN 'FORCE' ELSE 'NO FORCE' END);
    END IF;
  END LOOP;

  -- 2) السياسات: حذف أي سياسة حالية لا تطابق اللقطة (جديدة أو معدّلة)
  FOR v_r IN
    SELECT lp.tablename::text AS tablename, lp.policyname::text AS policyname
    FROM pg_policies lp
    WHERE lp.schemaname = 'public'
      AND lp.tablename::text = ANY (v_tbls)
      AND NOT EXISTS (
        SELECT 1
        FROM rls_backup.block_b_policies sp
        WHERE sp.batch = p_batch
          AND sp.tablename = lp.tablename::text
          AND sp.policyname = lp.policyname::text
          AND sp.permissive = lp.permissive
          AND sp.cmd = lp.cmd
          AND sp.qual IS NOT DISTINCT FROM lp.qual
          AND sp.with_check IS NOT DISTINCT FROM lp.with_check
          AND sp.roles <@ lp.roles AND lp.roles <@ sp.roles
      )
    ORDER BY lp.tablename, lp.policyname
  LOOP
    v_stmts := v_stmts || format('DROP POLICY %I ON public.%I', v_r.policyname, v_r.tablename);
  END LOOP;

  -- 2ب) إعادة إنشاء أي سياسة في اللقطة لا تطابق الواقع (ناقصة أو معدّلة)
  FOR v_r IN
    SELECT sp.*
    FROM rls_backup.block_b_policies sp
    WHERE sp.batch = p_batch
      AND NOT EXISTS (
        SELECT 1
        FROM pg_policies lp
        WHERE lp.schemaname = 'public'
          AND lp.tablename::text = sp.tablename
          AND lp.policyname::text = sp.policyname
          AND lp.permissive = sp.permissive
          AND lp.cmd = sp.cmd
          AND lp.qual IS NOT DISTINCT FROM sp.qual
          AND lp.with_check IS NOT DISTINCT FROM sp.with_check
          AND sp.roles <@ lp.roles AND lp.roles <@ sp.roles
      )
    ORDER BY sp.tablename, sp.policyname
  LOOP
    SELECT string_agg(
             CASE WHEN u.rn::text = 'public' THEN 'PUBLIC' ELSE quote_ident(u.rn::text) END,
             ', ' ORDER BY u.rn::text)
      INTO v_roles_csv
      FROM unnest(v_r.roles) AS u(rn);

    v_stmts := v_stmts || format(
      'CREATE POLICY %I ON public.%I AS %s FOR %s TO %s%s%s',
      v_r.policyname,
      v_r.tablename,
      v_r.permissive,
      v_r.cmd,
      v_roles_csv,
      CASE WHEN v_r.qual IS NOT NULL THEN format(' USING (%s)', v_r.qual) ELSE '' END,
      CASE WHEN v_r.with_check IS NOT NULL THEN format(' WITH CHECK (%s)', v_r.with_check) ELSE '' END
    );
  END LOOP;

  -- 3) صلاحيات الجداول: فرق دقيق بين الواقع واللقطة (لكل جدول/دور/صلاحية، مع خيار المنح)
  FOR v_r IN
    WITH live AS (
      SELECT c.relname::text AS tablename,
             CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END AS grantee,
             a.privilege_type,
             bool_or(a.is_grantable) AS grantable
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
      WHERE n.nspname = 'public' AND c.relname::text = ANY (v_tbls)
      GROUP BY 1, 2, 3
    ),
    snap AS (
      SELECT tablename, grantee, privilege_type, bool_or(is_grantable) AS grantable
      FROM rls_backup.block_b_table_acl
      WHERE batch = p_batch
      GROUP BY 1, 2, 3
    )
    SELECT coalesce(live.tablename, snap.tablename)             AS tablename,
           coalesce(live.grantee, snap.grantee)                 AS grantee,
           coalesce(live.privilege_type, snap.privilege_type)   AS privilege_type,
           live.grantable                                       AS live_grantable,
           snap.grantable                                       AS snap_grantable
    FROM live
    FULL JOIN snap
      ON snap.tablename = live.tablename
     AND snap.grantee = live.grantee
     AND snap.privilege_type = live.privilege_type
    ORDER BY 1, 2, 3
  LOOP
    IF v_r.snap_grantable IS NULL THEN
      v_stmts := v_stmts || format('REVOKE %s ON TABLE public.%I FROM %s',
        v_r.privilege_type, v_r.tablename,
        CASE WHEN v_r.grantee = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(v_r.grantee) END);
    ELSIF v_r.live_grantable IS NULL OR (v_r.snap_grantable AND NOT v_r.live_grantable) THEN
      v_stmts := v_stmts || format('GRANT %s ON TABLE public.%I TO %s%s',
        v_r.privilege_type, v_r.tablename,
        CASE WHEN v_r.grantee = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(v_r.grantee) END,
        CASE WHEN v_r.snap_grantable THEN ' WITH GRANT OPTION' ELSE '' END);
    ELSIF v_r.live_grantable AND NOT v_r.snap_grantable THEN
      v_stmts := v_stmts || format('REVOKE GRANT OPTION FOR %s ON TABLE public.%I FROM %s',
        v_r.privilege_type, v_r.tablename,
        CASE WHEN v_r.grantee = 'PUBLIC' THEN 'PUBLIC' ELSE quote_ident(v_r.grantee) END);
    END IF;
  END LOOP;

  -- 4) معاينة أو تنفيذ
  IF coalesce(p_dry_run, true) THEN
    FOREACH v_stmt IN ARRAY v_stmts LOOP
      RAISE NOTICE 'RESTORE [%] would run: %', p_batch, v_stmt;
    END LOOP;
    RAISE NOTICE 'RESTORE [%] DRY RUN: % statement(s) needed to return to snapshot. Nothing changed.',
      p_batch, cardinality(v_stmts);
    RETURN;
  END IF;

  -- 5) التنفيذ + التحقق داخل معاملة فرعية واحدة: إما كل شيء أو لا شيء
  BEGIN
    FOREACH v_stmt IN ARRAY v_stmts LOOP
      EXECUTE v_stmt;
    END LOOP;

    -- 5أ) RLS و FORCE RLS
    SELECT count(*) INTO v_d_rls
    FROM rls_backup.block_b_table_state st
    JOIN pg_class c ON c.oid = to_regclass(format('public.%I', st.tablename))
    WHERE st.batch = p_batch
      AND (st.rls_enabled IS DISTINCT FROM c.relrowsecurity
           OR st.rls_forced IS DISTINCT FROM c.relforcerowsecurity);

    -- 5ب) السياسات (مقارنة مجموعات في الاتجاهين، بترتيب موحّد للأدوار)
    WITH snp AS (
      SELECT sp.tablename, sp.policyname, sp.permissive,
             (SELECT string_agg(u.rn, ',' ORDER BY u.rn)
                FROM unnest(sp.roles::text[]) AS u(rn)) AS roles_csv,
             sp.cmd, sp.qual, sp.with_check
      FROM rls_backup.block_b_policies sp
      WHERE sp.batch = p_batch
    ),
    live AS (
      SELECT lp.tablename::text AS tablename, lp.policyname::text AS policyname, lp.permissive,
             (SELECT string_agg(u.rn, ',' ORDER BY u.rn)
                FROM unnest(lp.roles::text[]) AS u(rn)) AS roles_csv,
             lp.cmd, lp.qual, lp.with_check
      FROM pg_policies lp
      WHERE lp.schemaname = 'public' AND lp.tablename::text = ANY (v_tbls)
    )
    SELECT (SELECT count(*) FROM (SELECT * FROM snp EXCEPT SELECT * FROM live) a)
         + (SELECT count(*) FROM (SELECT * FROM live EXCEPT SELECT * FROM snp) b)
      INTO v_d_pol;

    -- 5ج) صلاحيات الجداول
    WITH live AS (
      SELECT c.relname::text AS tablename,
             CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END AS grantee,
             a.privilege_type,
             bool_or(a.is_grantable) AS grantable
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
      WHERE n.nspname = 'public' AND c.relname::text = ANY (v_tbls)
      GROUP BY 1, 2, 3
    ),
    snap AS (
      SELECT tablename, grantee, privilege_type, bool_or(is_grantable) AS grantable
      FROM rls_backup.block_b_table_acl
      WHERE batch = p_batch
      GROUP BY 1, 2, 3
    )
    SELECT (SELECT count(*) FROM (SELECT * FROM snap EXCEPT SELECT * FROM live) a)
         + (SELECT count(*) FROM (SELECT * FROM live EXCEPT SELECT * FROM snap) b)
      INTO v_d_acl;

    IF coalesce(v_d_rls, 0) > 0 OR coalesce(v_d_pol, 0) > 0 OR coalesce(v_d_acl, 0) > 0 THEN
      RAISE EXCEPTION 'RESTORE [%] VERIFY FAILED after restore: RLS/FORCE diffs %, policy diffs %, grant diffs %',
        p_batch, v_d_rls, v_d_pol, v_d_acl;
    END IF;

    -- 5د) ملاحظات لا تمنع التراجع: المانح والمالك
    WITH live AS (
      SELECT c.relname::text AS tablename,
             pg_get_userbyid(a.grantor)::text AS grantor,
             CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee)::text END AS grantee,
             a.privilege_type, a.is_grantable
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
      WHERE n.nspname = 'public' AND c.relname::text = ANY (v_tbls)
    )
    SELECT count(*) INTO v_d_grantor
    FROM rls_backup.block_b_table_acl s
    WHERE s.batch = p_batch
      AND NOT EXISTS (
        SELECT 1 FROM live l
        WHERE l.tablename = s.tablename AND l.grantor = s.grantor
          AND l.grantee = s.grantee AND l.privilege_type = s.privilege_type
          AND l.is_grantable = s.is_grantable
      );

    SELECT count(*) INTO v_d_owner
    FROM rls_backup.block_b_table_state st
    JOIN pg_class c ON c.oid = to_regclass(format('public.%I', st.tablename))
    WHERE st.batch = p_batch
      AND st.table_owner IS DISTINCT FROM pg_get_userbyid(c.relowner)::text;
  EXCEPTION
    WHEN OTHERS THEN
      RAISE NOTICE 'RESTORE [%] ABORTED: all % planned statement(s) were undone (nothing changed). Error: %',
        p_batch, cardinality(v_stmts), SQLERRM;
      RAISE;
  END;

  IF v_d_grantor > 0 THEN
    RAISE NOTICE 'RESTORE [%] note: % grant row(s) now have a different grantor label (effective privileges match snapshot, % clients unaffected).',
      p_batch, v_d_grantor, v_snap.client_acl_count;
  END IF;
  IF v_d_owner > 0 THEN
    RAISE NOTICE 'RESTORE [%] note: % table(s) have a different owner than in the snapshot (owner was not changed by the restore).',
      p_batch, v_d_owner;
  END IF;

  RAISE NOTICE 'RESTORE [%] DONE: % statement(s) executed; RLS/FORCE, % policies, % ACL entries match snapshot.',
    p_batch, cardinality(v_stmts), v_snap.policy_count, v_snap.acl_count;
END
$fn$;

REVOKE ALL ON FUNCTION rls_backup.restore_batch(text, boolean) FROM PUBLIC, anon, authenticated;


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة R-2 — معاينة تراجع الدفعة الأولى (b1) — لا تغيّر شيئًا
-- المتوقع الآن (قبل B1-3): RESTORE [b1] DRY RUN: 0 statement(s) needed to return to snapshot. Nothing changed.
-- بعد B1-3 سيكون العدد 12 ALTER TABLE ENABLE RLS + 26 CREATE POLICY + صلاحيات anon/authenticated المسحوبة.
-- ███████████████████████████████████████████████████████████████████████████████
SELECT rls_backup.restore_batch('b1', true);


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة R-1 — معاينة تراجع الدفعة الثانية (b2) — لا تغيّر شيئًا
-- قبل تنفيذ B2 المتوقع: RESTORE [b2]: no completed snapshot for this batch — nothing to restore.
-- ███████████████████████████████████████████████████████████████████████████████
SELECT rls_backup.restore_batch('b2', true);


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة R-EXEC — التنفيذ الفعلي للتراجع (بدّل true إلى false)
-- نفّذ دفعة واحدة فقط في كل مرة:
--   تراجع الدفعة الثانية أولًا (لو عُلّقت توابع على B2):  SELECT rls_backup.restore_batch('b2', false);
--   ثم تراجع الدفعة الأولى:                              SELECT rls_backup.restore_batch('b1', false);
-- كل تنفيذ إما ينجح كاملًا أو يتراجع كاملًا. راجع Messages للتأكد من سطر RESTORE [...] DONE.
-- ███████████████████████████████████████████████████████████████████████████████


-- ███████████████████████████████████████████████████████████████████████████████
-- الكتلة R-3 — تحقق (قراءة فقط)
-- ███████████████████████████████████████████████████████████████████████████████

-- 1) اللقطات المحفوظة
SELECT * FROM rls_backup.block_b_snapshots ORDER BY batch;

-- 2) نظرة سريعة على الفروقات الحالية لكل دفعة (0 = مطابق)
SELECT s.batch,
       s.table_count,
       s.policy_count,
       s.acl_count,
       s.completed_at,
       (SELECT count(*)
          FROM rls_backup.block_b_table_state st
          JOIN pg_class c ON c.oid = to_regclass(format('public.%I', st.tablename))
         WHERE st.batch = s.batch
           AND (st.rls_enabled IS DISTINCT FROM c.relrowsecurity
                OR st.rls_forced IS DISTINCT FROM c.relforcerowsecurity)) AS rls_force_diffs,
       (SELECT count(*)
          FROM pg_policies lp
         WHERE lp.schemaname = 'public'
           AND lp.tablename::text = ANY (ARRAY(
                 SELECT tablename FROM rls_backup.block_b_table_state WHERE batch = s.batch))
           AND NOT EXISTS (
                 SELECT 1 FROM rls_backup.block_b_policies sp
                 WHERE sp.batch = s.batch
                   AND sp.tablename = lp.tablename::text
                   AND sp.policyname = lp.policyname::text)) AS live_policies_not_in_snapshot,
       (SELECT count(*)
          FROM rls_backup.block_b_policies sp
         WHERE sp.batch = s.batch
           AND NOT EXISTS (
                 SELECT 1 FROM pg_policies lp
                 WHERE lp.schemaname = 'public'
                   AND lp.tablename::text = sp.tablename
                   AND lp.policyname::text = sp.policyname)) AS snapshot_policies_missing_live
FROM rls_backup.block_b_snapshots s
ORDER BY s.batch;

-- 3) السياسات الحالية على الجداول المستهدفة (بعد التراجع يجب أن تطابق اللقطة)
SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename = ANY (ARRAY[
    'profiles', 'user_roles', 'payments', 'sales_invoices', 'mobile_app_settings',
    'clients', 'customers', 'employees', 'favorites', 'funds', 'invoices', 'messages',
    'prices', 'properties', 'shipments', 'vouchers', 'sidebar_buttons'])
ORDER BY tablename, policyname;
