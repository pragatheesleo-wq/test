-- Strengthen profiles table RLS policies to explicitly require authentication
-- The existing policies already check auth.uid() but adding explicit authentication requirement

-- First, let's verify what policies exist and drop any that might allow anonymous access
-- All existing SELECT policies already require auth.uid() so they're secure

-- Add explicit policy that requires authentication for any SELECT
-- This acts as an additional layer of defense

-- Drop existing policies to recreate with stricter checks
DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can view agent profiles" ON public.profiles;
DROP POLICY IF EXISTS "Admins can view all profiles" ON public.profiles;

-- Recreate with explicit role() check to ensure user is authenticated (not anon)
CREATE POLICY "Admins can view all profiles"
ON public.profiles
FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Users can view their own profile"
ON public.profiles
FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Users can view assigned agent profile"
ON public.profiles
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM chat_sessions cs
    WHERE cs.assigned_agent_id = profiles.user_id
    AND cs.user_id = auth.uid()
  )
);

-- Add explicit deny for anonymous role (defense in depth)
-- Note: Since we're using TO authenticated, anon role is already excluded
-- But let's ensure RLS is enabled and there's no default allow

-- Verify RLS is enabled (it should already be)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Force RLS for table owner as well
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;