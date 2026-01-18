-- Add starts_at column to dashboard_messages for scheduling
ALTER TABLE public.dashboard_messages
ADD COLUMN starts_at TIMESTAMP WITH TIME ZONE DEFAULT NULL;

-- Add comment for clarity
COMMENT ON COLUMN public.dashboard_messages.starts_at IS 'Optional start date for when the message should become visible';