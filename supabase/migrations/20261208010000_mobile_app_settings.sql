-- 20261208010000_mobile_app_settings.sql
-- إعدادات تطبيق الجوال: صف واحد فقط يُدار من لوحة الإدارة (/admin/mobile-app).
-- القراءة عامة حتى يقرأها التطبيق قبل تسجيل الدخول، والتعديل للإدارة فقط.
-- يفترض وجود public.app_role وpublic.has_role(uuid, app_role) كما في ترحيلات الأدوار الحالية.

CREATE TABLE IF NOT EXISTS public.mobile_app_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  app_name text NOT NULL DEFAULT 'السوق الشامل'
    CHECK (char_length(btrim(app_name)) BETWEEN 1 AND 60),
  logo_url text NULL CHECK (logo_url IS NULL OR logo_url ~* '^https://'),
  primary_color text NOT NULL DEFAULT '#2054B5'
    CHECK (primary_color ~* '^#[0-9a-f]{6}$'),
  whatsapp_number text NOT NULL DEFAULT '967772399744'
    CHECK (whatsapp_number ~ '^[0-9]{8,15}$'),
  banner_url text NULL CHECK (banner_url IS NULL OR banner_url ~* '^https://'),
  delivery_fee numeric(12,2) NOT NULL DEFAULT 0
    CHECK (delivery_fee >= 0 AND delivery_fee <= 10000000),
  is_app_enabled boolean NOT NULL DEFAULT true,
  updated_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.mobile_app_settings IS
  'إعدادات تطبيق الجوال (صف واحد). تُعدّل من صفحة إعدادات تطبيق الجوال في لوحة الإدارة.';
COMMENT ON COLUMN public.mobile_app_settings.delivery_fee IS 'رسوم التوصيل بالريال اليمني.';
COMMENT ON COLUMN public.mobile_app_settings.is_app_enabled IS 'false يعني إيقاف التطبيق للعملاء.';

ALTER TABLE public.mobile_app_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.mobile_app_settings FROM PUBLIC;
GRANT SELECT ON TABLE public.mobile_app_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.mobile_app_settings TO authenticated;

DROP POLICY IF EXISTS mobile_app_settings_public_read ON public.mobile_app_settings;
CREATE POLICY mobile_app_settings_public_read
  ON public.mobile_app_settings FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS mobile_app_settings_admin_insert ON public.mobile_app_settings;
CREATE POLICY mobile_app_settings_admin_insert
  ON public.mobile_app_settings FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS mobile_app_settings_admin_update ON public.mobile_app_settings;
CREATE POLICY mobile_app_settings_admin_update
  ON public.mobile_app_settings FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

INSERT INTO public.mobile_app_settings (id) VALUES (true)
ON CONFLICT (id) DO NOTHING;
