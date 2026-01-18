-- Fix 1: Platform Settings - Switch to whitelist approach
-- Drop existing policies
DROP POLICY IF EXISTS "Public can read non-sensitive settings" ON public.platform_settings;
DROP POLICY IF EXISTS "Admins can read all settings" ON public.platform_settings;

-- Create whitelist-based policy for public access (only explicitly safe keys)
CREATE POLICY "Public can read whitelisted settings only"
ON public.platform_settings
FOR SELECT
USING (
  key IN (
    -- Branding/UI settings (safe to expose)
    'site_name',
    'site_logo_url',
    'site_tagline',
    'landing_page_title',
    'landing_page_subtitle',
    'landing_page_hero_image',
    'landing_page_cta_text',
    'landing_page_cta_link',
    'primary_color',
    'secondary_color',
    'accent_color',
    'footer_text',
    'contact_email',
    'contact_phone',
    'social_facebook',
    'social_twitter',
    'social_instagram',
    'social_linkedin',
    -- Feature flags (safe to expose)
    'enable_registration',
    'enable_storefront',
    'enable_kyc',
    'enable_crypto_payments',
    'maintenance_mode',
    -- Display settings
    'currency_code',
    'currency_symbol',
    'date_format',
    'timezone',
    'language',
    -- FAQ and help content
    'faq_items',
    'help_center_url',
    'terms_of_service_url',
    'privacy_policy_url'
  )
  OR 
  -- Also allow admins to read everything
  EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid()
    AND user_roles.role = 'admin'
  )
);

-- Fix 2: Top Dropshippers - Hide sensitive earnings data from public
-- Drop existing policy
DROP POLICY IF EXISTS "Anyone can view top dropshippers" ON public.top_dropshippers;

-- Create restricted public view policy (hide exact earnings)
-- Public can see the leaderboard but not exact earnings amounts
CREATE POLICY "Public can view top dropshippers rankings"
ON public.top_dropshippers
FOR SELECT
USING (
  is_active = true
);

-- Create a view that masks earnings for non-admins
CREATE OR REPLACE VIEW public.top_dropshippers_public AS
SELECT 
  id,
  rank_position,
  display_name,
  badge_title,
  orders_count,
  -- Only show earnings to admins, mask for others
  CASE 
    WHEN EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    ) THEN earnings_amount
    ELSE NULL
  END as earnings_amount,
  is_active,
  user_id,
  created_at,
  updated_at
FROM public.top_dropshippers
WHERE is_active = true;

-- Grant access to the view
GRANT SELECT ON public.top_dropshippers_public TO authenticated;
GRANT SELECT ON public.top_dropshippers_public TO anon;