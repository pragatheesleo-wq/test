-- Fix: Restrict top_dropshippers table to hide sensitive data from public
-- Drop existing policy
DROP POLICY IF EXISTS "Public can view top dropshippers rankings" ON public.top_dropshippers;

-- Create admin-only read policy for the base table
CREATE POLICY "Only admins can read top dropshippers"
ON public.top_dropshippers
FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid()
    AND user_roles.role = 'admin'
  )
);

-- Recreate the public view to hide earnings and user_id from non-admins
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
  -- Earnings hidden from public, only visible to admins
  CASE 
    WHEN EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    ) THEN earnings_amount
    ELSE NULL
  END as earnings_amount,
  is_active,
  -- User ID hidden from public, only visible to admins  
  CASE 
    WHEN EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    ) THEN user_id
    ELSE NULL
  END as user_id,
  created_at,
  updated_at
FROM public.top_dropshippers
WHERE is_active = true;

-- Grant access to the view
GRANT SELECT ON public.top_dropshippers_public TO authenticated;
GRANT SELECT ON public.top_dropshippers_public TO anon;

-- Fix: Popup messages - restrict to only show relevant messages to each user
DROP POLICY IF EXISTS "Users can view enabled popup messages" ON public.popup_messages;

CREATE POLICY "Users can view their targeted popup messages"
ON public.popup_messages
FOR SELECT
USING (
  is_enabled = true
  AND (
    -- Admins can see all
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    )
    OR (
      -- Regular users can only see messages targeted to them
      (target_type = 'all')
      OR (
        target_type = 'specific' 
        AND EXISTS (
          SELECT 1 FROM public.popup_message_targets
          WHERE popup_message_targets.message_id = popup_messages.id
          AND popup_message_targets.user_id = auth.uid()
        )
      )
      OR (
        target_type = 'role'
        AND target_roles IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.user_roles
          WHERE user_roles.user_id = auth.uid()
          AND user_roles.role::text = ANY(popup_messages.target_roles)
        )
      )
    )
  )
);