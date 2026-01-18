-- Add column to track when messages were cleared for user
ALTER TABLE public.chat_sessions 
ADD COLUMN IF NOT EXISTS user_messages_cleared_at timestamp with time zone DEFAULT NULL;