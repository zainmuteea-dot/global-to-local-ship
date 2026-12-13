-- 20261213010000_international_products.sql
-- منتجات دولية مختارة تظهر في رئيسية تطبيق الجوال تحت «المتاجر العالمية».
-- تُدار من صفحة إعدادات تطبيق الجوال (/admin/mobile-app). القراءة العامة للمنتجات المفعّلة فقط، والتعديل للإدارة.

CREATE TABLE IF NOT EXISTS public.international_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store text NOT NULL CHECK (store IN ('shein','aliexpress','amazon','noon','temu','ebay','other')),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  price numeric(12,2) NOT NULL CHECK (price >= 0 AND price <= 100000000),
  currency text NOT NULL DEFAULT 'SAR' CHECK (currency IN ('SAR','USD','YER')),
  old_price numeric(12,2) NULL CHECK (old_price IS NULL OR old_price >= 0),
  image_url text NOT NULL CHECK (image_url ~* '^https://'),
  product_url text NOT NULL CHECK (product_url ~* '^https://'),
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS international_products_active_sort_idx
  ON public.international_products (is_active, sort_order, created_at DESC);

ALTER TABLE public.international_products ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.international_products FROM PUBLIC;
GRANT SELECT ON TABLE public.international_products TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.international_products TO authenticated;

DROP POLICY IF EXISTS international_products_public_read ON public.international_products;
CREATE POLICY international_products_public_read
  ON public.international_products FOR SELECT TO anon, authenticated
  USING (is_active OR public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS international_products_admin_insert ON public.international_products;
CREATE POLICY international_products_admin_insert
  ON public.international_products FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS international_products_admin_update ON public.international_products;
CREATE POLICY international_products_admin_update
  ON public.international_products FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS international_products_admin_delete ON public.international_products;
CREATE POLICY international_products_admin_delete
  ON public.international_products FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));
