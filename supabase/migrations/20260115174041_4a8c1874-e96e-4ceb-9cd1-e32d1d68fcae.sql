-- Add user-level email 2FA preference column to profiles
ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS email_2fa_enabled BOOLEAN DEFAULT false;

-- Add comment for documentation
COMMENT ON COLUMN public.profiles.email_2fa_enabled IS 'User preference for email-based 2FA on login';