-- -----------------------------------------------------------------------------------
-- تقييمات العملاء الحقيقية (public.customer_reviews) بدل التقييمات المكتوبة يدويًا.
--
-- القواعد:
--   * أي زائر يقرأ التقييمات المنشورة فقط (is_published = true).
--   * المستخدم المسجّل يرى تقييمه أيضًا ويستطيع إرساله مرة واحدة (يُنشر بعد المراجعة).
--   * لا يستطيع المستخدم نشر تقييمه بنفسه (WITH CHECK is_published = false).
--   * المشرف/الموظف (أو صلاحية customers/manage) يراجع وينشر من لوحة Supabase.
-- -----------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.customer_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 2 AND 60),
  city text CHECK (city IS NULL OR char_length(btrim(city)) <= 60),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  quote text NOT NULL CHECK (char_length(btrim(quote)) BETWEEN 10 AND 500),
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CONSTRAINT customer_reviews_one_per_user UNIQUE (user_id)
);

ALTER TABLE public.customer_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.customer_reviews TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.customer_reviews TO authenticated;

DROP POLICY IF EXISTS customer_reviews_public_read ON public.customer_reviews;
CREATE POLICY customer_reviews_public_read
  ON public.customer_reviews
  FOR SELECT
  TO anon, authenticated
  USING (
    is_published
    OR user_id = auth.uid()
    OR public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'staff'::public.app_role)
    OR public.current_user_has_permission('customers', 'manage')
  );

DROP POLICY IF EXISTS customer_reviews_insert_own ON public.customer_reviews;
CREATE POLICY customer_reviews_insert_own
  ON public.customer_reviews
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid() AND is_published = false);

DROP POLICY IF EXISTS customer_reviews_update_own ON public.customer_reviews;
CREATE POLICY customer_reviews_update_own
  ON public.customer_reviews
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND is_published = false);

DROP POLICY IF EXISTS customer_reviews_moderation ON public.customer_reviews;
CREATE POLICY customer_reviews_moderation
  ON public.customer_reviews
  FOR ALL
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'staff'::public.app_role)
    OR public.current_user_has_permission('customers', 'manage')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'staff'::public.app_role)
    OR public.current_user_has_permission('customers', 'manage')
  );

-- نشر تقييم يجعل published_at مطابقًا لحالة النشر
CREATE OR REPLACE FUNCTION public.customer_reviews_touch_published_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  IF NEW.is_published AND NOT COALESCE(OLD.is_published, false) THEN
    NEW.published_at := now();
  ELSIF NOT NEW.is_published THEN
    NEW.published_at := NULL;
  END IF;
  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS customer_reviews_published_at ON public.customer_reviews;
CREATE TRIGGER customer_reviews_published_at
  BEFORE INSERT OR UPDATE ON public.customer_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.customer_reviews_touch_published_at();
