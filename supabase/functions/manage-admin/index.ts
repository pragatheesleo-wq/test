/**
 * Manage Admin (Promote/Demote) - Admin Protected Endpoint
 * 
 * SECURITY:
 * - Authentication required
 * - Admin role verification
 * - Rate limited
 * - Input validation
 * - Prevent self-demotion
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
  isValidEmail,
  sanitizeString,
  verifyAuth,
  isAdmin,
} from '../_shared/security.ts';

interface ManageAdminRequest {
  email?: string;
  action?: 'promote' | 'demote';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const functionName = 'manage-admin';
  const clientIp = getClientIp(req);

  // SECURITY: Rate limit admin endpoint
  const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.admin);
  if (!rateLimitResult.allowed) {
    logSecurityEvent(
      { functionName, ip: clientIp, action: 'rate_limit_exceeded' },
      'Rate limit exceeded for admin management',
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
        'Non-admin attempted to manage admin roles',
        'warn'
      );
      return errorResponse('Admin access required', { status: 403 });
    }

    // SECURITY: Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<ManageAdminRequest>(req);
    if (parseError) {
      return errorResponse(parseError, { status: 400 });
    }

    // SECURITY: Validate email
    const email = sanitizeString(body?.email, 254).toLowerCase();
    if (!email || !isValidEmail(email)) {
      return errorResponse('Valid email is required', { status: 400 });
    }

    // SECURITY: Validate action
    const action = body?.action;
    if (!action || !['promote', 'demote'].includes(action)) {
      return errorResponse("Invalid action. Use 'promote' or 'demote'", { status: 400 });
    }

    // Get the user profile by email
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('user_id, name')
      .eq('email', email)
      .maybeSingle();

    if (profileError || !profile) {
      return errorResponse('User not found', { status: 404 });
    }

    // SECURITY: Prevent self-demotion
    if (action === 'demote' && profile.user_id === authResult.user.id) {
      logSecurityEvent(
        { functionName, ip: clientIp, userId: authResult.user.id, action: 'self_demote_attempt' },
        'Admin attempted to demote themselves',
        'warn'
      );
      return errorResponse('Cannot demote yourself', { status: 400 });
    }

    const newRole = action === 'promote' ? 'admin' : 'user';

    // Update user role
    const { error: updateError } = await supabaseAdmin
      .from('user_roles')
      .update({ role: newRole })
      .eq('user_id', profile.user_id);

    if (updateError) {
      console.error('Failed to update role:', updateError);
      return errorResponse('Failed to update role', { status: 500 });
    }

    // Create audit log entry
    try {
      await supabaseAdmin.from('audit_logs').insert({
        admin_id: authResult.user.id,
        user_id: profile.user_id,
        action_type: action === 'promote' ? 'promote_to_admin' : 'demote_to_user',
        entity_type: 'user_role',
        entity_id: profile.user_id,
        old_value: { role: action === 'promote' ? 'user' : 'admin' },
        new_value: { role: newRole },
        metadata: { target_email: email.replace(/(.{2}).*@/, '$1***@') }
      });
    } catch (auditError) {
      console.error('Failed to create audit log:', auditError);
    }

    const actionVerb = action === 'promote' ? 'promoted to admin' : 'demoted to user';
    
    logSecurityEvent(
      { functionName, ip: clientIp, userId: authResult.user.id, action: `user_${action}d` },
      `User ${profile.user_id.substring(0, 8)}*** ${actionVerb}`,
      'info'
    );

    return successResponse({ 
      success: true, 
      message: `${sanitizeString(profile.name, 50)} has been ${actionVerb}` 
    });
  } catch (error) {
    console.error('Unexpected error:', error);
    return errorResponse('An unexpected error occurred', { status: 500 });
  }
});
