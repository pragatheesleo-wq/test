-- Drop the overly permissive insert policy
DROP POLICY IF EXISTS "Allow insert for authenticated users" ON public.user_notifications;

-- Create a more secure insert policy - only allow admins to insert notifications for any user
-- Regular users can only insert notifications for themselves (edge case for self-triggered notifications)
CREATE POLICY "Admins can insert notifications for any user"
ON public.user_notifications
FOR INSERT
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid()
    AND user_roles.role = 'admin'
  )
  OR auth.uid() = user_id
);