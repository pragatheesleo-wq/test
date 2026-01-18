-- Create table for admin-managed top dropshippers
CREATE TABLE public.top_dropshippers (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(user_id),
  display_name TEXT NOT NULL,
  rank_position INTEGER NOT NULL CHECK (rank_position >= 1 AND rank_position <= 10),
  badge_title TEXT DEFAULT 'Top Performer',
  is_active BOOLEAN DEFAULT true,
  updated_by_admin_id UUID,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(rank_position)
);

-- Create table for user rank reference (for non-Top-10 users)
CREATE TABLE public.user_rank_reference (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(user_id) UNIQUE,
  admin_defined_position INTEGER DEFAULT 11,
  updated_by_admin_id UUID,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.top_dropshippers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_rank_reference ENABLE ROW LEVEL SECURITY;

-- RLS policies for top_dropshippers (public read, admin write)
CREATE POLICY "Anyone can view top dropshippers" 
ON public.top_dropshippers 
FOR SELECT 
USING (true);

CREATE POLICY "Admins can manage top dropshippers" 
ON public.top_dropshippers 
FOR ALL 
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles 
    WHERE user_id = auth.uid() AND role = 'admin'
  )
);

-- RLS policies for user_rank_reference
CREATE POLICY "Users can view their own rank" 
ON public.user_rank_reference 
FOR SELECT 
USING (user_id = auth.uid() OR EXISTS (
  SELECT 1 FROM public.user_roles 
  WHERE user_id = auth.uid() AND role = 'admin'
));

CREATE POLICY "Admins can manage user ranks" 
ON public.user_rank_reference 
FOR ALL 
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles 
    WHERE user_id = auth.uid() AND role = 'admin'
  )
);

-- Update timestamp trigger
CREATE TRIGGER update_top_dropshippers_updated_at
BEFORE UPDATE ON public.top_dropshippers
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_user_rank_reference_updated_at
BEFORE UPDATE ON public.user_rank_reference
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();