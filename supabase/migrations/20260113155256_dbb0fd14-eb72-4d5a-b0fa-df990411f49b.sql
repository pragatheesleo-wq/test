
-- Create table for admin dashboard messages
CREATE TABLE public.dashboard_messages (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT,
  message TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'info' CHECK (message_type IN ('info', 'warning', 'alert')),
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  show_to_admins BOOLEAN NOT NULL DEFAULT true,
  show_to_users BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMP WITH TIME ZONE,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.dashboard_messages ENABLE ROW LEVEL SECURITY;

-- Admins can do everything
CREATE POLICY "Admins can manage dashboard messages"
ON public.dashboard_messages
FOR ALL
USING (public.has_role(auth.uid(), 'admin'));

-- Users can view enabled messages for their role
CREATE POLICY "Users can view enabled messages"
ON public.dashboard_messages
FOR SELECT
USING (
  is_enabled = true 
  AND show_to_users = true
  AND (expires_at IS NULL OR expires_at > now())
);

-- Create trigger for updated_at
CREATE TRIGGER update_dashboard_messages_updated_at
BEFORE UPDATE ON public.dashboard_messages
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.dashboard_messages;
