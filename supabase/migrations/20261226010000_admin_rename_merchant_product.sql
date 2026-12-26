-- Admin-only rename for merchant products.
-- Keeps the product's current review status (the touch trigger would otherwise
-- send an edited product back to pending_review) and touches no other column.

CREATE OR REPLACE FUNCTION public.merchant_admin_rename_product(_product_id uuid, _title text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
  v_note text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;
  IF char_length(btrim(coalesce(_title, ''))) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'invalid product title' USING ERRCODE = '22023';
  END IF;

  SELECT status::text, review_note INTO v_status, v_note
  FROM public.merchant_products
  WHERE id = _product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'product not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.merchant_products
  SET title = btrim(_title)
  WHERE id = _product_id;

  -- Restore the review state the trigger may have reset.
  UPDATE public.merchant_products
  SET status = v_status, review_note = v_note
  WHERE id = _product_id;
END;
$$;

REVOKE ALL ON FUNCTION public.merchant_admin_rename_product(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.merchant_admin_rename_product(uuid, text) TO authenticated;
