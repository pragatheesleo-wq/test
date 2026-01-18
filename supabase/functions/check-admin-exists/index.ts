/**
 * Check Admin Exists - Public Endpoint
 * 
 * SECURITY:
 * - Rate limited (public endpoint protection)
 * - No sensitive data exposure
 * - Input validation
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
} from '../_shared/security.ts';

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const functionName = 'check-admin-exists';
  const clientIp = getClientIp(req);

  // SECURITY: Rate limit this public endpoint
  const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.public);
  if (!rateLimitResult.allowed) {
    logSecurityEvent(
      { functionName, ip: clientIp, action: 'rate_limit_exceeded' },
      'Rate limit exceeded for admin existence check',
      'warn'
    );
    return rateLimitResponse(rateLimitResult);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    
    // SECURITY: Verify environment is configured
    if (!supabaseUrl || !supabaseServiceKey) {
      return errorResponse('Service unavailable', {
        status: 503,
        internalMessage: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY',
      });
    }
    
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Check if any admin exists in user_roles table
    const { data: adminRoles, error } = await supabase
      .from('user_roles')
      .select('id')
      .eq('role', 'admin')
      .limit(1);

    if (error) {
      console.error('Error checking admin exists:', error);
      // SECURITY: Don't expose internal error details
      return errorResponse('Unable to check admin status', { status: 500 });
    }

    const adminExists = adminRoles && adminRoles.length > 0;

    logSecurityEvent(
      { functionName, ip: clientIp, action: 'admin_check' },
      `Admin exists: ${adminExists}`,
      'info'
    );

    return successResponse({ adminExists });
  } catch (error: unknown) {
    console.error('Error in check-admin-exists:', error);
    // SECURITY: Generic error message to prevent information leakage
    return errorResponse('An error occurred', { status: 500 });
  }
});
