/**
 * Delete User - Admin Protected Endpoint
 * 
 * SECURITY:
 * - Authentication required
 * - Admin role verification
 * - Rate limited
 * - Input validation
 * - Prevent self-deletion
 * - Audit logging
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  corsPreflightResponse,
  errorResponse,
  successResponse,
  checkRateLimit,
  rateLimitResponse,
  getClientIp,
  RATE_LIMITS,
  logSecurityEvent,
  parseJsonBody,
  isValidUUID,
  verifyAuth,
  isAdmin,
} from '../_shared/security.ts';

interface DeleteUserRequest {
  userId?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const functionName = 'delete-user';
  const clientIp = getClientIp(req);

  // SECURITY: Rate limit admin endpoint
  const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.admin);
  if (!rateLimitResult.allowed) {
    logSecurityEvent(
      { functionName, ip: clientIp, action: 'rate_limit_exceeded' },
      'Rate limit exceeded for user deletion',
      'warn'
    );
    return rateLimitResponse(rateLimitResult);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // SECURITY: Verify authentication
    const authResult = await verifyAuth(req, supabaseUrl, supabaseAnonKey);
    if (!authResult.user) {
      return errorResponse(authResult.error || 'Unauthorized', { status: 401 });
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    // SECURITY: Verify caller is admin
    if (!await isAdmin(supabaseAdmin, authResult.user.id)) {
      logSecurityEvent(
        { functionName, ip: clientIp, userId: authResult.user.id, action: 'unauthorized_admin_attempt' },
        'Non-admin attempted to delete user',
        'warn'
      );
      return errorResponse('Only admins can delete users', { status: 403 });
    }

    // SECURITY: Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<DeleteUserRequest>(req);
    if (parseError) {
      return errorResponse(parseError, { status: 400 });
    }

    const { userId } = body || {};

    // SECURITY: Validate userId format
    if (!userId || !isValidUUID(userId)) {
      return errorResponse('Valid user ID is required', { status: 400 });
    }

    // SECURITY: Prevent self-deletion
    if (userId === authResult.user.id) {
      logSecurityEvent(
        { functionName, ip: clientIp, userId: authResult.user.id, action: 'self_delete_attempt' },
        'Admin attempted to delete own account',
        'warn'
      );
      return errorResponse('Cannot delete your own account', { status: 400 });
    }

    // Delete user role first
    await supabaseAdmin
      .from('user_roles')
      .delete()
      .eq('user_id', userId);

    // Delete profile
    await supabaseAdmin
      .from('profiles')
      .delete()
      .eq('user_id', userId);

    // Broadcast force logout event
    await supabaseAdmin
      .from('force_logout_events')
      .insert({
        user_id: userId,
        reason: 'account_deleted',
        triggered_by: authResult.user.id,
      });

    // Small delay to allow realtime to propagate
    await new Promise(resolve => setTimeout(resolve, 500));

    // Delete the user from auth.users
    const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(userId);

    if (deleteError) {
      console.error('Error deleting auth user:', deleteError);
      return errorResponse('Failed to delete user', { status: 500 });
    }

    // Log the action
    await supabaseAdmin.rpc('create_audit_log', {
      _action_type: 'user_deleted',
      _entity_type: 'user',
      _entity_id: userId,
      _user_id: userId,
      _admin_id: authResult.user.id,
      _reason: 'User permanently deleted by admin',
    });

    logSecurityEvent(
      { functionName, ip: clientIp, userId: authResult.user.id, action: 'user_deleted' },
      `User ${userId.substring(0, 8)}*** permanently deleted`,
      'info'
    );

    return successResponse({ success: true, message: 'User permanently deleted' });
  } catch (error) {
    console.error('Unexpected error:', error);
    return errorResponse('Internal server error', { status: 500 });
  }
});
