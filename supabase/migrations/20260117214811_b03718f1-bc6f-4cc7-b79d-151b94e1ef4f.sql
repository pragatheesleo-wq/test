-- Drop the restrictive SELECT policy
DROP POLICY IF EXISTS "Only admins can read top dropshippers" ON public.top_dropshippers;

-- Create a public SELECT policy for the base table (data is already filtered in the view)
CREATE POLICY "Public can read active top dropshippers" 
ON public.top_dropshippers 
FOR SELECT 
USING (is_active = true);

-- Admins can still manage (insert/update/delete) via existing policy