-- إعادة اسم العميل ضمن نتيجة track_order(text,text) ليظهر الاسم الحقيقي في صفحة التتبع.
-- الدالة كانت تعيد 7 أعمدة بلا الاسم، فتضطر الصفحة لعرض اسم عام.
-- تغيير أعمدة الإرجاع يستلزم إعادة إنشاء الدالة (DROP + CREATE)، ثم إعادة منح EXECUTE كما كانت،
-- مع الإبقاء على شرط المطابقة: كود التتبع + آخر 9 أرقام من الهاتف معًا.

DROP FUNCTION IF EXISTS public.track_order(text, text);

CREATE FUNCTION public.track_order(_code text, _phone text)
RETURNS TABLE(
  tracking_code text,
  status text,
  customer_phone text,
  phone text,
  customer_name text,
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
    NULLIF(TRIM(COALESCE(o.customer_name, '')), '')::TEXT AS customer_name,
    COALESCE(o.product_name, o.product_title, o.notes, o.product_link, 'منتج')::TEXT AS product_name,
    (o.created_at AT TIME ZONE 'UTC') AS created_at,
    o.updated_at
  FROM public.orders o
  WHERE UPPER(TRIM(o.tracking_code)) = UPPER(TRIM(_code))
    AND RIGHT(REGEXP_REPLACE(COALESCE(o.phone, o.customer_phone, ''), '[^0-9]', '', 'g'), 9) = v_phone_digits;
END;
$$;

REVOKE ALL ON FUNCTION public.track_order(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_order(text, text) TO anon, authenticated, service_role;
