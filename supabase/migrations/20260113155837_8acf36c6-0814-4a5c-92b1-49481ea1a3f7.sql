
-- Add targeting columns to dashboard_messages
ALTER TABLE public.dashboard_messages 
ADD COLUMN target_type TEXT NOT NULL DEFAULT 'all' CHECK (target_type IN ('all', 'specific_users', 'by_role')),
ADD COLUMN target_roles TEXT[] DEFAULT '{}',
ADD COLUMN priority INTEGER NOT NULL DEFAULT 0;

-- Create junction table for user-specific message targeting
CREATE TABLE public.dashboard_message_targets (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  message_id UUID NOT NULL REFERENCES public.dashboard_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(message_id, user_id)
);

-- Enable RLS
ALTER TABLE public.dashboard_message_targets ENABLE ROW LEVEL SECURITY;

-- Admins can manage message targets
CREATE POLICY "Admins can manage message targets"
ON public.dashboard_message_targets
FOR ALL
USING (public.has_role(auth.uid(), 'admin'));

-- Users can view their own message targets
CREATE POLICY "Users can view their own message targets"
ON public.dashboard_message_targets
FOR SELECT
USING (auth.uid() = user_id);

-- Create index for faster lookups
CREATE INDEX idx_dashboard_message_targets_user ON public.dashboard_message_targets(user_id);
CREATE INDEX idx_dashboard_message_targets_message ON public.dashboard_message_targets(message_id);

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.dashboard_message_targets;
