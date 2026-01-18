-- Add policy to allow users to view their own IP logs
CREATE POLICY "Users can view their own IP logs"
ON public.ip_logs
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);