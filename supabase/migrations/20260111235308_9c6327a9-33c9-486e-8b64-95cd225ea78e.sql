-- Create proof_of_work table
CREATE TABLE public.proof_of_work (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  work_title TEXT NOT NULL,
  link_url TEXT NOT NULL,
  proof_images TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_remark TEXT,
  reviewed_by UUID,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMP WITH TIME ZONE,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.proof_of_work ENABLE ROW LEVEL SECURITY;

-- Users can view their own proofs
CREATE POLICY "Users can view their own proofs"
ON public.proof_of_work
FOR SELECT
USING (auth.uid() = user_id);

-- Users can create their own proofs
CREATE POLICY "Users can create their own proofs"
ON public.proof_of_work
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Admins can view all proofs
CREATE POLICY "Admins can view all proofs"
ON public.proof_of_work
FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid()
    AND user_roles.role = 'admin'
  )
);

-- Admins can update proofs (for approval/rejection)
CREATE POLICY "Admins can update proofs"
ON public.proof_of_work
FOR UPDATE
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid()
    AND user_roles.role = 'admin'
  )
);

-- Create index for faster lookups
CREATE INDEX idx_proof_of_work_user_id ON public.proof_of_work(user_id);
CREATE INDEX idx_proof_of_work_status ON public.proof_of_work(status);
CREATE INDEX idx_proof_of_work_created_at ON public.proof_of_work(created_at DESC);

-- Create unique constraint to prevent duplicate submissions for same link by same user
CREATE UNIQUE INDEX idx_proof_of_work_unique_link_user ON public.proof_of_work(user_id, link_url) WHERE status != 'rejected';

-- Create trigger for updated_at
CREATE TRIGGER update_proof_of_work_updated_at
BEFORE UPDATE ON public.proof_of_work
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- Enable realtime for proof_of_work
ALTER PUBLICATION supabase_realtime ADD TABLE public.proof_of_work;

-- Create storage bucket for proof images
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'proof-images',
  'proof-images',
  true,
  5242880, -- 5MB limit
  ARRAY['image/jpeg', 'image/png', 'image/webp']
);

-- Storage policies for proof images
CREATE POLICY "Users can upload proof images"
ON storage.objects
FOR INSERT
WITH CHECK (
  bucket_id = 'proof-images' 
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Users can view their own proof images"
ON storage.objects
FOR SELECT
USING (
  bucket_id = 'proof-images'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Admins can view all proof images"
ON storage.objects
FOR SELECT
USING (
  bucket_id = 'proof-images'
  AND EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_roles.user_id = auth.uid()
    AND user_roles.role = 'admin'
  )
);

CREATE POLICY "Users can delete their own proof images"
ON storage.objects
FOR DELETE
USING (
  bucket_id = 'proof-images'
  AND auth.uid()::text = (storage.foldername(name))[1]
);