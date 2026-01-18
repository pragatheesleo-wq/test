
-- Fix function search path security warnings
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
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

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
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
