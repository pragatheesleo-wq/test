-- Create product_media table for multiple images/videos per product
CREATE TABLE public.product_media (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'video')),
  url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  alt_text TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create index for efficient queries
CREATE INDEX idx_product_media_product_id ON public.product_media(product_id);
CREATE INDEX idx_product_media_sort_order ON public.product_media(product_id, sort_order);

-- Enable RLS
ALTER TABLE public.product_media ENABLE ROW LEVEL SECURITY;

-- RLS Policies
CREATE POLICY "Admins can manage product media"
ON public.product_media FOR ALL
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Public can view product media"
ON public.product_media FOR SELECT
USING (EXISTS (
  SELECT 1 FROM public.products p 
  WHERE p.id = product_media.product_id 
  AND p.is_active = true
));

-- Trigger for updated_at
CREATE TRIGGER update_product_media_updated_at
BEFORE UPDATE ON public.product_media
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

-- Enable realtime for product_media
ALTER PUBLICATION supabase_realtime ADD TABLE public.product_media;

-- Create storage bucket for product media
INSERT INTO storage.buckets (id, name, public) 
VALUES ('product-media', 'product-media', true)
ON CONFLICT (id) DO NOTHING;

-- Storage policies for product-media bucket
CREATE POLICY "Admins can upload product media"
ON storage.objects FOR INSERT
WITH CHECK (
  bucket_id = 'product-media' 
  AND has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Admins can update product media"
ON storage.objects FOR UPDATE
USING (
  bucket_id = 'product-media' 
  AND has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Admins can delete product media"
ON storage.objects FOR DELETE
USING (
  bucket_id = 'product-media' 
  AND has_role(auth.uid(), 'admin'::app_role)
);

CREATE POLICY "Public can view product media"
ON storage.objects FOR SELECT
USING (bucket_id = 'product-media');