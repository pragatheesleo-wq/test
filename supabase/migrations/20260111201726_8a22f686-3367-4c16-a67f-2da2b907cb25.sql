-- Create table for trusted devices (Remember this device feature)
CREATE TABLE public.trusted_devices (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  device_token TEXT NOT NULL UNIQUE,
  device_name TEXT,
  user_agent TEXT,
  ip_address TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  last_used_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create index for faster lookups
CREATE INDEX idx_trusted_devices_user_id ON public.trusted_devices(user_id);
CREATE INDEX idx_trusted_devices_token ON public.trusted_devices(device_token);
CREATE INDEX idx_trusted_devices_expires_at ON public.trusted_devices(expires_at);

-- Enable RLS
ALTER TABLE public.trusted_devices ENABLE ROW LEVEL SECURITY;

-- RLS policies - users can only manage their own devices
CREATE POLICY "Users can view their own trusted devices"
  ON public.trusted_devices FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own trusted devices"
  ON public.trusted_devices FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own trusted devices"
  ON public.trusted_devices FOR DELETE
  USING (auth.uid() = user_id);

-- Create table for email MFA codes
CREATE TABLE public.email_mfa_codes (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  email TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  is_used BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create index for faster lookups
CREATE INDEX idx_email_mfa_codes_user_id ON public.email_mfa_codes(user_id);
CREATE INDEX idx_email_mfa_codes_expires_at ON public.email_mfa_codes(expires_at);

-- Enable RLS
ALTER TABLE public.email_mfa_codes ENABLE ROW LEVEL SECURITY;

-- RLS policies - only system can access (via service role)
CREATE POLICY "Users can view their own email MFA codes"
  ON public.email_mfa_codes FOR SELECT
  USING (auth.uid() = user_id);

-- Function to clean up expired devices and codes
CREATE OR REPLACE FUNCTION public.cleanup_expired_mfa_data()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
BEGIN
  -- Delete expired trusted devices
  DELETE FROM public.trusted_devices WHERE expires_at < now();
  
  -- Delete expired or used email MFA codes
  DELETE FROM public.email_mfa_codes WHERE expires_at < now() OR is_used = true;
END;
$$;