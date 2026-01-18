-- Fix critical security issue: Remove overly permissive public SELECT policies
-- These policies exposed customer PII to anyone on the internet

-- Drop the dangerous public policies
DROP POLICY IF EXISTS "Public can view order by order number" ON public.orders;
DROP POLICY IF EXISTS "Public can view order status history" ON public.order_status_history;

-- Create a secure public order tracking function that only returns non-sensitive data
-- This allows customers to track their orders by order number without exposing PII
CREATE OR REPLACE FUNCTION public.get_public_order_status(p_order_number text)
RETURNS TABLE (
  order_number text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  product_name text
) 
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT 
    o.order_number,
    o.status::text,
    o.created_at,
    o.updated_at,
    p.name as product_name
  FROM orders o
  JOIN storefront_products sp ON o.storefront_product_id = sp.id
  JOIN products p ON sp.product_id = p.id
  WHERE o.order_number = p_order_number;
END;
$$;

-- Grant execute to public so anyone can track orders
GRANT EXECUTE ON FUNCTION public.get_public_order_status(text) TO anon;
GRANT EXECUTE ON FUNCTION public.get_public_order_status(text) TO authenticated;

-- Create a secure function for public order status history
CREATE OR REPLACE FUNCTION public.get_public_order_status_history(p_order_number text)
RETURNS TABLE (
  new_status text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT 
    osh.new_status,
    osh.created_at
  FROM order_status_history osh
  JOIN orders o ON osh.order_id = o.id
  WHERE o.order_number = p_order_number
  ORDER BY osh.created_at DESC;
END;
$$;

-- Grant execute to public
GRANT EXECUTE ON FUNCTION public.get_public_order_status_history(text) TO anon;
GRANT EXECUTE ON FUNCTION public.get_public_order_status_history(text) TO authenticated;