-- Add column to allow users to request payouts without clearing postpaid balance
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS allow_payout_with_dues boolean NOT NULL DEFAULT false;

-- Update the can_request_payout function to respect this setting
CREATE OR REPLACE FUNCTION public.can_request_payout(_user_id uuid)
RETURNS boolean AS $$
DECLARE
  postpaid_due numeric;
  allow_payout boolean;
BEGIN
  SELECT postpaid_used, allow_payout_with_dues 
  INTO postpaid_due, allow_payout
  FROM public.profiles 
  WHERE user_id = _user_id;
  
  -- If allow_payout_with_dues is true, user can request payout even with dues
  IF COALESCE(allow_payout, false) THEN
    RETURN true;
  END IF;
  
  -- Otherwise, only allow if no dues
  RETURN COALESCE(postpaid_due, 0) = 0;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Add comment for documentation
COMMENT ON COLUMN public.profiles.allow_payout_with_dues IS 'If true, user can request payouts even with pending postpaid balance';