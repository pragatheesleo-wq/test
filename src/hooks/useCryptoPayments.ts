import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';

export interface CryptoPayment {
  id: string;
  user_id: string;
  order_id: string | null;
  wallet_name: string;
  wallet_address: string;
  amount: number;
  currency_symbol: string;
  transaction_hash: string | null;
  status: 'pending' | 'verified' | 'rejected';
  admin_notes: string | null;
  verified_by: string | null;
  verified_at: string | null;
  payment_purpose: 'order' | 'postpaid';
  payment_proof_url: string | null;
  created_at: string;
  updated_at: string;
  // Joined fields
  user_email?: string;
  user_name?: string;
  order_number?: string;
  order_total?: number; // For payment matching
}

export function useCryptoPayments() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const userRole = user?.role;

  // Fetch all crypto payments (admin) or user's own payments
  const paymentsQuery = useQuery({
    queryKey: ['crypto-payments', userRole],
    queryFn: async () => {
      let query = supabase
        .from('crypto_payments')
        .select('*')
        .order('created_at', { ascending: false });

      const { data, error } = await query;
      if (error) throw error;

      // For admin, fetch user details
      if (userRole === 'admin' && data && data.length > 0) {
        const userIds = [...new Set(data.map(p => p.user_id))];
        const { data: profiles } = await supabase
          .from('profiles')
          .select('user_id, email, name')
          .in('user_id', userIds);

        const orderIds = data.filter(p => p.order_id).map(p => p.order_id);
        let orders: any[] = [];
        if (orderIds.length > 0) {
          const { data: orderData } = await supabase
            .from('orders')
            .select('id, order_number, selling_price, quantity')
            .in('id', orderIds);
          orders = orderData || [];
        }

        return data.map(payment => {
          const profile = profiles?.find(p => p.user_id === payment.user_id);
          const order = orders.find(o => o.id === payment.order_id);
          const orderTotal = order ? (order.selling_price * order.quantity) : null;
          return {
            ...payment,
            user_email: profile?.email,
            user_name: profile?.name,
            order_number: order?.order_number,
            order_total: orderTotal,
          };
        }) as CryptoPayment[];
      }

      return data as CryptoPayment[];
    },
    enabled: !!user,
  });

  // Create a new crypto payment
  const createPaymentMutation = useMutation({
    mutationFn: async (payment: {
      wallet_name: string;
      wallet_address: string;
      amount: number;
      currency_symbol: string;
      transaction_hash?: string;
      order_id?: string;
      payment_purpose?: 'order' | 'postpaid';
      payment_proof_url?: string;
    }) => {
      const { data, error } = await supabase
        .from('crypto_payments')
        .insert({
          user_id: user!.id,
          wallet_name: payment.wallet_name,
          wallet_address: payment.wallet_address,
          amount: payment.amount,
          currency_symbol: payment.currency_symbol,
          transaction_hash: payment.transaction_hash,
          order_id: payment.order_id,
          payment_purpose: payment.payment_purpose || 'order',
          payment_proof_url: payment.payment_proof_url,
        })
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['crypto-payments'] });
      toast({
        title: 'Payment Submitted',
        description: variables.payment_purpose === 'postpaid' 
          ? 'Your postpaid dues payment has been submitted for verification.'
          : 'Your payment has been submitted for verification.',
      });
    },
    onError: (error: any) => {
      toast({
        title: 'Error',
        description: error.message || 'Failed to submit payment.',
        variant: 'destructive',
      });
    },
  });

  // Update transaction hash (user)
  const updateTransactionHashMutation = useMutation({
    mutationFn: async ({ paymentId, transactionHash }: { paymentId: string; transactionHash: string }) => {
      const { data, error } = await supabase
        .from('crypto_payments')
        .update({ transaction_hash: transactionHash })
        .eq('id', paymentId)
        .select()
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['crypto-payments'] });
      toast({
        title: 'Transaction Hash Updated',
        description: 'Your transaction hash has been saved.',
      });
    },
    onError: (error: any) => {
      toast({
        title: 'Error',
        description: error.message || 'Failed to update transaction hash.',
        variant: 'destructive',
      });
    },
  });

  // Verify or reject payment (admin) - with postpaid auto-clearing
  const updatePaymentStatusMutation = useMutation({
    mutationFn: async ({ 
      paymentId, 
      status, 
      adminNotes,
      paymentDetails,
    }: { 
      paymentId: string; 
      status: 'verified' | 'rejected'; 
      adminNotes?: string;
      paymentDetails?: {
        userName: string;
        userEmail: string;
        userId: string;
        amount: number;
        currencySymbol: string;
        walletName: string;
        transactionHash?: string;
        paymentPurpose?: 'order' | 'postpaid';
      };
    }) => {
      const { data, error } = await supabase
        .from('crypto_payments')
        .update({ 
          status, 
          admin_notes: adminNotes,
          verified_by: user!.id,
          verified_at: new Date().toISOString(),
        })
        .eq('id', paymentId)
        .select()
        .single();

      if (error) throw error;

      // If verified and it's a postpaid payment, auto-clear dues
      if (status === 'verified' && paymentDetails?.paymentPurpose === 'postpaid' && paymentDetails?.userId) {
        try {
          // Get user's current postpaid status
          const { data: profile, error: profileError } = await supabase
            .from('profiles')
            .select('postpaid_used')
            .eq('user_id', paymentDetails.userId)
            .single();

          if (!profileError && profile) {
            const currentUsed = profile.postpaid_used || 0;
            const paymentAmount = paymentDetails.amount;
            const newPostpaidUsed = Math.max(0, currentUsed - paymentAmount);

            // Reduce postpaid_used
            await supabase
              .from('profiles')
              .update({ postpaid_used: newPostpaidUsed })
              .eq('user_id', paymentDetails.userId);

            // Get postpaid_pending orders to clear
            const { data: pendingOrders } = await supabase
              .from('orders')
              .select('id, order_number, base_price, quantity')
              .eq('affiliate_user_id', paymentDetails.userId)
              .eq('status', 'postpaid_pending')
              .order('created_at', { ascending: true });

            // Clear orders up to the payment amount
            let remainingPayment = paymentAmount;
            const ordersToClear: { id: string; order_number: string }[] = [];

            for (const order of (pendingOrders || [])) {
              const orderAmount = order.base_price * order.quantity;
              if (remainingPayment >= orderAmount) {
                ordersToClear.push({ id: order.id, order_number: order.order_number });
                remainingPayment -= orderAmount;
              }
              if (remainingPayment <= 0) break;
            }

            // Mark orders as paid
            for (const order of ordersToClear) {
              await supabase
                .from('orders')
                .update({ 
                  status: 'paid_by_user',
                  postpaid_paid_at: new Date().toISOString()
                })
                .eq('id', order.id);
            }

            // Record postpaid transaction
            await supabase
              .from('postpaid_transactions')
              .insert({
                user_id: paymentDetails.userId,
                amount: paymentAmount,
                transaction_type: 'credit_repaid',
                description: `USDT payment verified - cleared ${ordersToClear.length} order(s)${ordersToClear.length > 0 ? ': ' + ordersToClear.map(o => o.order_number).join(', ') : ''}`,
                balance_before: currentUsed,
                balance_after: newPostpaidUsed,
                status: 'completed',
                admin_id: user!.id,
              });

            console.log(`Postpaid auto-cleared: ${paymentAmount} for user ${paymentDetails.userId}, ${ordersToClear.length} orders cleared`);
          }
        } catch (postpaidError) {
          console.error('Failed to auto-clear postpaid dues:', postpaidError);
          // Don't throw - we still verified the payment, just log the error
        }
      }

      // Send email notification to user
      if (paymentDetails?.userEmail) {
        try {
          await supabase.functions.invoke('send-notification-email', {
            body: {
              type: status === 'verified' ? 'crypto_payment_verified' : 'crypto_payment_rejected',
              userName: paymentDetails.userName,
              userEmail: paymentDetails.userEmail,
              recipientEmail: paymentDetails.userEmail,
              amount: paymentDetails.amount,
              currencySymbol: paymentDetails.currencySymbol,
              walletName: paymentDetails.walletName,
              transactionHash: paymentDetails.transactionHash,
              adminNotes: adminNotes,
              isPostpaid: paymentDetails.paymentPurpose === 'postpaid',
            },
          });
        } catch (emailError) {
          console.error('Failed to send email notification:', emailError);
        }
      }

      return { ...data, paymentPurpose: paymentDetails?.paymentPurpose };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['crypto-payments'] });
      queryClient.invalidateQueries({ queryKey: ['postpaid-status'] });
      queryClient.invalidateQueries({ queryKey: ['postpaid-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['user-orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      
      const isPostpaid = (data as any).paymentPurpose === 'postpaid';
      toast({
        title: data.status === 'verified' ? 'Payment Verified' : 'Payment Rejected',
        description: data.status === 'verified' && isPostpaid
          ? 'Payment verified and postpaid dues have been auto-cleared.'
          : `The payment has been ${data.status}. User has been notified.`,
      });
    },
    onError: (error: any) => {
      toast({
        title: 'Error',
        description: error.message || 'Failed to update payment status.',
        variant: 'destructive',
      });
    },
  });

  // Get counts by status
  const paymentCounts = {
    pending: paymentsQuery.data?.filter(p => p.status === 'pending').length || 0,
    verified: paymentsQuery.data?.filter(p => p.status === 'verified').length || 0,
    rejected: paymentsQuery.data?.filter(p => p.status === 'rejected').length || 0,
  };

  return {
    payments: paymentsQuery.data || [],
    isLoading: paymentsQuery.isLoading,
    error: paymentsQuery.error,
    paymentCounts,
    createPayment: createPaymentMutation.mutateAsync,
    isCreating: createPaymentMutation.isPending,
    updateTransactionHash: updateTransactionHashMutation.mutateAsync,
    isUpdatingHash: updateTransactionHashMutation.isPending,
    updatePaymentStatus: updatePaymentStatusMutation.mutateAsync,
    isUpdatingStatus: updatePaymentStatusMutation.isPending,
    refetch: paymentsQuery.refetch,
  };
}
