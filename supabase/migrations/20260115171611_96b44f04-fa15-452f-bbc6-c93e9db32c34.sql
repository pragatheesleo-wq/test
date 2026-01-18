-- Add manual stats fields to top_dropshippers table
ALTER TABLE public.top_dropshippers 
ADD COLUMN IF NOT EXISTS orders_count INTEGER DEFAULT 0,
ADD COLUMN IF NOT EXISTS earnings_amount DECIMAL(12,2) DEFAULT 0;