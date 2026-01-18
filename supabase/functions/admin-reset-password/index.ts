/**
 * Admin Reset Password - Admin Protected Endpoint
 * 
 * SECURITY:
 * - Authentication required
 * - Admin role verification
 * - Rate limited
 * - Input validation
 * - Password strength validation
 * - Audit logging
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
  isValidUUID,
  isStrongPassword,
  escapeHtml,
  verifyAuth,
  isAdmin,
} from '../_shared/security.ts';

interface ResetPasswordRequest {
  userId?: string;
  newPassword?: string;
  sendResetEmail?: boolean;
  emailNewPassword?: boolean;
}

const ALLOWED_FIELDS = ['userId', 'newPassword', 'sendResetEmail', 'emailNewPassword'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const functionName = 'admin-reset-password';
  const clientIp = getClientIp(req);

  // SECURITY: Rate limit admin endpoint
  const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.admin);
  if (!rateLimitResult.allowed) {
    logSecurityEvent(
      { functionName, ip: clientIp, action: 'rate_limit_exceeded' },
      'Rate limit exceeded for admin password reset',
      'warn'
    );
    return rateLimitResponse(rateLimitResult);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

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
        'Non-admin attempted to reset password',
        'warn'
      );
      return errorResponse('Only admins can reset passwords', { status: 403 });
    }

    // SECURITY: Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<ResetPasswordRequest>(req);
    if (parseError) {
      return errorResponse(parseError, { status: 400 });
    }

    const { userId, newPassword, sendResetEmail, emailNewPassword } = body || {};

    // SECURITY: Validate userId format
    if (!userId || !isValidUUID(userId)) {
      return errorResponse('Valid user ID is required', { status: 400 });
    }

    // Get target user's email
    const { data: userData, error: userError } = await supabaseAdmin.auth.admin.getUserById(userId);
    if (userError || !userData.user) {
      return errorResponse('User not found', { status: 404 });
    }

    const userEmail = userData.user.email;

    if (sendResetEmail && userEmail) {
      // Generate password reset link
      const { data: resetData, error: resetError } = await supabaseAdmin.auth.admin.generateLink({
        type: 'recovery',
        email: userEmail,
      });

      if (resetError) {
        console.error('Reset link generation error:', resetError);
        return errorResponse('Failed to generate reset link', { status: 500 });
      }

      // Send the reset email using Resend
      const resendApiKey = Deno.env.get('RESEND_API_KEY');
      const { data: settingsData } = await supabaseAdmin
        .from('platform_settings')
        .select('key, value')
        .in('key', ['site_name', 'admin_email']);

      const settingsMap: Record<string, string> = {};
      settingsData?.forEach(s => { settingsMap[s.key] = s.value; });

      const siteName = escapeHtml(settingsMap.site_name) || 'Affiliate Platform';
      const resetLink = resetData.properties?.action_link;

      if (resendApiKey && resetLink) {
        const emailRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: `${siteName} <test@aicomputer.in>`,
            to: [userEmail],
            subject: `Password Reset Request - ${siteName}`,
            html: `
              <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
                <h2>Password Reset Request</h2>
                <p>An administrator has initiated a password reset for your account.</p>
                <p>Click the button below to set a new password:</p>
                <a href="${escapeHtml(resetLink)}" style="display: inline-block; background-color: #6366f1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 8px; margin: 20px 0;">Reset Password</a>
                <p style="color: #6b7280; font-size: 14px;">This link will expire in 24 hours.</p>
                <p style="color: #6b7280; font-size: 14px;">If you didn't request this, please ignore this email or contact support.</p>
              </div>
            `,
          }),
        });

        if (!emailRes.ok) {
          console.error('Email send error:', await emailRes.text());
        }
      }

      logSecurityEvent(
        { functionName, ip: clientIp, userId: authResult.user.id, action: 'password_reset_email_sent' },
        `Admin sent password reset email to user ${userId.substring(0, 8)}***`,
        'info'
      );

      return successResponse({ 
        success: true, 
        message: 'Password reset email sent successfully'
      });
    }

    if (newPassword) {
      // SECURITY: Validate password strength
      const passwordCheck = isStrongPassword(newPassword);
      if (!passwordCheck.valid) {
        return errorResponse(passwordCheck.message || 'Password too weak', { status: 400 });
      }

      // Update password directly
      const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        password: newPassword,
      });

      if (updateError) {
        console.error('Password update error:', updateError);
        
        if (updateError.message?.includes('weak') || (updateError as any).code === 'weak_password') {
          return errorResponse('Password is too weak or has been compromised. Please choose a stronger password.', { status: 422 });
        }
        
        return errorResponse('Failed to update password', { status: 500 });
      }

      // Send notification email
      const resendApiKey = Deno.env.get('RESEND_API_KEY');
      if (resendApiKey && userEmail) {
        const { data: settingsData } = await supabaseAdmin
          .from('platform_settings')
          .select('key, value')
          .in('key', ['site_name']);

        const settingsMap: Record<string, string> = {};
        settingsData?.forEach(s => { settingsMap[s.key] = s.value; });

        const siteName = escapeHtml(settingsMap.site_name) || 'Affiliate Platform';

        try {
          let emailHtml: string;
          let emailSubject: string;

          if (emailNewPassword) {
            // SECURITY WARNING: Sending passwords in email is not recommended
            // But keeping for backward compatibility - at least we're not logging it
            emailSubject = `Your New Password - ${siteName}`;
            emailHtml = `
              <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
                <h2>Your Password Has Been Reset</h2>
                <p>Hello,</p>
                <p>An administrator has set a new password for your account.</p>
                <div style="background-color: #f3f4f6; padding: 16px; border-radius: 8px; margin: 20px 0;">
                  <p style="margin: 0 0 8px 0; color: #374151;"><strong>Your new password:</strong></p>
                  <p style="margin: 0; font-family: monospace; font-size: 18px; color: #1f2937; background: #e5e7eb; padding: 12px; border-radius: 4px; letter-spacing: 1px;">${escapeHtml(newPassword)}</p>
                </div>
                <div style="background-color: #fef3c7; padding: 16px; border-radius: 8px; margin: 20px 0; border: 1px solid #f59e0b;">
                  <p style="margin: 0; color: #92400e;"><strong>⚠️ Security Recommendation:</strong></p>
                  <ul style="color: #92400e; margin-top: 8px; margin-bottom: 0;">
                    <li>Change this password after your first login</li>
                    <li>Enable two-factor authentication for added security</li>
                    <li>Never share your password with anyone</li>
                  </ul>
                </div>
                <p style="color: #6b7280; font-size: 14px;">If you did not request this change, please contact our support team immediately.</p>
              </div>
            `;
          } else {
            emailSubject = `Your Password Has Been Changed - ${siteName}`;
            emailHtml = `
              <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
                <h2>Password Changed</h2>
                <p>Hello,</p>
                <p>Your account password has been changed by an administrator.</p>
                <p>If you did not request this change, please contact support immediately.</p>
              </div>
            `;
          }

          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${resendApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: `${siteName} <test@aicomputer.in>`,
              to: [userEmail],
              subject: emailSubject,
              html: emailHtml,
            }),
          });
        } catch (emailError) {
          console.error('Error sending password email:', emailError);
        }
      }

      logSecurityEvent(
        { functionName, ip: clientIp, userId: authResult.user.id, action: 'password_updated' },
        `Admin updated password for user ${userId.substring(0, 8)}***`,
        'info'
      );

      return successResponse({ 
        success: true, 
        message: 'Password updated successfully' 
      });
    }

    return errorResponse('Either newPassword or sendResetEmail must be provided', { status: 400 });

  } catch (error: unknown) {
    console.error('Error in admin-reset-password:', error);
    return errorResponse('Internal server error', { status: 500 });
  }
});
