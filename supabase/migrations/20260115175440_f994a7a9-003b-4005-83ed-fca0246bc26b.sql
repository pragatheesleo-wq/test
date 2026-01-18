-- Create table to track login attempts for rate limiting
CREATE TABLE public.login_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  ip_address text,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  was_successful boolean NOT NULL DEFAULT false
);

-- Create index for efficient lookups
CREATE INDEX idx_login_attempts_email_time ON public.login_attempts (email, attempted_at DESC);
CREATE INDEX idx_login_attempts_ip_time ON public.login_attempts (ip_address, attempted_at DESC);

-- Enable RLS
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_attempts FORCE ROW LEVEL SECURITY;

-- Only allow inserts from authenticated and anon (for login tracking)
-- No one should be able to read or modify these records except through functions
CREATE POLICY "Anyone can insert login attempts"
ON public.login_attempts
FOR INSERT
TO anon, authenticated
WITH CHECK (true);

-- Admins can view login attempts for security monitoring
CREATE POLICY "Admins can view login attempts"
ON public.login_attempts
FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role));

-- Admins can delete old attempts for cleanup
CREATE POLICY "Admins can delete login attempts"
ON public.login_attempts
FOR DELETE
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role));

-- Function to check if login is rate limited
-- Returns: { blocked: boolean, remaining_attempts: number, retry_after_seconds: number }
CREATE OR REPLACE FUNCTION public.check_login_rate_limit(
  _email text,
  _ip_address text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  max_attempts integer := 5;
  window_minutes integer := 15;
  lockout_minutes integer := 30;
  email_attempts integer;
  ip_attempts integer;
  last_attempt timestamptz;
  retry_after integer;
BEGIN
  -- Count failed attempts for this email in the window
  SELECT COUNT(*), MAX(attempted_at)
  INTO email_attempts, last_attempt
  FROM login_attempts
  WHERE email = lower(_email)
    AND was_successful = false
    AND attempted_at > (now() - (window_minutes || ' minutes')::interval);
  
  -- If email is blocked, check if lockout period has passed
  IF email_attempts >= max_attempts THEN
    retry_after := EXTRACT(EPOCH FROM (last_attempt + (lockout_minutes || ' minutes')::interval - now()))::integer;
    IF retry_after > 0 THEN
      RETURN jsonb_build_object(
        'blocked', true,
        'remaining_attempts', 0,
        'retry_after_seconds', retry_after,
        'reason', 'Too many failed login attempts. Please try again later.'
      );
    END IF;
  END IF;
  
  -- Also check IP-based rate limiting (more lenient - 10 attempts)
  IF _ip_address IS NOT NULL THEN
    SELECT COUNT(*)
    INTO ip_attempts
    FROM login_attempts
    WHERE ip_address = _ip_address
      AND was_successful = false
      AND attempted_at > (now() - (window_minutes || ' minutes')::interval);
    
    IF ip_attempts >= 10 THEN
      SELECT MAX(attempted_at) INTO last_attempt
      FROM login_attempts
      WHERE ip_address = _ip_address
        AND was_successful = false
        AND attempted_at > (now() - (window_minutes || ' minutes')::interval);
      
      retry_after := EXTRACT(EPOCH FROM (last_attempt + (lockout_minutes || ' minutes')::interval - now()))::integer;
      IF retry_after > 0 THEN
        RETURN jsonb_build_object(
          'blocked', true,
          'remaining_attempts', 0,
          'retry_after_seconds', retry_after,
          'reason', 'Too many login attempts from this location. Please try again later.'
        );
      END IF;
    END IF;
  END IF;
  
  RETURN jsonb_build_object(
    'blocked', false,
    'remaining_attempts', max_attempts - email_attempts,
    'retry_after_seconds', 0,
    'reason', NULL
  );
END;
$$;

-- Function to record a login attempt
CREATE OR REPLACE FUNCTION public.record_login_attempt(
  _email text,
  _ip_address text DEFAULT NULL,
  _was_successful boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO login_attempts (email, ip_address, was_successful)
  VALUES (lower(_email), _ip_address, _was_successful);
  
  -- If successful, optionally clear previous failed attempts for this email
  IF _was_successful THEN
    DELETE FROM login_attempts
    WHERE email = lower(_email)
      AND was_successful = false
      AND attempted_at < now();
  END IF;
END;
$$;

-- Function to clean up old login attempts (run periodically)
CREATE OR REPLACE FUNCTION public.cleanup_old_login_attempts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Delete attempts older than 24 hours
  DELETE FROM login_attempts
  WHERE attempted_at < (now() - interval '24 hours');
END;
$$;

-- Grant execute permissions
GRANT EXECUTE ON FUNCTION public.check_login_rate_limit(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_login_attempt(text, text, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_login_attempts() TO authenticated;