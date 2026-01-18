
-- Add postpaid fields to profiles table
ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS postpaid_enabled boolean NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS postpaid_credit_limit numeric NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS postpaid_used numeric NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS postpaid_due_cycle integer NULL;

-- Create postpaid_transactions table for transaction ledger
CREATE TABLE IF NOT EXISTS public.postpaid_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  amount numeric NOT NULL,
  transaction_type text NOT NULL CHECK (transaction_type IN ('credit_used', 'credit_repaid', 'adjustment')),
  description text,
  admin_id uuid NULL,
  admin_reason text NULL,
  balance_before numeric NOT NULL DEFAULT 0,
  balance_after numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_postpaid_transactions_user_id ON public.postpaid_transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_postpaid_transactions_order_id ON public.postpaid_transactions(order_id);
CREATE INDEX IF NOT EXISTS idx_postpaid_transactions_created_at ON public.postpaid_transactions(created_at DESC);

-- Enable RLS
ALTER TABLE public.postpaid_transactions ENABLE ROW LEVEL SECURITY;

-- RLS Policies for postpaid_transactions
CREATE POLICY "Admins can manage all postpaid transactions"
ON public.postpaid_transactions FOR ALL
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Users can view their own postpaid transactions"
ON public.postpaid_transactions FOR SELECT
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own postpaid transactions"
ON public.postpaid_transactions FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Enable realtime for postpaid_transactions
ALTER PUBLICATION supabase_realtime ADD TABLE public.postpaid_transactions;

-- Function to get user's available postpaid credit
CREATE OR REPLACE FUNCTION public.get_postpaid_available_credit(_user_id uuid)
RETURNS numeric AS $$
DECLARE
  credit_limit numeric;
  used_amount numeric;
BEGIN
  SELECT postpaid_credit_limit, postpaid_used 
  INTO credit_limit, used_amount
  FROM public.profiles 
  WHERE user_id = _user_id;
  
  RETURN COALESCE(credit_limit, 0) - COALESCE(used_amount, 0);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to check if user can request payout (no pending postpaid)
CREATE OR REPLACE FUNCTION public.can_request_payout(_user_id uuid)
RETURNS boolean AS $$
DECLARE
  postpaid_due numeric;
BEGIN
  SELECT postpaid_used INTO postpaid_due
  FROM public.profiles 
  WHERE user_id = _user_id;
  
  RETURN COALESCE(postpaid_due, 0) = 0;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
