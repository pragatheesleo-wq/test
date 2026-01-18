-- Add payment_purpose column to crypto_payments to distinguish postpaid payments
ALTER TABLE public.crypto_payments 
ADD COLUMN IF NOT EXISTS payment_purpose TEXT DEFAULT 'order' CHECK (payment_purpose IN ('order', 'postpaid'));

-- Add index for faster filtering
CREATE INDEX IF NOT EXISTS idx_crypto_payments_purpose ON public.crypto_payments(payment_purpose);

COMMENT ON COLUMN public.crypto_payments.payment_purpose IS 'Purpose of the payment: order (for specific order) or postpaid (for clearing postpaid dues)';