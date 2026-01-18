-- Re-fix the product_reviews INSERT policy since the previous migration failed partway
-- First ensure we have a proper policy

-- Drop the old permissive policy if it still exists
DROP POLICY IF EXISTS "Anyone can submit reviews" ON public.product_reviews;
DROP POLICY IF EXISTS "Authenticated users can submit reviews" ON public.product_reviews;

-- Create a proper policy that requires basic validation
-- This allows public reviews (common for e-commerce) but with validation
CREATE POLICY "Users can submit reviews with validation"
ON public.product_reviews FOR INSERT
WITH CHECK (
  -- Require valid product reference and customer info
  product_id IS NOT NULL
  AND customer_email IS NOT NULL
  AND customer_name IS NOT NULL
  AND rating >= 1 
  AND rating <= 5
);