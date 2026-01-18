-- Create work_types table for admin-managed dropdown options
CREATE TABLE public.work_types (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.work_types ENABLE ROW LEVEL SECURITY;

-- Everyone can read active work types
CREATE POLICY "Anyone can view active work types"
  ON public.work_types
  FOR SELECT
  USING (is_active = true);

-- Admins can view all work types (including inactive)
CREATE POLICY "Admins can view all work types"
  ON public.work_types
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    )
  );

-- Admins can insert work types
CREATE POLICY "Admins can insert work types"
  ON public.work_types
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    )
  );

-- Admins can update work types
CREATE POLICY "Admins can update work types"
  ON public.work_types
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    )
  );

-- Admins can delete work types
CREATE POLICY "Admins can delete work types"
  ON public.work_types
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_roles.user_id = auth.uid()
      AND user_roles.role = 'admin'
    )
  );

-- Add trigger for updated_at
CREATE TRIGGER update_work_types_updated_at
  BEFORE UPDATE ON public.work_types
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Insert some default work types
INSERT INTO public.work_types (name, description, sort_order) VALUES
  ('Social Media Post', 'Posts on social media platforms', 1),
  ('Product Review', 'Written or video product reviews', 2),
  ('Blog Article', 'Blog posts and articles', 3),
  ('Video Content', 'YouTube, TikTok, or other video content', 4),
  ('Referral', 'Customer referrals', 5);