-- Add payment proof URL column to crypto_payments
ALTER TABLE public.crypto_payments ADD COLUMN IF NOT EXISTS payment_proof_url TEXT;

-- Add comment
COMMENT ON COLUMN public.crypto_payments.payment_proof_url IS 'URL to the payment proof image uploaded by user';