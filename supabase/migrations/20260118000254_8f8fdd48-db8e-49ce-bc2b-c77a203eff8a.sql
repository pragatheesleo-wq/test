
-- Drop existing create_audit_log function(s) first to avoid ambiguity
DROP FUNCTION IF EXISTS public.create_audit_log(text, uuid, uuid, text, jsonb, jsonb, jsonb, text, uuid);

-- Recreate with admin authorization check
-- This prevents non-admin users from bypassing RLS policies via the SECURITY DEFINER function
CREATE OR REPLACE FUNCTION public.create_audit_log(
  _action_type text,
  _admin_id uuid,
  _entity_id uuid,
  _entity_type text,
  _metadata jsonb DEFAULT '{}'::jsonb,
  _new_value jsonb DEFAULT NULL,
  _old_value jsonb DEFAULT NULL,
  _reason text DEFAULT NULL,
  _user_id uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  log_id uuid;
BEGIN
  -- SECURITY: Verify caller is admin before allowing audit log creation
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Access denied: Only administrators can create audit logs';
  END IF;
  
  log_id := gen_random_uuid();
  INSERT INTO public.audit_logs (id, action_type, admin_id, entity_id, entity_type, metadata, new_value, old_value, reason, user_id)
  VALUES (log_id, _action_type, _admin_id, _entity_id, _entity_type, _metadata, _new_value, _old_value, _reason, _user_id);
  RETURN log_id;
END;
$$;

-- Add comment documenting the security measure
COMMENT ON FUNCTION public.create_audit_log(text, uuid, uuid, text, jsonb, jsonb, jsonb, text, uuid) IS 'Creates audit log entries. SECURITY: Only admins can call this function - enforced by has_role check.';
