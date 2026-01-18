-- Chat session status enum
CREATE TYPE public.chat_session_status AS ENUM (
  'active',
  'user_left',
  'waiting_for_support',
  'closed'
);

-- Chat assignment strategy enum
CREATE TYPE public.chat_assignment_strategy AS ENUM (
  'least_active',
  'round_robin',
  'priority_based'
);

-- Support agent presence table (tracks online status)
CREATE TABLE public.support_agent_presence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  is_online boolean NOT NULL DEFAULT false,
  last_seen_at timestamp with time zone DEFAULT now(),
  active_chat_count integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Chat sessions table (tracks user chat state)
CREATE TABLE public.chat_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE,
  assigned_agent_id uuid,
  previous_agent_id uuid,
  status chat_session_status NOT NULL DEFAULT 'active',
  last_user_activity_at timestamp with time zone DEFAULT now(),
  user_left_at timestamp with time zone,
  grace_period_expires_at timestamp with time zone,
  reassignment_count integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Chat reassignment logs for audit
CREATE TABLE public.chat_reassignment_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_session_id uuid NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  previous_agent_id uuid,
  new_agent_id uuid,
  trigger_reason text NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX idx_support_agent_presence_online ON public.support_agent_presence(is_online, active_chat_count);
CREATE INDEX idx_chat_sessions_status ON public.chat_sessions(status);
CREATE INDEX idx_chat_sessions_assigned_agent ON public.chat_sessions(assigned_agent_id);
CREATE INDEX idx_chat_reassignment_logs_session ON public.chat_reassignment_logs(chat_session_id);
CREATE INDEX idx_chat_reassignment_logs_created ON public.chat_reassignment_logs(created_at);

-- Enable realtime for presence
ALTER PUBLICATION supabase_realtime ADD TABLE public.support_agent_presence;
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_sessions;

-- Update triggers
CREATE TRIGGER update_support_agent_presence_updated_at
  BEFORE UPDATE ON public.support_agent_presence
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_chat_sessions_updated_at
  BEFORE UPDATE ON public.chat_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Enable RLS
ALTER TABLE public.support_agent_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reassignment_logs ENABLE ROW LEVEL SECURITY;

-- RLS Policies for support_agent_presence
CREATE POLICY "Admins can manage all agent presence"
  ON public.support_agent_presence FOR ALL
  USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Agents can update their own presence"
  ON public.support_agent_presence FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Agents can insert their own presence"
  ON public.support_agent_presence FOR INSERT
  WITH CHECK (auth.uid() = user_id AND has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Anyone can view online agents"
  ON public.support_agent_presence FOR SELECT
  USING (true);

-- RLS Policies for chat_sessions
CREATE POLICY "Admins can manage all chat sessions"
  ON public.chat_sessions FOR ALL
  USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Users can view their own session"
  ON public.chat_sessions FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can upsert their own session"
  ON public.chat_sessions FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own session"
  ON public.chat_sessions FOR UPDATE
  USING (auth.uid() = user_id);

-- RLS Policies for chat_reassignment_logs
CREATE POLICY "Admins can view all reassignment logs"
  ON public.chat_reassignment_logs FOR SELECT
  USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can insert reassignment logs"
  ON public.chat_reassignment_logs FOR INSERT
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- Function to get best available agent
CREATE OR REPLACE FUNCTION public.get_available_agent(
  _exclude_agent_id uuid DEFAULT NULL,
  _strategy chat_assignment_strategy DEFAULT 'least_active'
)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  selected_agent_id uuid;
  max_chats integer;
BEGIN
  -- Get max concurrent chats setting
  SELECT COALESCE(
    (SELECT value::integer FROM platform_settings WHERE key = 'max_chats_per_agent'),
    10
  ) INTO max_chats;

  -- Get best available agent based on strategy
  IF _strategy = 'least_active' THEN
    SELECT sap.user_id INTO selected_agent_id
    FROM support_agent_presence sap
    WHERE sap.is_online = true
      AND sap.active_chat_count < max_chats
      AND (_exclude_agent_id IS NULL OR sap.user_id != _exclude_agent_id)
    ORDER BY sap.active_chat_count ASC, sap.last_seen_at DESC
    LIMIT 1;
  ELSIF _strategy = 'round_robin' THEN
    SELECT sap.user_id INTO selected_agent_id
    FROM support_agent_presence sap
    WHERE sap.is_online = true
      AND sap.active_chat_count < max_chats
      AND (_exclude_agent_id IS NULL OR sap.user_id != _exclude_agent_id)
    ORDER BY sap.updated_at ASC
    LIMIT 1;
  ELSE
    -- Priority based (fallback to least active)
    SELECT sap.user_id INTO selected_agent_id
    FROM support_agent_presence sap
    WHERE sap.is_online = true
      AND sap.active_chat_count < max_chats
      AND (_exclude_agent_id IS NULL OR sap.user_id != _exclude_agent_id)
    ORDER BY sap.active_chat_count ASC
    LIMIT 1;
  END IF;

  RETURN selected_agent_id;
END;
$$;

-- Insert default chat reassignment settings
INSERT INTO public.platform_settings (key, value, description)
VALUES 
  ('chat_auto_reassignment_enabled', 'true', 'Enable automatic chat reassignment when user leaves'),
  ('chat_inactivity_timeout', '300', 'Seconds after which user is considered inactive'),
  ('chat_immediate_leave_on_close', 'true', 'Mark user as left immediately when tab closes'),
  ('chat_grace_period', '60', 'Seconds to wait before reassigning after user leaves'),
  ('chat_assignment_strategy', 'least_active', 'Strategy for assigning agents: least_active, round_robin, priority_based'),
  ('chat_exclude_previous_agent', 'true', 'Prevent reassignment to previously assigned agent'),
  ('max_chats_per_agent', '10', 'Maximum concurrent chats per agent'),
  ('chat_allow_busy_agent_fallback', 'true', 'Allow assignment to busy agents if no idle agents'),
  ('chat_auto_assign_on_availability', 'true', 'Auto-assign waiting chats when agent becomes available'),
  ('chat_notify_new_agent', 'true', 'Send notification to newly assigned agent'),
  ('chat_notify_agent_sound', 'true', 'Play sound notification for new assignments'),
  ('chat_notify_admin_on_failure', 'true', 'Notify admin when reassignment fails'),
  ('chat_enable_reassignment_logs', 'true', 'Enable logging of reassignment events'),
  ('chat_log_retention_days', '90', 'Days to retain reassignment logs'),
  ('chat_prevent_rapid_reassignment', 'true', 'Prevent rapid reassignment loops'),
  ('chat_max_reassignments', '5', 'Maximum reassignments per chat session'),
  ('chat_lock_after_max_reassignments', 'false', 'Lock chat after max reassignments reached')
ON CONFLICT (key) DO NOTHING;