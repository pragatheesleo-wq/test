-- Create a function to permanently delete cleared chat messages
-- This ensures that when a user clears their chat, the messages are actually deleted
-- rather than just hidden via the cleared_at timestamp

CREATE OR REPLACE FUNCTION public.permanently_delete_cleared_messages()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- When user_messages_cleared_at is set, permanently delete all messages
  -- created before that timestamp for this user
  IF NEW.user_messages_cleared_at IS NOT NULL AND 
     (OLD.user_messages_cleared_at IS NULL OR NEW.user_messages_cleared_at > OLD.user_messages_cleared_at) THEN
    DELETE FROM public.chat_messages 
    WHERE user_id = NEW.user_id 
    AND created_at < NEW.user_messages_cleared_at;
  END IF;
  
  RETURN NEW;
END;
$$;

-- Create trigger to automatically delete messages when cleared
DROP TRIGGER IF EXISTS trigger_permanently_delete_cleared_messages ON public.chat_sessions;
CREATE TRIGGER trigger_permanently_delete_cleared_messages
  AFTER UPDATE ON public.chat_sessions
  FOR EACH ROW
  WHEN (NEW.user_messages_cleared_at IS DISTINCT FROM OLD.user_messages_cleared_at)
  EXECUTE FUNCTION public.permanently_delete_cleared_messages();

-- Add a comment explaining the security purpose
COMMENT ON FUNCTION public.permanently_delete_cleared_messages() IS 
  'Security: Permanently deletes chat messages when a user clears their conversation, ensuring deleted messages cannot be recovered';