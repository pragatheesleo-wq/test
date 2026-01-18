-- Drop the existing check constraint and recreate with all types including existing ones
ALTER TABLE public.wallet_transactions DROP CONSTRAINT IF EXISTS wallet_transactions_type_check;

ALTER TABLE public.wallet_transactions ADD CONSTRAINT wallet_transactions_type_check 
CHECK (type IN ('credit', 'debit', 'order_value', 'order_commission', 'payout', 'payout_approved', 'admin_credit', 'admin_debit', 'reversal', 'payment', 'refund'));