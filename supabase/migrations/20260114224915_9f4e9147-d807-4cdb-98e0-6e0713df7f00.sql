-- Ensure wallet balance is reversed when an order leaves 'completed'
-- and credited when it enters 'completed' (idempotent, reversible entries).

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

  -- Net completion-related impact for this order (scoped by order_id)
  -- We only consider order credits + reversals for this order, not unrelated wallet activity.
  SELECT COALESCE(SUM(amount), 0)
    INTO current_net
    FROM public.wallet_transactions wt
   WHERE wt.order_id = NEW.id
     AND wt.user_id = NEW.affiliate_user_id
     AND wt.type = ANY (ARRAY['order_value'::text, 'credit'::text, 'debit'::text]);

  -- Track whether an order_value credit already exists so we only ever create it once.
  SELECT EXISTS (
    SELECT 1
      FROM public.wallet_transactions wt
     WHERE wt.order_id = NEW.id
       AND wt.user_id = NEW.affiliate_user_id
       AND wt.type = 'order_value'
       AND wt.amount > 0
  ) INTO has_order_value;

  -- Transition INTO completed => ensure net credit exists (once per state)
  IF OLD.status IS DISTINCT FROM 'completed'::public.order_status
     AND NEW.status = 'completed'::public.order_status THEN

    IF current_net <= 0 THEN
      delta := order_total;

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
    END IF;

    RETURN NEW;
  END IF;

  -- Transition OUT OF completed => reverse any remaining net credit (idempotent)
  IF OLD.status = 'completed'::public.order_status
     AND NEW.status IS DISTINCT FROM 'completed'::public.order_status THEN

    IF current_net > 0 THEN
      delta := current_net;

      UPDATE public.profiles
         SET wallet_balance = COALESCE(wallet_balance, 0) - delta
       WHERE user_id = NEW.affiliate_user_id;

      INSERT INTO public.wallet_transactions (user_id, amount, type, description, order_id)
      VALUES (
        NEW.affiliate_user_id,
        -delta,
        'debit',
        'Order status reverted from completed to ' || NEW.status::text || ' for ' || NEW.order_number,
        NEW.id
      );
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- Replace the old credit-only trigger with a single status-sync trigger
DROP TRIGGER IF EXISTS trg_credit_wallet_on_order_completed ON public.orders;

DROP TRIGGER IF EXISTS trg_sync_wallet_on_order_status_change ON public.orders;
CREATE TRIGGER trg_sync_wallet_on_order_status_change
AFTER UPDATE OF status ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.sync_wallet_on_order_status_change();
