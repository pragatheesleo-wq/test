-- Add RLS policy to allow users to delete their own pending payout requests
CREATE POLICY "Users can delete their own pending payout requests" ON public.payout_requests
  FOR DELETE USING (auth.uid() = user_id AND status = 'pending');