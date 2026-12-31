-- FIX-111: إكمال إصلاحين في قاعدة الإنتاج (يُشغَّل يدويًا في SQL Editor).
-- 1) admin_set_shipment_stage: القيد في shipment_notification_events كان قد اتسع للأكواد الـ15،
--    لكن الدالة الحية بقيت تقبل الأكواد القديمة الثمانية فقط، فأي زر من أزرار المراحل الـ11
--    (accepted, pricing, priced_waiting_pay, processing, international_ship, shipped, local_warehouse)
--    يرجع invalid_stage. هنا تُستبدل الدالة بنفس جسم 20261228000000_order_status_11_steps.sql.
-- 2) track_order(text,text): كانت تعيد orders.created_at (timestamp بلا منطقة زمنية) في عمود
--    معرّف timestamptz فيفشل PostgreSQL بـ structure of query does not match function result type،
--    وكانت تطابق أي طلب عندما يكون الهاتف NULL أو ''. الآن يُحوَّل created_at إلى timestamptz بمنطقة UTC
--    ويُشترط هاتف من 9 أرقام يطابق آخر 9 أرقام من هاتف الطلب.
-- الصلاحيات كما هي: track_order لـ service_role فقط (لا يُمنح anon أي EXECUTE)، ولا تعديل على أي صف في orders.

ALTER TABLE public.shipment_notification_events
  DROP CONSTRAINT IF EXISTS shipment_notification_events_stage_code_check;
ALTER TABLE public.shipment_notification_events
  ADD CONSTRAINT shipment_notification_events_stage_code_check CHECK (stage_code IN (
    'new', 'payment_review', 'purchased', 'international_warehouse', 'international_transit', 'customs_local', 'out_for_delivery', 'delivered', 'accepted', 'pricing', 'priced_waiting_pay', 'processing', 'international_ship', 'shipped', 'local_warehouse'
  ));

CREATE OR REPLACE FUNCTION public.admin_set_shipment_stage(
  _order_id uuid,
  _stage_code text,
  _action text,
  _channel text,
  _message text,
  _courier_name text DEFAULT NULL,
  _courier_phone text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_status text;
  v_current_rank integer;
  v_requested_rank integer;
  v_delivery_state text;
  v_event_type text;
  v_stage_codes text[] := ARRAY[
    'new', 'accepted', 'pricing', 'priced_waiting_pay', 'purchased', 'processing', 'international_ship', 'shipped', 'local_warehouse', 'out_for_delivery', 'delivered'
  ];
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'staff'::public.app_role)
  ) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF _stage_code IS NULL OR NOT (_stage_code = ANY(v_stage_codes)) THEN
    RAISE EXCEPTION 'invalid_stage';
  END IF;
  IF _action NOT IN ('advance','notify') OR _channel NOT IN ('app','whatsapp') THEN
    RAISE EXCEPTION 'invalid_action_or_channel';
  END IF;
  IF _message IS NULL OR length(trim(_message)) = 0 OR length(_message) > 4000 THEN
    RAISE EXCEPTION 'invalid_message';
  END IF;
  IF _action = 'advance' AND _stage_code = 'out_for_delivery'
     AND (nullif(trim(coalesce(_courier_name,'')), '') IS NULL
          OR nullif(trim(coalesce(_courier_phone,'')), '') IS NULL) THEN
    RAISE EXCEPTION 'courier_required';
  END IF;

  SELECT user_id, status INTO v_user_id, v_status
  FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE = 'P0002'; END IF;

  -- نفس ربط القيم القديمة في src/lib/order-status.ts (قيمة فارغة = أول مرحلة كما تعرضها اللوحة).
  v_current_rank := CASE lower(trim(coalesce(v_status,'')))
      WHEN '' THEN 0
      WHEN 'new' THEN 0
      WHEN 'تم استلام الطلب' THEN 0
      WHEN 'جديد' THEN 0
      WHEN 'pending' THEN 0
      WHEN 'awaiting_review' THEN 0
      WHEN 'استلام الطلب والتدقيق' THEN 0
      WHEN 'استلام الطلب والاعتماد' THEN 0
      WHEN 'بانتظار التأكيد' THEN 0
      WHEN 'accepted' THEN 1
      WHEN 'تم قبول الطلب' THEN 1
      WHEN 'confirmed' THEN 1
      WHEN 'تم التأكيد' THEN 1
      WHEN 'طلب معتمد ومؤكد' THEN 1
      WHEN 'pricing' THEN 2
      WHEN 'جارِ التسعير' THEN 2
      WHEN 'reviewing' THEN 2
      WHEN 'قيد المراجعة' THEN 2
      WHEN 'جارٍ التسعير' THEN 2
      WHEN 'جاري التسعير' THEN 2
      WHEN 'جار التسعير' THEN 2
      WHEN 'قيد التسعير' THEN 2
      WHEN 'priced_waiting_pay' THEN 3
      WHEN 'بانتظار الدفع' THEN 3
      WHEN 'payment_review' THEN 3
      WHEN 'awaiting_payment' THEN 3
      WHEN 'unpaid' THEN 3
      WHEN 'غير مدفوع' THEN 3
      WHEN 'تدقيق مالي' THEN 3
      WHEN 'التدقيق المالي والدفع' THEN 3
      WHEN 'purchased' THEN 4
      WHEN 'تم الشراء' THEN 4
      WHEN 'تم الشراء من المتجر' THEN 4
      WHEN 'قيد الشراء' THEN 4
      WHEN 'قيد الشراء والتجهيز' THEN 4
      WHEN 'الشراء من المتجر الدولي' THEN 4
      WHEN 'processing' THEN 5
      WHEN 'قيد التجهيز' THEN 5
      WHEN 'preparing' THEN 5
      WHEN 'warehouse_china' THEN 5
      WHEN 'international_warehouse' THEN 5
      WHEN 'المستودع الدولي' THEN 5
      WHEN 'مستودع الصين' THEN 5
      WHEN 'وصول المستودع الدولي' THEN 5
      WHEN 'وصول مستودع التجميع الدولي' THEN 5
      WHEN 'قيد التجهيز والتغليف' THEN 5
      WHEN 'international_ship' THEN 6
      WHEN 'شحن دولي' THEN 6
      WHEN 'international_transit' THEN 6
      WHEN 'الشحن الدولي في الترانزيت' THEN 6
      WHEN 'shipped' THEN 7
      WHEN 'تم الشحن' THEN 7
      WHEN 'local_warehouse' THEN 8
      WHEN 'وصل المستودع المحلي' THEN 8
      WHEN 'customs_local' THEN 8
      WHEN 'الفرز والتوصيل' THEN 8
      WHEN 'الجمارك والفرز بالمستودع المحلي' THEN 8
      WHEN 'بالمستودع المحلي باليمن' THEN 8
      WHEN 'out_for_delivery' THEN 9
      WHEN 'خرج للتوصيل' THEN 9
      WHEN 'جاري التوصيل مع المندوب' THEN 9
      WHEN 'جارٍ التوصيل مع المندوب' THEN 9
      WHEN 'delivered' THEN 10
      WHEN 'تم التسليم' THEN 10
      WHEN 'completed' THEN 10
      WHEN 'مكتمل' THEN 10
      WHEN 'تم التسليم بنجاح' THEN 10
      WHEN 'تم التسليم للعميل بنجاح' THEN 10
    ELSE -1 END;
  v_requested_rank := array_position(v_stage_codes, _stage_code) - 1;

  IF _action = 'advance' THEN
    IF v_current_rank < 0 OR v_requested_rank <= v_current_rank THEN
      RAISE EXCEPTION 'stage_must_advance';
    END IF;
    UPDATE public.orders
    SET status = _stage_code,
        courier_name = CASE WHEN _stage_code = 'out_for_delivery' THEN nullif(trim(coalesce(_courier_name,'')), '') ELSE courier_name END,
        courier_phone = CASE WHEN _stage_code = 'out_for_delivery' THEN nullif(trim(coalesce(_courier_phone,'')), '') ELSE courier_phone END
    WHERE id = _order_id;
  END IF;

  v_event_type := CASE WHEN _action = 'advance' THEN 'stage' ELSE 'reminder' END;
  IF _channel = 'whatsapp' THEN
    v_delivery_state := 'prepared';
  ELSIF v_user_id IS NULL THEN
    v_delivery_state := 'no_account';
  ELSE
    INSERT INTO public.notifications(user_id, title, body)
    VALUES (v_user_id, 'تحديث حالة الطلب', _message);
    v_delivery_state := 'created';
  END IF;

  INSERT INTO public.shipment_notification_events
    (order_id, stage_code, channel, delivery_state, event_type, message)
  VALUES
    (_order_id, _stage_code, _channel, v_delivery_state, v_event_type, _message);

  RETURN jsonb_build_object('notification_state', v_delivery_state, 'event_type', v_event_type);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_set_shipment_stage(uuid,text,text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_shipment_stage(uuid,text,text,text,text,text,text) TO authenticated;


-- =====================================================================================
-- F-01 — إصلاح تتبع العميل track_order(text,text)
-- * نوع الإرجاع والاسم لا يتغيران، لذا لا حاجة إلى DROP ولا يُفقد أي GRANT.
-- * تحويل created_at إلى timestamptz بمنطقة UTC يطابق نوع العمود المعلن في RETURNS TABLE
--   (orders.created_at يخزّن الوقت بنفس طريقة now()::timestamp في قاعدة UTC).
-- * لا يُقبل هاتف فارغ/NULL: يجب أن يحتوي 9 أرقام على الأقل بعد التنظيف، وتُقارن آخر 9 أرقام.
-- =====================================================================================
CREATE OR REPLACE FUNCTION public.track_order(_code text, _phone text)
RETURNS TABLE(
  tracking_code text,
  status text,
  customer_phone text,
  phone text,
  product_name text,
  created_at timestamp with time zone,
  updated_at timestamp with time zone
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone_digits text;
BEGIN
  v_phone_digits := RIGHT(REGEXP_REPLACE(COALESCE(_phone, ''), '[^0-9]', '', 'g'), 9);

  IF _code IS NULL OR length(trim(_code)) = 0 OR length(v_phone_digits) <> 9 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    o.tracking_code::TEXT,
    o.status::TEXT,
    COALESCE(o.phone, o.customer_phone)::TEXT AS customer_phone,
    COALESCE(o.phone, o.customer_phone)::TEXT AS phone,
    COALESCE(o.product_name, o.product_title, o.notes, o.product_link, 'منتج')::TEXT AS product_name,
    (o.created_at AT TIME ZONE 'UTC') AS created_at,
    o.updated_at
  FROM public.orders o
  WHERE UPPER(TRIM(o.tracking_code)) = UPPER(TRIM(_code))
    AND RIGHT(REGEXP_REPLACE(COALESCE(o.phone, o.customer_phone, ''), '[^0-9]', '', 'g'), 9) = v_phone_digits;
END;
$$;

REVOKE ALL ON FUNCTION public.track_order(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_order(text, text) TO service_role;
