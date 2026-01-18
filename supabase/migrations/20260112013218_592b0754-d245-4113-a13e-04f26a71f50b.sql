-- Create custom payment methods table
CREATE TABLE public.custom_payment_methods (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  icon_url TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  custom_message TEXT,
  method_type TEXT NOT NULL DEFAULT 'payment', -- 'payment' or 'payout'
  sort_order INTEGER NOT NULL DEFAULT 0,
  config JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.custom_payment_methods ENABLE ROW LEVEL SECURITY;

-- Admins can manage payment methods
CREATE POLICY "Admins can manage payment methods"
  ON public.custom_payment_methods
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    )
  );

-- Everyone can read enabled payment methods
CREATE POLICY "Anyone can read enabled payment methods"
  ON public.custom_payment_methods
  FOR SELECT
  USING (is_enabled = true);

-- Create trigger for updated_at
CREATE TRIGGER update_custom_payment_methods_updated_at
  BEFORE UPDATE ON public.custom_payment_methods
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.custom_payment_methods;