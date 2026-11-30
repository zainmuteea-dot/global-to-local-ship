-- Migration: Add customer notification on merchant order status changes
-- Updates merchant_update_order_status to automatically insert a notification into public.notifications
-- whenever the order status is updated (confirmed, preparing, ready, delivered, cancelled) and customer_id is present.

CREATE OR REPLACE FUNCTION public.merchant_update_order_status(_order_id uuid, _next_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  o public.merchant_orders%ROWTYPE;
  admin_actor boolean;
  owner_actor boolean;
  allowed boolean := false;
  notif_title text := NULL;
  notif_body text := NULL;
BEGIN
  SELECT * INTO o FROM public.merchant_orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order not found' USING ERRCODE = 'P0002';
  END IF;

  admin_actor := public.has_role(auth.uid(), 'admin'::public.app_role);
  owner_actor := EXISTS (SELECT 1 FROM public.merchant_stores s WHERE s.id = o.store_id AND s.owner_id = auth.uid());

  IF o.customer_id = auth.uid() AND NOT owner_actor AND NOT admin_actor THEN
    allowed := (o.status = 'pending' AND _next_status = 'cancelled');
  ELSIF owner_actor OR admin_actor THEN
    allowed := (o.status = 'pending' AND _next_status IN ('confirmed', 'cancelled'))
            OR (o.status = 'confirmed' AND _next_status IN ('preparing', 'cancelled'))
            OR (o.status = 'preparing' AND _next_status IN ('ready', 'cancelled'))
            OR (o.status = 'ready' AND _next_status IN ('delivered', 'cancelled'));
  END IF;

  IF NOT allowed THEN
    RAISE EXCEPTION 'invalid order status transition' USING ERRCODE = '42501';
  END IF;

  IF _next_status = 'cancelled' THEN
    UPDATE public.merchant_products SET stock = stock + o.quantity, updated_at = now() WHERE id = o.product_id;
  END IF;

  UPDATE public.merchant_orders SET status = _next_status, updated_at = now() WHERE id = _order_id;

  -- Create customer notification if customer_id exists
  IF o.customer_id IS NOT NULL THEN
    IF _next_status = 'confirmed' THEN
      notif_title := 'تم تأكيد طلبك المحلي';
      notif_body := 'تم تأكيد طلبك للمنتج «' || o.product_title || '» بنجاح وهو قيد التجهيز الآن.';
    ELSIF _next_status = 'preparing' THEN
      notif_title := 'طلبك قيد التجهيز';
      notif_body := 'بدأ المتجر بتجهيز طلبك للمنتج «' || o.product_title || '».';
    ELSIF _next_status = 'ready' THEN
      notif_title := 'طلبك جاهز للتسليم';
      notif_body := 'طلبك للمنتج «' || o.product_title || '» أصبح جاهزاً للتسليم والتوزيع.';
    ELSIF _next_status = 'delivered' THEN
      notif_title := 'تم تسليم طلبك بنجاح';
      notif_body := 'تم تسليم طلبك للمنتج «' || o.product_title || '». شكراً لتسوقك معنا!';
    ELSIF _next_status = 'cancelled' THEN
      notif_title := 'تم إلغاء الطلب المحلي';
      notif_body := 'تم إلغاء طلبك للمنتج «' || o.product_title || '».';
    END IF;

    IF notif_title IS NOT NULL THEN
      INSERT INTO public.notifications(user_id, title, body, message, kind, type, href, is_active)
      VALUES (
        o.customer_id,
        notif_title,
        notif_body,
        notif_body,
        'merchant_order',
        'order',
        '/dashboard',
        true
      );
    END IF;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.merchant_update_order_status(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.merchant_update_order_status(uuid, text) TO authenticated;
