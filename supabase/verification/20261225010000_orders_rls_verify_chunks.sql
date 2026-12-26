-- Chunked verification for supabase/migrations/20261225010000_orders_rls_least_privilege.sql
--
-- Use this file when the SQL editor does not run a large BEGIN ... ROLLBACK script as one
-- transaction (the canonical single-transaction version is 20261225010000_orders_rls_verify.sql).
--
-- Run each block (R1 ... R6) separately in the Supabase SQL editor, as postgres.
-- Every block is one DO statement (plus a final SELECT) and is self-contained:
--   * it picks identities from existing data (one admin, one staff, two non-staff auth users),
--   * seeds its own temporary orders with ZZ... tracking codes,
--   * removes its seed rows before finishing,
--   * and if any check raises FAIL, the statement aborts and its implicit transaction rolls back,
--     so seed rows never persist either way.
-- Expected result per block: a single row 'PASS - ...'; R6 must return leftover_rows = 0.

-- ---------------------------------------------------------------------------
-- R1) Customer A (authenticated): own-only access, no spoofed inserts
-- ---------------------------------------------------------------------------
do $$
declare
  a uuid;
  b uuid;
  oa uuid;
  ob uuid;
  v_valid uuid;
  v_min uuid;
  v_sms text;
  n integer;
begin
  select u.id into a
  from auth.users u
  where not exists (
    select 1 from public.user_roles r
    where r.user_id = u.id and r.role::text in ('admin', 'staff')
  )
  order by u.created_at, u.id
  limit 1;

  select u.id into b
  from auth.users u
  where not exists (
    select 1 from public.user_roles r
    where r.user_id = u.id and r.role::text in ('admin', 'staff')
  )
  order by u.created_at, u.id
  limit 1 offset 1;

  if a is null or b is null then
    raise exception 'SETUP: need two non-admin/non-staff accounts in auth.users/user_roles';
  end if;

  insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
  values ('ZZTESTA' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
          'https://example.com/a', 'منتج اختبار أ', 'جديد', a)
  returning id into oa;

  insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
  values ('ZZTESTB' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار ب', '770000002',
          'https://example.com/b', 'منتج اختبار ب', 'جديد', b)
  returning id into ob;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true);

  select count(*) into n from public.orders where id = oa;
  if n <> 1 then raise exception 'FAIL [عميل أ]: لا يرى طلبه الخاص (عدد=%)', n; end if;

  select count(*) into n from public.orders where id = ob;
  if n <> 0 then raise exception 'FAIL [عميل أ]: يرى طلب العميل ب'; end if;

  select count(*) into n from public.orders where user_id is distinct from auth.uid();
  if n <> 0 then raise exception 'FAIL [عميل أ]: يرى % طلباً خارج حسابه', n; end if;

  update public.orders set status = 'ملغي' where id = ob;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL [عميل أ]: عدّل طلب العميل ب'; end if;

  update public.orders set status = 'ملغي' where id = oa;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL [عميل أ]: عدّل طلبه الخاص رغم منع UPDATE للعميل'; end if;

  delete from public.orders where id = ob;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL [عميل أ]: حذف طلب العميل ب'; end if;

  delete from public.orders where id = oa;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL [عميل أ]: حذف طلبه الخاص رغم منع DELETE للعميل'; end if;

  begin
    insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
    values ('ZZFORGB' || upper(substr(md5(random()::text), 1, 6)), 'انتحال', '770000002',
            'https://example.com/x', 'x', 'جديد', b);
    raise exception 'FAIL [عميل أ]: أدخل طلباً باسم العميل ب';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
    values ('ZZFORGS' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/x', 'x', 'delivered', a);
    raise exception 'FAIL [عميل أ]: أدخل طلباً بحالة delivered';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id, total_cost_usd)
    values ('ZZFORGP' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/x', 'x', 'جديد', a, -5);
    raise exception 'FAIL [عميل أ]: أدخل طلباً بسعر معلن سالب';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id, sms_status)
    values ('ZZFORGM' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/x', 'x', 'جديد', a, 'accepted');
    raise exception 'FAIL [عميل أ]: أدخل طلباً بحالة SMS مزيفة';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, notes,
                               total_cost_usd, quote_currency, original_currency, status, user_id, sms_status)
    values ('ZZVALID' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/a', 'منتج', 'السعر المعلن: 10 USD', 10, 'USD', 'USD', 'جديد', auth.uid(), 'pending')
    returning id into v_valid;
  exception when others then
    raise exception 'FAIL [عميل أ]: مُنع من إدخال طلب صالح: %', sqlerrm;
  end;

  begin
    insert into public.orders (tracking_code, customer_name, phone, product_link, product_name,
                               status, user_id, sms_status, sms_attempted_at)
    values ('ZZATTEM' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/x', 'x', 'جديد', auth.uid(), 'pending', now());
    raise exception 'FAIL [عميل أ]: أدخل طلباً بقيمة sms_attempted_at مزيفة';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.orders (tracking_code, customer_name, phone, product_link, product_name,
                               status, user_id)
    values ('ZZDEFAU' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
            'https://example.com/b', 'منتج', 'جديد', auth.uid())
    returning id, sms_status into v_min, v_sms;
  exception when others then
    raise exception 'FAIL [عميل أ]: مُنع من إدخال طلب بأقل الحقول: %', sqlerrm;
  end;
  if v_sms is distinct from 'pending' then
    raise exception 'FAIL [عميل أ]: الإدخال بأقل الحقول أعطى sms_status = %', coalesce(v_sms, 'NULL');
  end if;

  execute 'reset role';
  delete from public.orders where id in (oa, ob, v_valid, v_min);
end $$;

select 'PASS - R1 customer A (own-only access, no spoofed inserts)' as result;

-- ---------------------------------------------------------------------------
-- R2) Staff and Admin (authenticated): see all, update/delete rules, guest orders
-- ---------------------------------------------------------------------------
do $$
declare
  admin_id uuid;
  staff_id uuid;
  a uuid;
  b uuid;
  oa uuid;
  ob uuid;
  v_stafforder uuid;
  n integer;
begin
  select ur.user_id into admin_id
  from public.user_roles ur
  where ur.role::text = 'admin'
  order by ur.user_id
  limit 1;

  select ur.user_id into staff_id
  from public.user_roles ur
  where ur.role::text = 'staff'
  order by ur.user_id
  limit 1;

  select u.id into a
  from auth.users u
  where not exists (
    select 1 from public.user_roles r
    where r.user_id = u.id and r.role::text in ('admin', 'staff')
  )
  order by u.created_at, u.id
  limit 1;

  select u.id into b
  from auth.users u
  where not exists (
    select 1 from public.user_roles r
    where r.user_id = u.id and r.role::text in ('admin', 'staff')
  )
  order by u.created_at, u.id
  limit 1 offset 1;

  if admin_id is null or staff_id is null or a is null or b is null then
    raise exception 'SETUP: need one admin, one staff and two non-staff accounts in auth.users/user_roles';
  end if;

  insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
  values ('ZZTESTA' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار أ', '770000001',
          'https://example.com/a', 'منتج اختبار أ', 'جديد', a)
  returning id into oa;

  insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
  values ('ZZTESTB' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار ب', '770000002',
          'https://example.com/b', 'منتج اختبار ب', 'جديد', b)
  returning id into ob;

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', staff_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', staff_id::text, true);

  select count(*) into n from public.orders where id in (oa, ob);
  if n <> 2 then raise exception 'FAIL [موظف]: لا يرى كل الطلبات (رأى % من 2)', n; end if;

  update public.orders set updated_at = updated_at where id = ob;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL [موظف]: لم يستطع تعديل طلب العميل ب'; end if;

  begin
    insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status)
    values ('ZZSTAFF' || upper(substr(md5(random()::text), 1, 6)), 'زائر', '770000003',
            'https://example.com/s', 'منتج', 'جديد')
    returning id into v_stafforder;
  exception when others then
    raise exception 'FAIL [موظف]: مُنع من إنشاء طلب زائر: %', sqlerrm;
  end;

  delete from public.orders where id = v_stafforder;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL [موظف]: لم يستطع حذف الطلب (الحذف مسموح للأدمن والموظف)'; end if;

  execute 'reset role';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', admin_id::text, true);

  select count(*) into n from public.orders where id in (oa, ob);
  if n <> 2 then raise exception 'FAIL [أدمن]: لا يرى طلبات الجميع (رأى % من 2)', n; end if;

  update public.orders set updated_at = updated_at where id = ob;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL [أدمن]: لم يستطع تعديل طلب العميل ب'; end if;

  delete from public.orders where id = ob;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL [أدمن]: لم يستطع حذف طلب العميل ب'; end if;

  execute 'reset role';
  delete from public.orders where id = oa;
end $$;

select 'PASS - R2 staff + admin (visibility, update/delete, guest order)' as result;

-- ---------------------------------------------------------------------------
-- R3) Guest (anon): no direct orders access, no direct order/tracking RPCs
-- ---------------------------------------------------------------------------
do $$
declare
  b uuid;
  ob uuid;
  codeb text;
  n integer;
begin
  select u.id into b
  from auth.users u
  where not exists (
    select 1 from public.user_roles r
    where r.user_id = u.id and r.role::text in ('admin', 'staff')
  )
  order by u.created_at, u.id
  limit 1 offset 1;

  if b is null then
    raise exception 'SETUP: need two non-admin/non-staff accounts in auth.users/user_roles';
  end if;

  insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
  values ('ZZTESTB' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار ب', '770000002',
          'https://example.com/b', 'منتج اختبار ب', 'جديد', b)
  returning id, tracking_code into ob, codeb;

  execute 'set local role anon';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  begin
    select count(*) into n from public.orders;
    raise exception 'FAIL [زائر]: قرأ جدول orders مباشرة (عدد=%)', n;
  exception when insufficient_privilege then
    null;
  end;

  if to_regprocedure('public.create_order(text,text,text)') is not null then
    begin
      perform public.create_order('https://example.com/x', 'زائر', '770000003');
      raise exception 'FAIL [زائر]: استدعى create_order(text,text,text) القديمة';
    exception when insufficient_privilege then
      null;
    end;
  else
    raise notice 'INFO [زائر]: create_order(text,text,text) غير موجودة أصلاً';
  end if;

  if to_regprocedure('public.track_order(text)') is not null then
    begin
      perform 1 from public.track_order(codeb);
      raise exception 'FAIL [زائر]: استدعى track_order(text) القديمة';
    exception when insufficient_privilege then
      null;
    end;
  else
    raise notice 'INFO [زائر]: track_order(text) غير موجودة أصلاً';
  end if;

  begin
    perform 1 from public.track_order(codeb, '770000002');
    raise exception 'FAIL [زائر]: استدعى track_order(text,text) مباشرة';
  exception when insufficient_privilege then
    null;
  end;

  execute 'reset role';
  delete from public.orders where id = ob;
end $$;

select 'PASS - R3 guest (no orders access, legacy RPCs denied)' as result;

-- ---------------------------------------------------------------------------
-- R4) Service role: phone + code tracking still works, result columns are safe
-- ---------------------------------------------------------------------------
do $$
declare
  b uuid;
  ob uuid;
  codeb text;
  n integer;
  sig text;
begin
  sig := pg_get_function_result('public.track_order(text,text)'::regprocedure);
  if sig ilike '%product_link%' or sig ~* '\bid\b' then
    raise exception 'FAIL [نتيجة التتبع]: تحتوي أعمدة ممنوعة في %', sig;
  end if;

  if has_function_privilege('anon', 'public.track_order(text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.track_order(text,text)', 'execute') then
    raise exception 'FAIL [صلاحية التتبع]: track_order(text,text) ما زالت متاحة لـanon/authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.track_order(text,text)', 'execute') then
    raise exception 'FAIL [صلاحية التتبع]: service_role لا يستطيع تنفيذ track_order(text,text)';
  end if;

  select u.id into b
  from auth.users u
  where not exists (
    select 1 from public.user_roles r
    where r.user_id = u.id and r.role::text in ('admin', 'staff')
  )
  order by u.created_at, u.id
  limit 1 offset 1;

  if b is null then
    raise exception 'SETUP: need two non-admin/non-staff accounts in auth.users/user_roles';
  end if;

  insert into public.orders (tracking_code, customer_name, phone, product_link, product_name, status, user_id)
  values ('ZZTESTB' || upper(substr(md5(random()::text), 1, 6)), 'عميل اختبار ب', '770000002',
          'https://example.com/b', 'منتج اختبار ب', 'جديد', b)
  returning id, tracking_code into ob, codeb;

  -- The tracking RPC runs server-side through the service-role client. If this database
  -- does not let postgres switch to service_role, the checks below still run as postgres
  -- (table/function owner) and the privilege assertions above cover who may execute.
  begin
    execute 'set local role service_role';
  exception when insufficient_privilege then
    raise notice 'INFO [خدمة التتبع]: تعذّر set role service_role (%)، سنكمل كـpostgres', sqlerrm;
  end;

  select count(*) into n from public.track_order(codeb, '770000002');
  if n <> 1 then raise exception 'FAIL [خدمة التتبع]: التتبع برقم الطلب + الهاتف الصحيح أعاد % صفوف', n; end if;

  select count(*) into n from public.track_order(codeb, '777777777');
  if n <> 0 then raise exception 'FAIL [خدمة التتبع]: التتبع بكود صحيح وهاتف خاطئ أعاد بيانات'; end if;

  select count(*) into n from public.track_order(codeb, '');
  if n <> 0 then raise exception 'FAIL [خدمة التتبع]: التتبع بالكود فقط أعاد بيانات'; end if;

  select count(*) into n from public.track_order(codeb, '967770000002');
  if n <> 0 then raise exception 'FAIL [خدمة التتبع]: التتبع بصيغة 967 طابق هاتفاً مخزناً محلياً'; end if;

  execute 'reset role';
  delete from public.orders where id = ob;
end $$;

select 'PASS - R4 service role tracking (works for matching phone, leaks nothing otherwise)' as result;

-- ---------------------------------------------------------------------------
-- R5) Column defaults expected by the customer INSERT policy
-- ---------------------------------------------------------------------------
do $$
declare
  st text;
  cnt text;
begin
  select column_default into st
  from information_schema.columns
  where table_schema = 'public' and table_name = 'orders' and column_name = 'sms_status';
  if st is null or st not like '''pending''%' then
    raise exception 'FAIL [افتراضي sms_status]: متوقع pending لكن الموجود %', coalesce(st, 'NULL');
  end if;

  select column_default into cnt
  from information_schema.columns
  where table_schema = 'public' and table_name = 'orders' and column_name = 'sms_attempt_count';
  if cnt is null or cnt not like '0%' then
    raise exception 'FAIL [افتراضي sms_attempt_count]: متوقع 0 لكن الموجود %', coalesce(cnt, 'NULL');
  end if;
end $$;

select 'PASS - R5 defaults (sms_status = pending, sms_attempt_count = 0)' as result;

-- ---------------------------------------------------------------------------
-- R6) Confirm no verification seed rows were left behind (must be 0)
-- ---------------------------------------------------------------------------
select 'R6' as block,
       count(*) as leftover_rows
from public.orders
where tracking_code like 'ZZTESTA%'
   or tracking_code like 'ZZTESTB%'
   or tracking_code like 'ZZVALID%'
   or tracking_code like 'ZZDEFAU%'
   or tracking_code like 'ZZFORGB%'
   or tracking_code like 'ZZFORGS%'
   or tracking_code like 'ZZFORGP%'
   or tracking_code like 'ZZFORGM%'
   or tracking_code like 'ZZATTEM%'
   or tracking_code like 'ZZSTAFF%';
