-- Add close_reason column to chat_sessions table
ALTER TABLE public.chat_sessions 
ADD COLUMN close_reason TEXT DEFAULT NULL;