-- Drop the existing function first to allow signature change
DROP FUNCTION IF EXISTS public.get_affiliate_orders_masked();

-- Recreate with correct signature
CREATE OR REPLACE FUNCTION public.get_affiliate_orders_masked()
RETURNS TABLE(
  id uuid,
  order_number text,
  affiliate_user_id uuid,
  storefront_product_id uuid,
  quantity integer,
  selling_price numeric,
  base_price numeric,
  customer_name_masked text,
  customer_email_masked text,
  customer_phone_masked text,
  customer_address_masked text,
  status order_status,
  payment_link text,
  payment_link_clicked_at timestamptz,
  paid_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT 
    o.id,
    o.order_number,
    o.affiliate_user_id,
    o.storefront_product_id,
    o.quantity,
    o.selling_price,
    o.base_price,
    -- Mask customer name: show first name initial + last name
    CASE 
      WHEN position(' ' IN o.customer_name) > 0 THEN
        left(o.customer_name, 1) || '*** ' || split_part(o.customer_name, ' ', -1)
      ELSE
        left(o.customer_name, 1) || '***'
    END AS customer_name_masked,
    mask_customer_email(o.customer_email) AS customer_email_masked,
    mask_phone_number(o.customer_phone) AS customer_phone_masked,
    mask_address(o.customer_address) AS customer_address_masked,
    o.status,
    o.payment_link,
    o.payment_link_clicked_at,
    o.paid_at,
    o.completed_at,
    o.created_at,
    o.updated_at
  FROM orders o
  WHERE o.affiliate_user_id = auth.uid();
END;
$$;

-- Grant execute to authenticated users
GRANT EXECUTE ON FUNCTION public.get_affiliate_orders_masked() TO authenticated;