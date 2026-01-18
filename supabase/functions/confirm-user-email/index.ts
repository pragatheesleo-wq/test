import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  corsHeaders,
  corsPreflightResponse,
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
  getClientIp,
  isValidEmail,
  errorResponse,
  successResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyAuth,
  isAdmin,
} from "../_shared/security.ts";

type ConfirmUserEmailBody = {
  email?: string;
};

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return corsPreflightResponse();
  }

  const clientIp = getClientIp(req);
  const logContext = { functionName: 'confirm-user-email', ip: clientIp };

  try {
    // Rate limit by IP for admin endpoints
    const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.admin);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(logContext, 'Rate limit exceeded for email confirmation', 'warn');
      return rateLimitResponse(rateLimitResult);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    // Verify admin authentication
    const authResult = await verifyAuth(req, supabaseUrl, supabaseAnonKey);
    if (authResult.error) {
      logSecurityEvent(logContext, `Auth failed: ${authResult.error}`, 'warn');
      return errorResponse('Unauthorized', { status: 401 });
    }

    const authenticatedUserId = authResult.user!.id;
    
    const supabaseClient = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // Verify user is an admin
    const userIsAdmin = await isAdmin(supabaseClient, authenticatedUserId);
    if (!userIsAdmin) {
      logSecurityEvent({ ...logContext, userId: authenticatedUserId }, 'Non-admin attempted to confirm user email', 'warn');
      return errorResponse('Forbidden: Admin access required', { status: 403 });
    }

    // Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<ConfirmUserEmailBody>(req);
    
    if (parseError) {
      return errorResponse(parseError, { status: 400 });
    }

    const email = body?.email;

    if (!email || !isValidEmail(email)) {
      return errorResponse('Valid email is required', { status: 400 });
    }

    logSecurityEvent({ ...logContext, userId: authenticatedUserId, action: 'confirm_user_email' }, `Admin confirming email: ${email}`, 'info');

    // Find user by email
    const { data: listData, error: listError } = await supabaseClient.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });

    if (listError) {
      console.error("listUsers error:", listError);
      return errorResponse('Failed to lookup user', { status: 500 });
    }

    const target = listData?.users?.find(
      (u) => (u.email ?? "").toLowerCase() === email.toLowerCase()
    );

    if (!target) {
      return errorResponse('User not found', { status: 404 });
    }

    // Mark email as confirmed (idempotent)
    const { error: updateError } = await supabaseClient.auth.admin.updateUserById(target.id, {
      email_confirm: true,
    });

    if (updateError) {
      console.error("updateUserById error:", updateError);
      return errorResponse('Failed to confirm user email', { status: 500 });
    }

    logSecurityEvent({ ...logContext, userId: authenticatedUserId, action: 'email_confirmed' }, `Email confirmed for user: ${target.id}`, 'info');

    return successResponse({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("confirm-user-email error:", message);
    logSecurityEvent(logContext, `Error: ${message}`, 'error');
    return errorResponse('An unexpected error occurred', { status: 500 });
  }
});
