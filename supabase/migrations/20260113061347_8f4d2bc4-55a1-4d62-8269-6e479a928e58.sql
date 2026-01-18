-- Add minimum wallet balance for payment setting
INSERT INTO platform_settings (key, value, description)
VALUES ('minimum_wallet_balance_for_payment', '0', 'Minimum wallet balance required to use wallet for order payment')
ON CONFLICT (key) DO NOTHING;