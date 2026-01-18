-- Fix the security definer view issue by recreating with SECURITY INVOKER
DROP VIEW IF EXISTS public.top_dropshippers_public;

CREATE VIEW public.top_dropshippers_public
WITH (security_invoker = true)
AS
SELECT 
  id,
  rank_position,
  display_name,
  badge_title,
  orders_count,
  -- Only show earnings to admins, mask for others
  CASE 
    WHEN EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    ) THEN earnings_amount
    ELSE NULL
  END as earnings_amount,
  is_active,
  user_id,
  created_at,
  updated_at
FROM public.top_dropshippers
WHERE is_active = true;

-- Grant access to the view
GRANT SELECT ON public.top_dropshippers_public TO authenticated;
GRANT SELECT ON public.top_dropshippers_public TO anon;