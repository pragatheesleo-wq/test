-- Fix the permissive RLS policy by removing direct insert and using SECURITY DEFINER function
DROP POLICY IF EXISTS "Anyone can insert login attempts" ON public.login_attempts;

-- The record_login_attempt function is SECURITY DEFINER so it bypasses RLS
-- No direct insert policy needed - all inserts go through the function