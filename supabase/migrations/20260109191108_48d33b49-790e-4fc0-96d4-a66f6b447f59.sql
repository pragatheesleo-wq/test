-- Create order status history table to track all status changes
CREATE TABLE public.order_status_history (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  old_status TEXT,
  new_status TEXT NOT NULL,
  changed_by UUID,
  changed_by_type TEXT NOT NULL DEFAULT 'system', -- 'admin', 'user', 'system'
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "Admins can view all order status history"
ON public.order_status_history
FOR SELECT
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can insert order status history"
ON public.order_status_history
FOR INSERT
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Users can view status history for their orders"
ON public.order_status_history
FOR SELECT
USING (EXISTS (
  SELECT 1 FROM orders o 
  WHERE o.id = order_status_history.order_id 
  AND o.affiliate_user_id = auth.uid()
));

CREATE POLICY "Users can insert status history for their orders"
ON public.order_status_history
FOR INSERT
WITH CHECK (EXISTS (
  SELECT 1 FROM orders o 
  WHERE o.id = order_status_history.order_id 
  AND o.affiliate_user_id = auth.uid()
));

-- Public can view status history by order_id (for tracking page)
CREATE POLICY "Public can view order status history"
ON public.order_status_history
FOR SELECT
USING (true);

-- Enable realtime for order status history
ALTER PUBLICATION supabase_realtime ADD TABLE public.order_status_history;

-- Create function to automatically log status changes
CREATE OR REPLACE FUNCTION public.log_order_status_change()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.order_status_history (order_id, old_status, new_status, changed_by_type)
    VALUES (NEW.id, OLD.status::text, NEW.status::text, 'system');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Create trigger for automatic status logging
CREATE TRIGGER order_status_change_trigger
AFTER UPDATE ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.log_order_status_change();