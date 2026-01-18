import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  corsHeaders,
  corsPreflightResponse,
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
  getClientIp,
  isValidUUID,
  errorResponse,
  successResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyAuth,
} from "../_shared/security.ts";

interface WalletPaymentRequest {
  orderId: string;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return corsPreflightResponse();
  }

  const clientIp = getClientIp(req);
  const logContext = { functionName: 'process-wallet-payment', ip: clientIp };

  try {
    // Rate limit by IP
    const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.authenticated);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(logContext, 'Rate limit exceeded for wallet payment', 'warn');
      return rateLimitResponse(rateLimitResult);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    
    // Verify authentication
    const authResult = await verifyAuth(req, supabaseUrl, supabaseAnonKey);
    if (authResult.error) {
      logSecurityEvent(logContext, `Auth failed: ${authResult.error}`, 'warn');
      return errorResponse('Unauthorized', { status: 401 });
    }

    const user = authResult.user!;
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<WalletPaymentRequest>(req);
    
    if (parseError || !body) {
      return errorResponse(parseError || 'Invalid request body', { status: 400 });
    }

    const { orderId } = body;

    // Validate orderId is a valid UUID
    if (!orderId || !isValidUUID(orderId)) {
      return errorResponse('Invalid order ID format', { status: 400 });
    }

    logSecurityEvent({ ...logContext, userId: user.id, action: 'wallet_payment' }, `Processing wallet payment for order: ${orderId}`, 'info');

    // Get order details and verify ownership
    const { data: order, error: orderError } = await supabaseAdmin
      .from("orders")
      .select("*, storefront_products(product_id, products(name))")
      .eq("id", orderId)
      .single();

    if (orderError || !order) {
      return errorResponse('Order not found', { status: 404 });
    }

    // Verify the order belongs to this user
    if (order.affiliate_user_id !== user.id) {
      logSecurityEvent({ ...logContext, userId: user.id }, `Unauthorized access attempt to order: ${orderId}`, 'warn');
      return errorResponse('Unauthorized access to order', { status: 403 });
    }

    // Check order status
    if (order.status !== "pending_payment") {
      return errorResponse('Order is not pending payment', { status: 400 });
    }

    // Get user profile with wallet balance
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("wallet_balance, name, email")
      .eq("user_id", user.id)
      .single();

    if (profileError || !profile) {
      return errorResponse('Profile not found', { status: 404 });
    }

    // Get minimum wallet balance setting
    const { data: minBalanceSetting } = await supabaseAdmin
      .from("platform_settings")
      .select("value")
      .eq("key", "minimum_wallet_balance_for_payment")
      .single();

    const minimumBalance = parseFloat(minBalanceSetting?.value || "0");
    const orderAmount = order.base_price * order.quantity;
    const walletBalance = profile.wallet_balance || 0;

    // Check minimum balance requirement
    if (walletBalance < minimumBalance) {
      return new Response(
        JSON.stringify({ 
          error: `Minimum wallet balance of $${minimumBalance.toFixed(2)} required to use wallet payment`,
          minimumRequired: minimumBalance,
          currentBalance: walletBalance
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Check sufficient balance for order
    if (walletBalance < orderAmount) {
      return new Response(
        JSON.stringify({ 
          error: `Insufficient balance. Required: $${orderAmount.toFixed(2)}, Available: $${walletBalance.toFixed(2)}`,
          required: orderAmount,
          available: walletBalance
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Deduct from wallet balance using admin client
    const newBalance = walletBalance - orderAmount;
    const { error: updateError } = await supabaseAdmin
      .from("profiles")
      .update({ wallet_balance: newBalance })
      .eq("user_id", user.id);

    if (updateError) {
      console.error("Error updating wallet balance:", updateError);
      return errorResponse('Failed to update wallet balance', { status: 500 });
    }

    // Record the wallet transaction
    const { error: txError } = await supabaseAdmin
      .from("wallet_transactions")
      .insert({
        user_id: user.id,
        amount: -orderAmount,
        type: "payment",
        description: `Payment for order ${order.order_number}`,
        order_id: orderId,
      });

    if (txError) {
      console.error("Error recording transaction:", txError);
      // Rollback wallet balance
      await supabaseAdmin
        .from("profiles")
        .update({ wallet_balance: walletBalance })
        .eq("user_id", user.id);
      
      return errorResponse('Failed to record transaction', { status: 500 });
    }

    // Update order status
    const { error: orderUpdateError } = await supabaseAdmin
      .from("orders")
      .update({ 
        status: "paid_by_user",
        paid_at: new Date().toISOString()
      })
      .eq("id", orderId);

    if (orderUpdateError) {
      console.error("Error updating order:", orderUpdateError);
      // Rollback wallet balance and transaction
      await supabaseAdmin
        .from("profiles")
        .update({ wallet_balance: walletBalance })
        .eq("user_id", user.id);
      await supabaseAdmin
        .from("wallet_transactions")
        .delete()
        .eq("order_id", orderId)
        .eq("type", "payment");
      
      return errorResponse('Failed to update order status', { status: 500 });
    }

    logSecurityEvent({ ...logContext, userId: user.id, action: 'payment_completed' }, `Wallet payment completed: $${orderAmount.toFixed(2)}`, 'info');

    // Send email notification (non-blocking)
    const productName = order.storefront_products?.products?.name || "Product";
    try {
      await fetch(`${supabaseUrl}/functions/v1/send-notification-email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${supabaseServiceKey}`,
        },
        body: JSON.stringify({
          type: "payment_confirmed",
          userId: user.id,
          userName: profile.name || "User",
          userEmail: profile.email || user.email,
          orderNumber: order.order_number,
          productName: productName,
          amount: orderAmount,
          orderStatus: "paid_by_user",
          previousStatus: "pending_payment",
        }),
      });
    } catch (emailError) {
      console.log("Email notification failed:", emailError);
    }

    return successResponse({ 
      success: true,
      message: `Payment of $${orderAmount.toFixed(2)} successful`,
      newBalance: newBalance,
      orderNumber: order.order_number
    });

  } catch (error) {
    console.error("Error processing wallet payment:", error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logSecurityEvent(logContext, `Error: ${errorMessage}`, 'error');
    return errorResponse('Internal server error', { status: 500 });
  }
});
