-- Create crypto_payments table to track user crypto payment submissions
CREATE TABLE public.crypto_payments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  wallet_name TEXT NOT NULL,
  wallet_address TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  currency_symbol TEXT NOT NULL DEFAULT '$',
  transaction_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  admin_notes TEXT,
  verified_by UUID,
  verified_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create indexes
CREATE INDEX idx_crypto_payments_user_id ON public.crypto_payments(user_id);
CREATE INDEX idx_crypto_payments_status ON public.crypto_payments(status);
CREATE INDEX idx_crypto_payments_created_at ON public.crypto_payments(created_at DESC);

-- Enable RLS
ALTER TABLE public.crypto_payments ENABLE ROW LEVEL SECURITY;

-- Users can view their own payments
CREATE POLICY "Users can view own crypto payments"
ON public.crypto_payments
FOR SELECT
USING (auth.uid() = user_id);

-- Users can create their own payments
CREATE POLICY "Users can create crypto payments"
ON public.crypto_payments
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Users can update their own pending payments (add transaction hash)
CREATE POLICY "Users can update own pending payments"
ON public.crypto_payments
FOR UPDATE
USING (auth.uid() = user_id AND status = 'pending')
WITH CHECK (auth.uid() = user_id);

-- Admins can view all payments
CREATE POLICY "Admins can view all crypto payments"
ON public.crypto_payments
FOR SELECT
USING (public.has_role(auth.uid(), 'admin'));

-- Admins can update any payment (verify/reject)
CREATE POLICY "Admins can update crypto payments"
ON public.crypto_payments
FOR UPDATE
USING (public.has_role(auth.uid(), 'admin'));

-- Add updated_at trigger
CREATE TRIGGER update_crypto_payments_updated_at
BEFORE UPDATE ON public.crypto_payments
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.crypto_payments;