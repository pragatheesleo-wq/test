-- Fix double wallet credits/debits on order status changes
-- Root cause: legacy trigger credit_wallet_on_order_completed_trigger still exists
-- and runs alongside trg_sync_wallet_on_order_status_change.

BEGIN;

-- 1) Remove legacy credit-only trigger to prevent double credits
DROP TRIGGER IF EXISTS credit_wallet_on_order_completed_trigger ON public.orders;

-- 2) Make sync trigger logic fully idempotent and compatible with older txn types
CREATE OR REPLACE FUNCTION public.sync_wallet_on_order_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  auto_credit_enabled text;
  order_total numeric;
  current_net numeric;
  has_order_value boolean;
  delta numeric;
BEGIN
  -- Only act on real status transitions
  IF TG_OP <> 'UPDATE' OR (NEW.status IS NOT DISTINCT FROM OLD.status) THEN
    RETURN NEW;
  END IF;

  SELECT value
    INTO auto_credit_enabled
    FROM public.platform_settings
   WHERE key = 'auto_credit_on_complete';

  IF COALESCE(auto_credit_enabled, 'false') <> 'true' THEN
    RETURN NEW;
  END IF;

  order_total := GREATEST(0, COALESCE(NEW.selling_price, 0) * COALESCE(NEW.quantity, 0));
  IF order_total <= 0 THEN
    RETURN NEW;
  END IF;

  -- Net completion-related impact for this order.
  -- IMPORTANT: only include completion credit/reversal types (exclude 'payment' etc.)
  SELECT COALESCE(SUM(amount), 0)
    INTO current_net
    FROM public.wallet_transactions wt
   WHERE wt.order_id = NEW.id
     AND wt.user_id = NEW.affiliate_user_id
     AND wt.type = ANY (ARRAY[
       'order_value'::text,
       'order_commission'::text,
       'credit'::text,
       'debit'::text,
       'reversal'::text
     ]);

  -- Whether we already created the first order_value credit historically
  SELECT EXISTS (
    SELECT 1
      FROM public.wallet_transactions wt
     WHERE wt.order_id = NEW.id
       AND wt.user_id = NEW.affiliate_user_id
       AND wt.type = 'order_value'
       AND wt.amount > 0
  ) INTO has_order_value;

  -- A) Transition INTO completed => ensure net impact becomes exactly order_total
  IF OLD.status IS DISTINCT FROM 'completed'::public.order_status
     AND NEW.status = 'completed'::public.order_status THEN

    delta := order_total - current_net;

    IF delta > 0 THEN
      UPDATE public.profiles
         SET wallet_balance = COALESCE(wallet_balance, 0) + delta
       WHERE user_id = NEW.affiliate_user_id;

      INSERT INTO public.wallet_transactions (user_id, amount, type, description, order_id)
      VALUES (
        NEW.affiliate_user_id,
        delta,
        CASE WHEN has_order_value THEN 'credit' ELSE 'order_value' END,
        CASE
          WHEN has_order_value THEN 'Order re-completed - credit restored for ' || NEW.order_number
          ELSE 'Order value for order ' || NEW.order_number
        END,
        NEW.id
      );
    ELSIF delta < 0 THEN
      -- Over-credited historically: bring back to the expected net
      UPDATE public.profiles
         SET wallet_balance = COALESCE(wallet_balance, 0) + delta
       WHERE user_id = NEW.affiliate_user_id;

      INSERT INTO public.wallet_transactions (user_id, amount, type, description, order_id)
      VALUES (
        NEW.affiliate_user_id,
        delta, -- negative
        'debit',
        'Order completed - over-credit correction for ' || NEW.order_number,
        NEW.id
      );
    END IF;

    RETURN NEW;
  END IF;

  -- B) Transition OUT OF completed => ensure net impact becomes exactly 0
  IF OLD.status = 'completed'::public.order_status
     AND NEW.status IS DISTINCT FROM 'completed'::public.order_status THEN

    delta := 0 - current_net;

    IF delta <> 0 THEN
      UPDATE public.profiles
         SET wallet_balance = COALESCE(wallet_balance, 0) + delta
       WHERE user_id = NEW.affiliate_user_id;

      INSERT INTO public.wallet_transactions (user_id, amount, type, description, order_id)
      VALUES (
        NEW.affiliate_user_id,
        delta, -- typically negative (debit)
        CASE WHEN delta < 0 THEN 'debit' ELSE 'credit' END,
        'Order status reverted from completed to ' || NEW.status::text || ' for ' || NEW.order_number,
        NEW.id
      );
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;