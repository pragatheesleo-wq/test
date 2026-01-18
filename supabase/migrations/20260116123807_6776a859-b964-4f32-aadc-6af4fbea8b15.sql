-- Expand whitelist for public SELECT access to payment wallet settings
-- This fixes user-facing crypto wallet UI showing "Crypto payment is currently not available".

DROP POLICY IF EXISTS "Public can read whitelisted settings only" ON public.platform_settings;

CREATE POLICY "Public can read whitelisted settings only"
ON public.platform_settings
FOR SELECT
USING (
  (
    key = ANY (
      ARRAY[
        -- Branding / public site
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
        'enable_registration',
        'enable_storefront',
        'enable_kyc',
        'enable_crypto_payments',
        'maintenance_mode',
        'currency_code',
        'currency_symbol',
        'date_format',
        'timezone',
        'language',
        'faq_items',
        'help_center_url',
        'terms_of_service_url',
        'privacy_policy_url',

        -- Storefront / public settings used across the app
        'storefront_greeting_message',
        'storefront_ordering_enabled',
        'storefront_ordering_disabled_message',
        'payout_enabled',
        'payout_disabled_message',
        'chat_greeting_message',
        'payout_methods_enabled',
        'storefront_payment_icons',
        'storefront_contact_email',
        'storefront_contact_phone',
        'storefront_contact_address',
        'storefront_contact_whatsapp',
        'storefront_business_hours',

        -- Crypto / wallet payment (SAFE to expose to users)
        'usd_wallet_id',
        'usd_wallet_currency_name',
        'usd_wallet_currency_symbol',
        'usd_wallet_qr_url',
        'usd_wallet_icon_url',
        'usd_wallet_enabled',
        'crypto_wallets',
        'payment_method_usd_wallet_enabled',
        'payment_method_usd_wallet_message'
      ]::text[]
    )
  )
  OR (
    EXISTS (
      SELECT 1
      FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
        AND user_roles.role = 'admin'::public.app_role
    )
  )
);
