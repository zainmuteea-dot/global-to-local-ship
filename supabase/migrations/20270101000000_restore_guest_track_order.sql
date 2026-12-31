-- إعادة تتبع الزوار عبر track_order(text,text) الآمنة.
-- التطبيق (سوق الشامل موبايل) والموقع يستدعيان الدالة بمفتاح publishable بلا تسجيل دخول،
-- والدالة تشترط كود التتبع مع آخر 9 أرقام من هاتف الطلب وتعيد 7 أعمدة محدودة فقط.
-- جدول orders يبقى محمياً بـ RLS بلا أي صلاحية SELECT لـ anon.
-- النسخة القديمة track_order(text) كانت تعيد صف الطلب كاملاً بلا تحقق من الهاتف، فتُحذف.

DROP FUNCTION IF EXISTS public.track_order(text);

REVOKE ALL ON FUNCTION public.track_order(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_order(text, text) TO anon, authenticated, service_role;
