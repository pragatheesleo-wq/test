-- Add admin policy to manage user preferences
CREATE POLICY "Admins can view all user preferences" 
ON public.user_preferences 
FOR SELECT 
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can update user preferences" 
ON public.user_preferences 
FOR UPDATE 
USING (has_role(auth.uid(), 'admin'::app_role));