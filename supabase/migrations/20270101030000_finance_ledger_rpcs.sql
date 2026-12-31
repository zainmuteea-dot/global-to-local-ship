-- -----------------------------------------------------------------------------------
-- دفتر المالية الحقيقي: جدولا funds و vouchers (سندات القبض التلقائية القائمة في الإنتاج)
--
-- الخلفية: لوحة الإدارة اعتمدت جدول finance_vouchers غير الموجود في قاعدة الإنتاج، بينما
-- الدفتر الفعلي هو public.vouchers (15 سند قبض) المرتبط بـ public.funds. كما أن Block B1
-- يقفل funds/vouchers على service_role، لذلك تُفتح كل عمليات القراءة/الإنشاء/الحذف عبر
-- دوال SECURITY DEFINER تتحقق من صلاحية finance.
--
-- ملاحظة: Block B1 يسحب كل الصلاحيات من anon/authenticated على funds و vouchers. إن كانت
-- هناك Trigger على payments تكتب السندات التلقائية فستحتاج SECURITY DEFINER (أو ملكية
-- postgres) — تحقق بعد التنفيذ من أن اعتماد دفعة ينشئ سند قبض.
-- -----------------------------------------------------------------------------------

-- 1) قفل funds و vouchers كما في B1 (قابل لإعادة التشغيل)
DO $lock_ledger$
DECLARE
  t text;
  pol record;
BEGIN
  FOREACH t IN ARRAY ARRAY['funds', 'vouchers']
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
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END
$lock_ledger$;

-- 2) قراءة الدفتر: المحافظ + السندات
CREATE OR REPLACE FUNCTION public.finance_ledger()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول' USING ERRCODE = '42501';
  END IF;

  IF NOT public.current_user_has_permission('finance', 'view') THEN
    RAISE EXCEPTION 'لا تملك صلاحية عرض المالية' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'funds', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', f.id,
          'name', f.name,
          'type', f.type,
          'currency', f.currency
        ) ORDER BY f.created_at NULLS LAST, f.name
      )
      FROM public.funds f
    ), '[]'::jsonb),
    'vouchers', COALESCE((
      SELECT jsonb_agg(rows.item ORDER BY rows.created_at DESC)
      FROM (
        SELECT jsonb_build_object(
          'id', v.id,
          'voucher_number', v.voucher_number,
          'voucher_type', v.type::text,
          'amount', v.amount,
          'currency', v.currency,
          'fund_id', v.fund_id,
          'fund_name', f.name,
          'description', v.description,
          'source', CASE
            WHEN v.payment_id IS NOT NULL OR COALESCE(v.description, '') ILIKE 'سند قبض تلقائي%' THEN 'auto'
            ELSE 'manual'
          END,
          'created_by', v.created_by,
          'created_at', v.created_at
        ) AS item,
        v.created_at
        FROM public.vouchers v
        LEFT JOIN public.funds f ON f.id = v.fund_id
        ORDER BY v.created_at DESC
        LIMIT 1000
      ) rows
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END
$function$;

-- 3) تسجيل سند قبض/صرف يدوي
CREATE OR REPLACE FUNCTION public.finance_create_voucher(
  _fund_id uuid,
  _voucher_type text,
  _amount numeric,
  _currency text,
  _party text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_type_fmt text;
  v_currency_fmt text;
  v_next_number integer;
  v_id uuid;
  v_description text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول' USING ERRCODE = '42501';
  END IF;

  IF NOT public.current_user_has_permission('finance', 'manage') THEN
    RAISE EXCEPTION 'لا تملك صلاحية إدارة المالية' USING ERRCODE = '42501';
  END IF;

  IF _voucher_type IS NULL OR _voucher_type NOT IN ('receipt', 'payment') THEN
    RAISE EXCEPTION 'نوع السند غير صالح' USING ERRCODE = '22023';
  END IF;

  IF _amount IS NULL OR _amount <= 0 OR _amount > 1000000000000 THEN
    RAISE EXCEPTION 'المبلغ يجب أن يكون أكبر من صفر' USING ERRCODE = '22023';
  END IF;

  IF _currency IS NULL OR upper(btrim(_currency)) NOT IN ('YER', 'SAR', 'USD') THEN
    RAISE EXCEPTION 'العملة غير مدعومة' USING ERRCODE = '22023';
  END IF;

  IF _fund_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.funds WHERE id = _fund_id) THEN
    RAISE EXCEPTION 'الصندوق المحدد غير موجود' USING ERRCODE = '22023';
  END IF;

  IF _party IS NOT NULL AND char_length(btrim(_party)) > 200 THEN
    RAISE EXCEPTION 'اسم المستفيد طويل جدًا' USING ERRCODE = '22023';
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod) INTO v_type_fmt
  FROM pg_attribute a
  WHERE a.attrelid = 'public.vouchers'::regclass AND a.attname = 'type' AND a.attnum > 0;

  SELECT format_type(a.atttypid, a.atttypmod) INTO v_currency_fmt
  FROM pg_attribute a
  WHERE a.attrelid = 'public.vouchers'::regclass AND a.attname = 'currency' AND a.attnum > 0;

  IF v_type_fmt IS NULL OR v_currency_fmt IS NULL THEN
    RAISE EXCEPTION 'جدول vouchers غير مهيأ' USING ERRCODE = '42P01';
  END IF;

  v_description := NULLIF(btrim(COALESCE(_party, '')), '');

  -- ترقيم تسلسلي آمن عبر قفل استشاري على معاملة الترحيل
  PERFORM pg_advisory_xact_lock(hashtext('public.vouchers.voucher_number'));
  SELECT COALESCE(MAX(voucher_number), 0) + 1 INTO v_next_number FROM public.vouchers;

  EXECUTE format(
    'INSERT INTO public.vouchers (id, voucher_number, type, fund_id, amount, currency, description, created_by)
     VALUES ($1, $2, $3::%s, $4, $5, $6::%s, $7, $8)
     RETURNING id',
    v_type_fmt,
    v_currency_fmt
  )
  INTO v_id
  USING gen_random_uuid(), v_next_number, _voucher_type, _fund_id, round(_amount, 2), upper(btrim(_currency)), v_description, v_uid;

  RETURN jsonb_build_object(
    'id', v_id,
    'voucher_number', v_next_number,
    'voucher_type', _voucher_type,
    'amount', round(_amount, 2),
    'currency', upper(btrim(_currency)),
    'fund_id', _fund_id,
    'description', v_description,
    'source', 'manual',
    'created_by', v_uid,
    'created_at', now()
  );
END
$function$;

-- 4) حذف سند يدوي فقط (السندات التلقائية مرتبطة بدفعات ولا تُحذف من هنا)
CREATE OR REPLACE FUNCTION public.finance_delete_voucher(_voucher_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_payment_id uuid;
  v_found boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول' USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.has_role(v_uid, 'admin'::public.app_role)
    OR public.current_user_has_permission('finance', 'delete')
  ) THEN
    RAISE EXCEPTION 'الحذف متاح للمشرف العام فقط' USING ERRCODE = '42501';
  END IF;

  SELECT true, payment_id INTO v_found, v_payment_id
  FROM public.vouchers
  WHERE id = _voucher_id;

  IF NOT COALESCE(v_found, false) THEN
    RETURN false;
  END IF;

  IF v_payment_id IS NOT NULL THEN
    RAISE EXCEPTION 'لا يمكن حذف سند تلقائي مرتبط بدفعة عميل' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.vouchers WHERE id = _voucher_id;
  RETURN true;
END
$function$;

-- 5) الصلاحيات على الدوال
REVOKE ALL ON FUNCTION public.finance_ledger() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finance_create_voucher(uuid, text, numeric, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finance_delete_voucher(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.finance_ledger() TO authenticated;
GRANT EXECUTE ON FUNCTION public.finance_create_voucher(uuid, text, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finance_delete_voucher(uuid) TO authenticated;
