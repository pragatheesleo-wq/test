-- Make payment-proofs bucket public
UPDATE storage.buckets 
SET public = true 
WHERE id = 'payment-proofs';