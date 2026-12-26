-- فحص أمني شامل للسوق الشامل — قراءة فقط (SELECT فقط، لا يعدّل أي بيانات).
--
-- طريقة الاستخدام: شغّل كل كتلة (A إلى H) لحالها في Supabase SQL Editor لأن المحرر
-- لا ينفّذ الملفات الطويلة داخل معاملة واحدة، والصق نتيجة كل كتلة.
--
-- ما تم فحصه ثابتًا من الكود والمستودع (بدون قاعدة البيانات):
--   * orders: الترحيل 20261225010000 مطبّق ومؤكَّد (4 سياسات، دوال التتبع القديمة مسحوبة).
--   * wallet_topup_requests / wallet_withdrawal_requests: مراجعة بصلاحية admin/staff + تحقق الحالة،
--     ودوال المراجعة مسحوبة من anon/public. البكت wallet-transfer-proofs خاص (public=false).
--   * admin-create-employee / admin-delete-employee: تتحقق من الجلسة + employees/create|delete
--     + كون المنشئ/الحاذف admin عند التعامل مع admin + حماية آخر admin (trigger + فحص مبكر).
--   * send-shipment-stage-sms: صاحب الطلب فقط + حجز ذري لحالة SMS.
--   * AdminRouteGuard: fail-closed، والتحقق عبر has_role.
--   * profiles: لا تحتوي أعمدة role/balance في الأنواع (النقطة G2 تؤكد ذلك من الإنتاج).
--   * لا توجد ملفات أسرار أو .env متتبعة في git.
--   * لا يوجد dangerouslySetInnerHTML لمحتوى مستخدم (فقط CSS ثابت)، وإيصال الكاشير يحيّد <>.
--
-- الكتل التالية تغطي ما لا يمكن إثباته من الكود: جداول/دوال/بكتات أُنشئت مباشرة في المشروع
-- (chat_*، wallets، finance_vouchers، storefront، merchant، employee_permissions ...).

-- =====================================================================================
-- BLOCK A — جداول في public بدون RLS معطّل أو بدون أي سياسة
-- المتوقع: صفوف فقط لجداول عامة مقصودة (مثل products/categories). أي جدول حسّاس يظهر هنا = ثغرة.
-- =====================================================================================
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       (select count(*) from pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname) as policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and (
    not c.relrowsecurity
    or not exists (
      select 1 from pg_policies p
      where p.schemaname = 'public' and p.tablename = c.relname
    )
  )
order by rls_enabled, table_name;

-- =====================================================================================
-- BLOCK B — سياسات مفتوحة بالكامل (USING/WITH CHECK = true) أو موجّهة لـ anon/public
-- المتوقع: لا شيء للجداول الحسّاسة. headers: orders/profiles/payments/chat_*/wallet_*/
--   user_roles/employee_permissions/finance_vouchers/sales_invoices/merchant_*.
-- وجود USING (true) لأي جدول قراءة حسّاسة = تسريب كامل.
-- =====================================================================================
select tablename,
       policyname,
       cmd,
       roles::text as roles,
       qual,
       with_check
from pg_policies
where schemaname = 'public'
  and (
    regexp_replace(coalesce(qual, ''), '\s', '', 'g') in ('true', '(true)')
    or regexp_replace(coalesce(with_check, ''), '\s', '', 'g') in ('true', '(true)')
    or array_to_string(roles, ',') ~ '(^|,)(anon|public)(,|$)'
  )
order by tablename, cmd, policyname;

-- =====================================================================================
-- BLOCK C — كل سياسات الجداول الحسّاسة (للمقارنة مع السياسات المتوقعة في الترحيلات)
-- راجع: payouts/wallet_* تمنع UPDATE/DELETE للمستخدم؛ chat_* للموظفين/admin فقط؛
--   employee_permissions لا يقرأها إلا admin؛ finance_vouchers قراءة finance/view وإدخال
--   finance/manage وحذف admin فقط؛ store_links قراءة عامة وكتابة admin/staff فقط.
-- =====================================================================================
select tablename,
       policyname,
       cmd,
       roles::text as roles,
       qual,
       with_check
from pg_policies
where schemaname = 'public'
  and tablename ilike any (
    array['%wallet%', '%payment%', '%chat%', '%message%', '%profile%', '%address%',
          '%employee%', '%permission%', '%role%', '%order%', '%invoice%', '%merchant%',
          '%supplier%', '%fund%', '%voucher%', '%shipment%', '%notification%',
          'sales_%', 'client_%', 'store_%', 'storefront_%', 'offer%', 'product%',
          'account%', 'stock%', 'inventory%', 'warehouse%', 'setting%', 'coupon%', 'return%']
  )
order by tablename, cmd, policyname;

-- =====================================================================================
-- BLOCK D — منح كتابة (INSERT/UPDATE/DELETE) لـ anon أو PUBLIC على جداول public
-- المتوقع: لا شيء عمليًا. أي جدول يظهر هنا يجب أن تكون RLS عليه مضبوطة تمامًا.
-- =====================================================================================
select table_name,
       grantee,
       string_agg(privilege_type, ', ' order by privilege_type) as privileges
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee in ('anon', 'PUBLIC')
  and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
group by table_name, grantee
order by table_name;

-- =====================================================================================
-- BLOCK E — الدوال التي يمكن لـ anon تنفيذها (سطح RPC العام)
-- المتوقع: chat_create_conversation, chat_get_messages, chat_send_visitor_message
--   (وربما has_role / current_user_has_permission — لا تكتب بيانات).
-- الممنوع ظهوره: track_order, create_order, review_wallet_*, mark_wallet_withdrawal_paid,
--   أي admin_* أو دالة تعدّل رصيدًا/طلبًا/دورًا.
-- =====================================================================================
select p.oid::regprocedure::text as function_signature,
       p.prosecdef as security_definer,
       p.proconfig as config
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and has_function_privilege('anon', p.oid, 'execute')
order by 1;

-- =====================================================================================
-- BLOCK E2 — كل دوال SECURITY DEFINER: من يستطيع تنفيذها وهل search_path مثبّت؟
-- المتوقع: كل الدوال الحسّاسة (review_*, mark_*, chat_*, admin_*) مسحوبة من anon،
--   وproconfig يحتوي search_path لجميع الدوال التي تنفّذ SQL/ديناميكي.
-- =====================================================================================
select p.oid::regprocedure::text as function_signature,
       p.proconfig as config,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.prosecdef
order by anon_exec desc, 1;

-- =====================================================================================
-- BLOCK F — إعداد البكتات (الخصوصية + حدود الحجم/النوع)
-- المتوقع: wallet-transfer-proofs عام = false، merchant-product-images = false،
--   avatars/product-images عامة = true (مقبولة لأنها صور عامة).
-- أي بكت يحتوي إثباتات تحويل أو مستندات ويظهر public = true هو تسريب مباشر عبر URL.
-- =====================================================================================
select id, public, file_size_limit, allowed_mime_types
from storage.buckets
order by id;

-- =====================================================================================
-- BLOCK F2 — سياسات storage.objects
-- المتوقع: لا سياسة USING (true) لبكت خاص؛ wallet-transfer-proofs قراءة لصاحبه أو admin/staff فقط؛
--   ولا INSERT/UPDATE/DELETE لـ anon على أي بكت.
-- =====================================================================================
select bucket_id,
       policyname,
       cmd,
       roles::text as roles,
       qual,
       with_check
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
order by bucket_id, cmd, policyname;

-- =====================================================================================
-- BLOCK G — حماية آخر مشرف (trigger على user_roles)
-- المتوقع: trigger اسمه protect_last_admin_role على user_roles.
-- =====================================================================================
select tgname, pg_get_triggerdef(t.oid) as definition
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'user_roles'
  and not t.tgisinternal;

-- =====================================================================================
-- BLOCK G2 — أعمدة جدول profiles
-- المتوقع: id, full_name, phone, avatar_url, created_at, updated_at فقط.
-- ظهور أي عمود مثل role / is_admin / balance / wallet / credits = تصعيد صلاحيات فوري
-- لأن سياسة profiles_update_self تسمح لصاحب الملف بتعديل كل الأعمدة.
-- =====================================================================================
select column_name, data_type, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'profiles'
order by ordinal_position;

-- =====================================================================================
-- BLOCK H — دوال chat_* المعرّفة في القاعدة (لأنها غير موجودة في الترحيلات)
-- راجع شرط التحقق من _access_token في chat_get_messages و chat_send_visitor_message:
-- يجب أن يقارن _access_token المخزّن للمحادثة، وألا تُعيد الدالة محادثات غير مطابقة.
-- =====================================================================================
select p.proname,
       pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('chat_create_conversation', 'chat_get_messages', 'chat_send_visitor_message')
order by p.proname;

-- =====================================================================================
-- BLOCK I — ملخص تصريح دوال RPC الحسّاسة (تُعرَّف في القاعدة وليست في الترحيلات)
-- المتوقع لكل دالة:
--   * anon_exec = false ما عدا chat_* / marketplace_get_* / has_role.
--   * أي دالة تعدّل بيانات إدارية أو مالية يجب أن تكون checks_has_role أو checks_permission = true
--     (وللعمليات التي يملكها المستخدم: uses_auth_uid = true).
-- أي دالة كتابة إدارية (post_fund_voucher, delete_fund_voucher, set_exchange_rate,
-- admin_record_payment_action, admin_set_shipment_stage, merchant_admin_*, merchant_update_order_status,
-- merchant_submit_product, create_order) لا تحمل أي شرط صلاحية = ثغرة تصعيد.
-- شغّل الكتلة I2 فقط للدوال التي تظهر عليها مشكلة لقراءة تعريفها الكامل.
-- =====================================================================================
select p.proname,
       p.prosecdef as security_definer,
       p.proconfig as config,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       (d ~* 'has_role') as checks_has_role,
       (d ~* 'current_user_has_permission') as checks_permission,
       (d ~* 'auth\.uid\(\)') as uses_auth_uid
from (
  select p.*, pg_get_functiondef(p.oid) as d
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
) p
where p.proname in (
  'post_fund_voucher', 'delete_fund_voucher', 'set_exchange_rate',
  'admin_record_payment_action', 'admin_set_shipment_stage', 'admin_shipment_notification_history',
  'merchant_create_order', 'merchant_get_my_store', 'merchant_submit_product',
  'merchant_update_order_status', 'merchant_admin_list_stores', 'merchant_admin_candidates',
  'merchant_admin_create_store', 'merchant_admin_set_store_terms', 'merchant_admin_rename_store',
  'merchant_admin_delete_store', 'merchant_admin_delete_product', 'merchant_admin_review_product',
  'marketplace_get_best_selling_products', 'track_order', 'create_order',
  'review_wallet_topup', 'review_wallet_withdrawal', 'mark_wallet_withdrawal_paid',
  'chat_create_conversation', 'chat_get_messages', 'chat_send_visitor_message'
)
order by p.proname;

-- BLOCK I2 — تعريف الدوال التي ظهر عليها خطر في الكتلة I (استبدل الأسماء كما تحتاج)
-- select p.proname, pg_get_functiondef(p.oid) as definition
-- from pg_proc p
-- join pg_namespace n on n.oid = p.pronamespace
-- where n.nspname = 'public'
--   and p.proname in ('post_fund_voucher', 'delete_fund_voucher', 'set_exchange_rate',
--     'admin_record_payment_action', 'admin_set_shipment_stage', 'merchant_admin_delete_store',
--     'merchant_admin_delete_product', 'merchant_admin_review_product', 'create_order')
-- order by p.proname;
