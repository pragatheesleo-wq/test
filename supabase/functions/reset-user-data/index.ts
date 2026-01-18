import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface ResetOptions {
  orders?: boolean;
  walletTransactions?: boolean;
  storefrontProducts?: boolean;
  proofOfWork?: boolean;
  payoutRequests?: boolean;
  cryptoPayments?: boolean;
  kycSubmissions?: boolean;
  chatMessages?: boolean;
  notifications?: boolean;
  resetProfile?: boolean;
}

Deno.serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Verify the request is authenticated
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Missing authorization header" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Create a client with the user's JWT to verify they're an admin
    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_ANON_KEY") ?? "",
      {
        global: {
          headers: { Authorization: authHeader },
        },
      }
    );

    // Get the calling user
    const { data: { user: callingUser }, error: userError } = await supabaseClient.auth.getUser();
    if (userError || !callingUser) {
      console.error("Auth error:", userError);
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Verify the calling user is an admin
    const { data: isAdmin, error: roleError } = await supabaseClient.rpc("has_role", {
      _user_id: callingUser.id,
      _role: "admin",
    });

    if (roleError || !isAdmin) {
      console.error("Role check error:", roleError);
      return new Response(
        JSON.stringify({ error: "Only admins can reset user data" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Get the user ID and options from the request body
    const { userId, options } = await req.json() as { userId: string; options?: ResetOptions };
    if (!userId) {
      return new Response(
        JSON.stringify({ error: "Missing userId in request body" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Prevent self-reset
    if (userId === callingUser.id) {
      return new Response(
        JSON.stringify({ error: "Cannot reset your own account data" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Default: reset everything if no options provided
    const resetOptions: ResetOptions = options || {
      orders: true,
      walletTransactions: true,
      storefrontProducts: true,
      proofOfWork: true,
      payoutRequests: true,
      cryptoPayments: true,
      kycSubmissions: true,
      chatMessages: true,
      notifications: true,
      resetProfile: true,
    };

    // Create admin client with service role
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    // Get current profile data for audit log
    const { data: currentProfile } = await supabaseAdmin
      .from("profiles")
      .select("wallet_balance, user_level")
      .eq("user_id", userId)
      .single();

    // Track deleted counts for response
    const deletedCounts: Record<string, number> = {
      orders: 0,
      wallet_transactions: 0,
      storefront_products: 0,
      proof_of_work: 0,
      payout_requests: 0,
      crypto_payments: 0,
      kyc_submissions: 0,
      chat_messages: 0,
      user_notifications: 0,
    };

    // 1. Delete orders if selected
    if (resetOptions.orders) {
      const { data: deletedOrders, error: ordersError } = await supabaseAdmin
        .from("orders")
        .delete()
        .eq("affiliate_user_id", userId)
        .select("id");
      
      if (ordersError) {
        console.error("Error deleting orders:", ordersError);
      } else {
        deletedCounts.orders = deletedOrders?.length || 0;
      }
    }

    // 2. Delete wallet transactions if selected
    if (resetOptions.walletTransactions) {
      const { data: deletedTransactions, error: transactionsError } = await supabaseAdmin
        .from("wallet_transactions")
        .delete()
        .eq("user_id", userId)
        .select("id");
      
      if (transactionsError) {
        console.error("Error deleting wallet transactions:", transactionsError);
      } else {
        deletedCounts.wallet_transactions = deletedTransactions?.length || 0;
      }
    }

    // 3. Delete storefront products if selected
    if (resetOptions.storefrontProducts) {
      const { data: deletedProducts, error: productsError } = await supabaseAdmin
        .from("storefront_products")
        .delete()
        .eq("user_id", userId)
        .select("id");
      
      if (productsError) {
        console.error("Error deleting storefront products:", productsError);
      } else {
        deletedCounts.storefront_products = deletedProducts?.length || 0;
      }
    }

    // 4. Delete proof of work submissions if selected
    if (resetOptions.proofOfWork) {
      const { data: deletedProofs, error: proofsError } = await supabaseAdmin
        .from("proof_of_work")
        .delete()
        .eq("user_id", userId)
        .select("id");
      
      if (proofsError) {
        console.error("Error deleting proof of work:", proofsError);
      } else {
        deletedCounts.proof_of_work = deletedProofs?.length || 0;
      }
    }

    // 5. Delete payout requests if selected
    if (resetOptions.payoutRequests) {
      const { data: deletedPayouts, error: payoutsError } = await supabaseAdmin
        .from("payout_requests")
        .delete()
        .eq("user_id", userId)
        .select("id");
      
      if (payoutsError) {
        console.error("Error deleting payout requests:", payoutsError);
      } else {
        deletedCounts.payout_requests = deletedPayouts?.length || 0;
      }
    }

    // 6. Delete crypto payments if selected
    if (resetOptions.cryptoPayments) {
      const { data: deletedCrypto, error: cryptoError } = await supabaseAdmin
        .from("crypto_payments")
        .delete()
        .eq("user_id", userId)
        .select("id");
      
      if (cryptoError) {
        console.error("Error deleting crypto payments:", cryptoError);
      } else {
        deletedCounts.crypto_payments = deletedCrypto?.length || 0;
      }
    }

    // 7. Delete KYC submissions if selected
    if (resetOptions.kycSubmissions) {
      const { data: deletedKyc, error: kycError } = await supabaseAdmin
        .from("kyc_submissions")
        .delete()
        .eq("user_id", userId)
        .select("id");
      
      if (kycError) {
        console.error("Error deleting KYC submissions:", kycError);
      } else {
        deletedCounts.kyc_submissions = deletedKyc?.length || 0;
      }
    }

    // 8. Delete chat messages if selected
    if (resetOptions.chatMessages) {
      const { data: deletedChats, error: chatsError } = await supabaseAdmin
        .from("chat_messages")
        .delete()
        .eq("user_id", userId)
        .select("id");
      
      if (chatsError) {
        console.error("Error deleting chat messages:", chatsError);
      } else {
        deletedCounts.chat_messages = deletedChats?.length || 0;
      }
    }

    // 9. Delete user notifications if selected
    if (resetOptions.notifications) {
      const { data: deletedNotifications, error: notificationsError } = await supabaseAdmin
        .from("user_notifications")
        .delete()
        .eq("user_id", userId)
        .select("id");
      
      if (notificationsError) {
        console.error("Error deleting notifications:", notificationsError);
      } else {
        deletedCounts.user_notifications = deletedNotifications?.length || 0;
      }
    }

    // 10. Reset profile to default values if selected
    if (resetOptions.resetProfile) {
      const { error: profileError } = await supabaseAdmin
        .from("profiles")
        .update({
          wallet_balance: 0,
          user_level: "bronze",
          commission_override: null,
          storefront_name: null,
          storefront_slug: null,
          storefront_banner: null,
        })
        .eq("user_id", userId);

      if (profileError) {
        console.error("Error resetting profile:", profileError);
        return new Response(
          JSON.stringify({ error: "Failed to reset profile" }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // Create audit log for the reset
    await supabaseAdmin.rpc("create_audit_log", {
      _action_type: "user_data_reset",
      _entity_type: "profile",
      _entity_id: userId,
      _user_id: userId,
      _admin_id: callingUser.id,
      _old_value: currentProfile,
      _new_value: resetOptions.resetProfile ? { wallet_balance: 0, user_level: "bronze" } : null,
      _reason: "Selective user data reset by admin",
      _metadata: { deleted_counts: deletedCounts, reset_options: resetOptions },
    });

    console.log(`User data reset successfully for ${userId}:`, deletedCounts);

    return new Response(
      JSON.stringify({
        success: true,
        message: "User data has been reset successfully",
        deleted_counts: deletedCounts,
        reset_options: resetOptions,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: unknown) {
    console.error("Error in reset-user-data function:", error);
    const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred";
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
