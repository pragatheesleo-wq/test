-- Fix: Replace the overly permissive 'Users can view assigned agent profile' policy
-- with a more restrictive policy that only allows viewing via a secure function

-- Step 1: Drop the problematic policy
DROP POLICY IF EXISTS "Users can view assigned agent profile" ON public.profiles;

-- Step 2: Create a secure function that returns only non-sensitive agent info
CREATE OR REPLACE FUNCTION public.get_assigned_agent_name(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.name 
  FROM profiles p
  JOIN chat_sessions cs ON cs.assigned_agent_id = p.user_id
  WHERE cs.user_id = p_user_id
    AND cs.status = 'active'
  LIMIT 1;
$$;

-- Step 3: Create a secure function to get minimal agent info for chat
CREATE OR REPLACE FUNCTION public.get_assigned_agent_info(p_user_id uuid)
RETURNS TABLE(agent_name text, is_online boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT 
    p.name as agent_name,
    COALESCE(sap.is_online, false) as is_online
  FROM profiles p
  JOIN chat_sessions cs ON cs.assigned_agent_id = p.user_id
  LEFT JOIN support_agent_presence sap ON sap.user_id = p.user_id
  WHERE cs.user_id = p_user_id
    AND cs.status = 'active'
  LIMIT 1;
$$;

-- Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION public.get_assigned_agent_name(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_assigned_agent_info(uuid) TO authenticated;