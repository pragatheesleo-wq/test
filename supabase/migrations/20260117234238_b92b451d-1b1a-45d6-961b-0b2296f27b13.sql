
-- Enable force RLS on crypto_payments to ensure even table owners respect RLS
ALTER TABLE public.crypto_payments FORCE ROW LEVEL SECURITY;
