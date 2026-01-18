/**
 * Create First Admin - Bootstrap Endpoint
 * 
 * SECURITY:
 * - Rate limited (prevent brute force)
 * - Strict input validation
 * - One-time use only (checks for existing admin)
 * - Password strength validation
 * - No sensitive data in responses
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  corsHeaders,
  corsPreflightResponse,
  errorResponse,
  successResponse,
  checkRateLimit,
  rateLimitResponse,
  getClientIp,
  RATE_LIMITS,
  logSecurityEvent,
  parseJsonBody,
  sanitizeString,
  isValidEmail,
  isStrongPassword,
  isValidString,
} from '../_shared/security.ts';

interface CreateAdminRequest {
  email?: string;
  password?: string;
  name?: string;
}

// Allowed fields to prevent mass assignment
const ALLOWED_FIELDS = ['email', 'password', 'name'];

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const functionName = 'create-first-admin';
  const clientIp = getClientIp(req);

  // SECURITY: Strict rate limiting for bootstrap endpoint
  const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.auth);
  if (!rateLimitResult.allowed) {
    logSecurityEvent(
      { functionName, ip: clientIp, action: 'rate_limit_exceeded' },
      'Rate limit exceeded for admin creation attempt',
      'warn'
    );
    return rateLimitResponse(rateLimitResult);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    
    if (!supabaseUrl || !supabaseServiceKey) {
      return errorResponse('Service unavailable', { status: 503 });
    }
    
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // SECURITY: Check if admin already exists FIRST (before parsing body)
    const { data: existingAdmins, error: checkError } = await supabase
      .from('user_roles')
      .select('id')
      .eq('role', 'admin')
      .limit(1);

    if (checkError) {
      console.error('Error checking existing admins:', checkError);
      return errorResponse('Unable to verify admin status', { status: 500 });
    }

    if (existingAdmins && existingAdmins.length > 0) {
      logSecurityEvent(
        { functionName, ip: clientIp, action: 'bootstrap_blocked' },
        'Admin already exists, bootstrap attempt blocked',
        'warn'
      );
      return errorResponse('Admin already exists. Bootstrap is disabled.', { status: 403 });
    }

    // SECURITY: Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<CreateAdminRequest>(req);
    
    if (parseError) {
      return errorResponse(parseError, { status: 400 });
    }

    // SECURITY: Extract only allowed fields
    const email = sanitizeString(body?.email, 254).toLowerCase();
    const password = body?.password; // Don't sanitize password (may contain special chars)
    const name = sanitizeString(body?.name, 100);

    // SECURITY: Validate all required fields
    if (!email || !isValidEmail(email)) {
      return errorResponse('Valid email is required', { status: 400 });
    }

    if (!password) {
      return errorResponse('Password is required', { status: 400 });
    }

    // SECURITY: Enforce password strength
    const passwordCheck = isStrongPassword(password);
    if (!passwordCheck.valid) {
      return errorResponse(passwordCheck.message || 'Password too weak', { status: 400 });
    }

    if (!name || !isValidString(name, { minLength: 1, maxLength: 100 })) {
      return errorResponse('Name is required (1-100 characters)', { status: 400 });
    }

    console.log('Creating first admin user:', email.replace(/(.{2}).*@/, '$1***@'));

    let userId: string;

    // Try to create the user with admin auth
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name }
    });

    if (authError) {
      // If user already exists, try to get their ID and promote them
      if (authError.code === 'email_exists') {
        logSecurityEvent(
          { functionName, ip: clientIp, action: 'promote_existing' },
          'User exists in auth, attempting to promote to admin',
          'info'
        );
        
        // List users to find by email
        const { data: listData, error: listError } = await supabase.auth.admin.listUsers();
        
        if (listError) {
          console.error('Error listing users:', listError);
          return errorResponse('Unable to locate user', { status: 500 });
        }
        
        const existingUser = listData.users.find(u => u.email?.toLowerCase() === email);
        if (!existingUser) {
          return errorResponse('Could not find existing user', { status: 404 });
        }
        
        userId = existingUser.id;
        
        // Update the password for the existing user
        const { error: updateError } = await supabase.auth.admin.updateUserById(userId, {
          password,
          email_confirm: true,
          user_metadata: { name }
        });
        
        if (updateError) {
          console.error('Error updating user:', updateError);
          // SECURITY: Check for weak password error
          if (updateError.message?.includes('weak') || (updateError as any).code === 'weak_password') {
            return errorResponse('Password is too weak. Please choose a stronger password.', { status: 422 });
          }
          return errorResponse('Failed to update user', { status: 500 });
        }
      } else {
        console.error('Error creating user:', authError);
        // SECURITY: Don't expose specific auth error details
        return errorResponse('Failed to create user', { status: 500 });
      }
    } else {
      if (!authData.user) {
        return errorResponse('User creation failed', { status: 500 });
      }
      userId = authData.user.id;
    }

    // Check if profile exists, create if not
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id')
      .eq('user_id', userId)
      .single();

    if (!existingProfile) {
      const { error: insertProfileError } = await supabase
        .from('profiles')
        .insert({ user_id: userId, email, name, user_status: 'approved' });
      
      if (insertProfileError) {
        console.error('Error creating profile:', insertProfileError);
        return errorResponse('Failed to create user profile', { status: 500 });
      }
    } else {
      // Update existing profile status to approved
      const { error: profileError } = await supabase
        .from('profiles')
        .update({ user_status: 'approved', name })
        .eq('user_id', userId);

      if (profileError) {
        console.error('Error updating profile status:', profileError);
        return errorResponse('Failed to update user profile', { status: 500 });
      }
    }

    // Check if role exists, upsert it
    const { data: existingRole } = await supabase
      .from('user_roles')
      .select('id')
      .eq('user_id', userId)
      .single();

    if (!existingRole) {
      const { error: insertRoleError } = await supabase
        .from('user_roles')
        .insert({ user_id: userId, role: 'admin' });
      
      if (insertRoleError) {
        console.error('Error creating admin role:', insertRoleError);
        return errorResponse('Failed to assign admin role', { status: 500 });
      }
    } else {
      // Update existing role to admin
      const { error: roleError } = await supabase
        .from('user_roles')
        .update({ role: 'admin' })
        .eq('user_id', userId);

      if (roleError) {
        console.error('Error updating role to admin:', roleError);
        return errorResponse('Failed to update user role', { status: 500 });
      }
    }

    logSecurityEvent(
      { functionName, ip: clientIp, userId, action: 'admin_created' },
      'First admin created successfully',
      'info'
    );

    // SECURITY: Don't expose userId in response
    return successResponse({ 
      success: true, 
      message: 'First admin created successfully'
    });
  } catch (error: unknown) {
    console.error('Error in create-first-admin:', error);
    return errorResponse('An unexpected error occurred', { status: 500 });
  }
});
