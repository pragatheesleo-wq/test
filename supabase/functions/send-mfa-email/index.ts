import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
import { Resend } from "https://esm.sh/resend@2.0.0";
import {
  corsHeaders,
  corsPreflightResponse,
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
  getClientIp,
  isValidUUID,
  isValidEmail,
  sanitizeString,
  errorResponse,
  successResponse,
  logSecurityEvent,
  parseJsonBody,
} from "../_shared/security.ts";

const resend = new Resend(Deno.env.get("RESEND_API_KEY"));

interface SendMFAEmailRequest {
  userId: string;
  email: string;
}

interface VerifyMFACodeRequest {
  userId: string;
  code: string;
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return corsPreflightResponse();
  }

  const clientIp = getClientIp(req);
  const logContext = { functionName: 'send-mfa-email', ip: clientIp };

  try {
    // Rate limit by IP for MFA endpoints (stricter limits)
    const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.mfa);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(logContext, 'Rate limit exceeded for MFA request', 'warn');
      return rateLimitResponse(rateLimitResult);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const url = new URL(req.url);
    const action = url.pathname.split('/').pop();

    if (action === 'send') {
      const { data: body, error: parseError } = await parseJsonBody<SendMFAEmailRequest>(req);
      
      if (parseError || !body) {
        return errorResponse(parseError || 'Invalid request body', { status: 400 });
      }

      const { userId, email } = body;

      // Validate userId is a valid UUID
      if (!userId || !isValidUUID(userId)) {
        return errorResponse('Invalid user ID format', { status: 400 });
      }

      // Validate email format
      if (!email || !isValidEmail(email)) {
        return errorResponse('Invalid email format', { status: 400 });
      }

      // Additional rate limit by userId to prevent targeting specific users
      const userRateLimitResult = checkRateLimit(`user:${userId}`, RATE_LIMITS.mfa);
      if (!userRateLimitResult.allowed) {
        logSecurityEvent({ ...logContext, userId }, 'Rate limit exceeded for user MFA request', 'warn');
        return rateLimitResponse(userRateLimitResult);
      }

      // Generate a 6-digit code
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

      // Delete any existing codes for this user
      await supabase
        .from('email_mfa_codes')
        .delete()
        .eq('user_id', userId);

      // Insert new code
      const { error: insertError } = await supabase
        .from('email_mfa_codes')
        .insert({
          user_id: userId,
          email: email,
          code: code,
          expires_at: expiresAt.toISOString(),
        });

      if (insertError) {
        console.error("Error inserting MFA code:", insertError);
        return errorResponse('Failed to create verification code', { status: 500 });
      }

      // Get platform settings
      const { data: platformSettings } = await supabase
        .from('platform_settings')
        .select('key, value')
        .in('key', ['site_name', 'sender_email']);

      const settingsMap: Record<string, string> = {};
      platformSettings?.forEach((s: { key: string; value: string }) => {
        settingsMap[s.key] = s.value;
      });

      const platformName = settingsMap['site_name'] || 'Afflux';
      const senderEmail = settingsMap['sender_email'] || 'onboarding@resend.dev';

      // Send email with Resend
      const emailResponse = await resend.emails.send({
        from: `${platformName} <${senderEmail}>`,
        to: [email],
        subject: `Your ${platformName} Verification Code`,
        html: `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f5f5f5; margin: 0; padding: 20px;">
            <div style="max-width: 480px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.1);">
              <div style="background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); padding: 32px; text-align: center;">
                <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 600;">${platformName}</h1>
              </div>
              <div style="padding: 32px;">
                <h2 style="color: #1f2937; margin: 0 0 16px 0; font-size: 20px; font-weight: 600;">Two-Factor Authentication</h2>
                <p style="color: #6b7280; margin: 0 0 24px 0; font-size: 15px; line-height: 1.6;">
                  Use the following code to verify your identity. This code will expire in 10 minutes.
                </p>
                <div style="background-color: #f3f4f6; border-radius: 8px; padding: 24px; text-align: center; margin-bottom: 24px;">
                  <span style="font-family: monospace; font-size: 36px; font-weight: 700; letter-spacing: 8px; color: #1f2937;">${code}</span>
                </div>
                <p style="color: #9ca3af; margin: 0; font-size: 13px; line-height: 1.5;">
                  If you didn't request this code, you can safely ignore this email. Someone may have typed your email address by mistake.
                </p>
              </div>
              <div style="background-color: #f9fafb; padding: 20px; text-align: center; border-top: 1px solid #e5e7eb;">
                <p style="color: #9ca3af; margin: 0; font-size: 12px;">
                  This is an automated message from ${platformName}. Please do not reply.
                </p>
              </div>
            </div>
          </body>
          </html>
        `,
      });

      logSecurityEvent({ ...logContext, userId, action: 'mfa_code_sent' }, 'MFA code sent successfully', 'info');

      return successResponse({ success: true, message: "Verification code sent" });
    }

    if (action === 'verify') {
      const { data: body, error: parseError } = await parseJsonBody<VerifyMFACodeRequest>(req);
      
      if (parseError || !body) {
        return errorResponse(parseError || 'Invalid request body', { status: 400 });
      }

      const { userId, code } = body;

      // Validate userId is a valid UUID
      if (!userId || !isValidUUID(userId)) {
        return errorResponse('Invalid user ID format', { status: 400 });
      }

      // Validate code format (6 digits)
      const sanitizedCode = sanitizeString(code, 6);
      if (!sanitizedCode || !/^\d{6}$/.test(sanitizedCode)) {
        return errorResponse('Invalid verification code format', { status: 400 });
      }

      // Get the code record
      const { data: codeRecord, error: fetchError } = await supabase
        .from('email_mfa_codes')
        .select('*')
        .eq('user_id', userId)
        .eq('is_used', false)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (fetchError || !codeRecord) {
        return errorResponse('No valid verification code found. Please request a new code.', { status: 400 });
      }

      // Check max attempts
      if (codeRecord.attempts >= codeRecord.max_attempts) {
        // Mark as used to prevent further attempts
        await supabase
          .from('email_mfa_codes')
          .update({ is_used: true })
          .eq('id', codeRecord.id);

        logSecurityEvent({ ...logContext, userId, action: 'mfa_max_attempts' }, 'Max MFA attempts exceeded', 'warn');
        return errorResponse('Too many attempts. Please request a new code.', { status: 400 });
      }

      // Increment attempts
      await supabase
        .from('email_mfa_codes')
        .update({ attempts: codeRecord.attempts + 1 })
        .eq('id', codeRecord.id);

      // Verify the code
      if (codeRecord.code !== sanitizedCode) {
        const remainingAttempts = codeRecord.max_attempts - codeRecord.attempts - 1;
        logSecurityEvent({ ...logContext, userId, action: 'mfa_invalid_code' }, 'Invalid MFA code entered', 'warn');
        return errorResponse(`Invalid code. ${remainingAttempts} attempt${remainingAttempts !== 1 ? 's' : ''} remaining.`, { status: 400 });
      }

      // Mark code as used
      await supabase
        .from('email_mfa_codes')
        .update({ is_used: true })
        .eq('id', codeRecord.id);

      logSecurityEvent({ ...logContext, userId, action: 'mfa_verified' }, 'MFA code verified successfully', 'info');

      return successResponse({ success: true, message: "Code verified successfully" });
    }

    return errorResponse('Invalid action', { status: 400 });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error("Error in send-mfa-email function:", errorMessage);
    logSecurityEvent(logContext, `Error: ${errorMessage}`, 'error');
    return errorResponse('An unexpected error occurred', { status: 500 });
  }
};

serve(handler);
