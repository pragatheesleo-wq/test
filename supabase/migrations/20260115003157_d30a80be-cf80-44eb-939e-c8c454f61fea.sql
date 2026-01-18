-- Allow users to view agent profiles (needed for chat support indicator)
CREATE POLICY "Users can view agent profiles" 
ON public.profiles 
FOR SELECT 
USING (
  EXISTS (
    SELECT 1 FROM chat_sessions cs 
    WHERE cs.assigned_agent_id = profiles.user_id 
    AND cs.user_id = auth.uid()
  )
);

-- Also allow viewing support_agent_presence for assigned agents
CREATE POLICY "Users can view their assigned agent presence" 
ON public.support_agent_presence 
FOR SELECT 
USING (
  EXISTS (
    SELECT 1 FROM chat_sessions cs 
    WHERE cs.assigned_agent_id = support_agent_presence.user_id 
    AND cs.user_id = auth.uid()
  )
);