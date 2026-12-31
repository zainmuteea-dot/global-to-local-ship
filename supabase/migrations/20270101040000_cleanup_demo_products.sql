-- -----------------------------------------------------------------------------------
-- تنظيف صفوف منتجات تجريبية/غير صالحة ظهرت في متجر الإنتاج (public.products):
--   * أسماء اختبارية: jhgjg, hvjhv
--   * اسم المنتج = رابط صفحة تحقق SHEIN (captcha) وليس منتجًا
--   * صورة المنتج = رابط صفحة تحقق SHEIN
--
-- الحذف محصور بهذه الحالات فقط، وأي صف مرتبط بجدول آخر يُتخطى (لا يُحذف) مع رسالة NOTICE.
-- -----------------------------------------------------------------------------------

DO $cleanup$
DECLARE
  r record;
  skipped text := '';
  deleted integer := 0;
BEGIN
  IF to_regclass('public.products') IS NULL THEN
    RAISE NOTICE 'table public.products not found; cleanup skipped';
    RETURN;
  END IF;

  FOR r IN
    SELECT id, name
    FROM public.products
    WHERE btrim(COALESCE(name, '')) IN ('jhgjg', 'hvjhv')
       OR COALESCE(name, '') ~* '^https?://'
       OR COALESCE(image_url, '') ~* 'shein\.com/risk'
       OR COALESCE(product_url, '') ~* 'shein\.com/risk'
  LOOP
    BEGIN
      DELETE FROM public.products WHERE id = r.id;
      deleted := deleted + 1;
      RAISE NOTICE 'deleted junk product % (%)', r.id, left(COALESCE(r.name, ''), 40);
    EXCEPTION WHEN foreign_key_violation THEN
      skipped := skipped || r.id::text || ';';
      RAISE NOTICE 'skipped product % — referenced by another table', r.id;
    END;
  END LOOP;

  RAISE NOTICE 'cleanup finished: % deleted, skipped ids: %', deleted, COALESCE(NULLIF(skipped, ''), '(none)');
END
$cleanup$;
