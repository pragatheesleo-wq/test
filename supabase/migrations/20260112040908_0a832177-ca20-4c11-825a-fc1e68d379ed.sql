-- Add MFA enabled setting for login
INSERT INTO platform_settings (key, value, description)
VALUES ('mfa_enabled', 'true', 'Enable Two-Factor Authentication for login')
ON CONFLICT (key) DO NOTHING;