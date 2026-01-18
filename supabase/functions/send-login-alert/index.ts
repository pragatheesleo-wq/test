import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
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
  escapeHtml,
  errorResponse,
  successResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyAuth,
} from "../_shared/security.ts";

interface LoginAlertRequest {
  userId: string;
  email: string;
  userName: string;
  ipAddress: string;
  city?: string;
  region?: string;
  country?: string;
  isNewLocation: boolean;
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return corsPreflightResponse();
  }

  const clientIp = getClientIp(req);
  const logContext = { functionName: 'send-login-alert', ip: clientIp };

  try {
    // Rate limit by IP for email endpoints
    const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.email);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(logContext, 'Rate limit exceeded for login alert', 'warn');
      return rateLimitResponse(rateLimitResult);
    }

    // Verify authentication - this function should only be called by authenticated users or server-to-server
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    
    // Check if called with service role key (server-to-server) or user auth
    const authHeader = req.headers.get("authorization");
    let isServiceCall = false;
    
    if (authHeader?.includes(supabaseServiceKey)) {
      isServiceCall = true;
    } else {
      const authResult = await verifyAuth(req, supabaseUrl, supabaseAnonKey);
      if (authResult.error && !isServiceCall) {
        // Allow unauthenticated calls but with stricter rate limiting
        const strictRateLimitResult = checkRateLimit(`strict:${clientIp}`, { ...RATE_LIMITS.mfa, maxRequests: 5 });
        if (!strictRateLimitResult.allowed) {
          logSecurityEvent(logContext, 'Strict rate limit exceeded for unauthenticated login alert', 'warn');
          return rateLimitResponse(strictRateLimitResult);
        }
      }
    }

    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (!resendApiKey) {
      console.error("RESEND_API_KEY not configured");
      return errorResponse('Email service not configured', { status: 500 });
    }

    const resend = new Resend(resendApiKey);
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Get platform settings for branding
    const { data: settings } = await supabase
      .from("platform_settings")
      .select("key, value")
      .in("key", ["platform_name", "admin_email"]);

    const platformName = settings?.find((s) => s.key === "platform_name")?.value || "Afflux";

    // Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<LoginAlertRequest>(req);
    
    if (parseError || !body) {
      return errorResponse(parseError || 'Invalid request body', { status: 400 });
    }

    const { userId, email, userName, ipAddress, city, region, country, isNewLocation } = body;

    // Validate required fields
    if (!userId || !isValidUUID(userId)) {
      return errorResponse('Invalid user ID format', { status: 400 });
    }

    if (!email || !isValidEmail(email)) {
      return errorResponse('Invalid email format', { status: 400 });
    }

    // Sanitize all string inputs
    const sanitizedUserName = escapeHtml(sanitizeString(userName, 100)) || 'User';
    const sanitizedIpAddress = sanitizeString(ipAddress, 45) || 'Unknown';
    const sanitizedCity = escapeHtml(sanitizeString(city, 100));
    const sanitizedRegion = escapeHtml(sanitizeString(region, 100));
    const sanitizedCountry = escapeHtml(sanitizeString(country, 100));

    const locationParts = [sanitizedCity, sanitizedRegion, sanitizedCountry].filter(Boolean);
    const locationString = locationParts.length > 0 ? locationParts.join(", ") : "Unknown location";
    
    const loginTime = new Date().toLocaleString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    });

    const alertType = isNewLocation ? "New Device/Location Login Alert" : "Login Alert";
    const alertColor = isNewLocation ? "#ef4444" : "#3b82f6";
    const alertIcon = isNewLocation ? "⚠️" : "🔐";

    const emailHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>${alertType}</title>
        </head>
        <body style="margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f4f4f5;">
          <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 40px 20px;">
            <tr>
              <td align="center">
                <table width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
                  <!-- Header -->
                  <tr>
                    <td style="background: linear-gradient(135deg, ${alertColor} 0%, ${isNewLocation ? '#dc2626' : '#1d4ed8'} 100%); padding: 30px; text-align: center;">
                      <div style="font-size: 48px; margin-bottom: 10px;">${alertIcon}</div>
                      <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 600;">
                        ${alertType}
                      </h1>
                    </td>
                  </tr>
                  
                  <!-- Content -->
                  <tr>
                    <td style="padding: 40px 30px;">
                      <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px;">
                        Hello <strong>${sanitizedUserName}</strong>,
                      </p>
                      
                      ${isNewLocation ? `
                      <div style="background-color: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 16px; margin-bottom: 24px;">
                        <p style="color: #991b1b; font-size: 14px; margin: 0; font-weight: 500;">
                          ⚠️ We detected a login from a new device or location that we haven't seen before.
                        </p>
                      </div>
                      ` : ''}
                      
                      <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 24px;">
                        Your ${platformName} account was just accessed. Here are the details:
                      </p>
                      
                      <!-- Login Details Box -->
                      <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f9fafb; border-radius: 8px; overflow: hidden; margin-bottom: 24px;">
                        <tr>
                          <td style="padding: 20px;">
                            <table width="100%" cellpadding="0" cellspacing="0">
                              <tr>
                                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">
                                  <span style="color: #6b7280; font-size: 14px;">📍 Location:</span>
                                </td>
                                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; text-align: right;">
                                  <span style="color: #111827; font-size: 14px; font-weight: 500;">${locationString}</span>
                                </td>
                              </tr>
                              <tr>
                                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">
                                  <span style="color: #6b7280; font-size: 14px;">🌐 IP Address:</span>
                                </td>
                                <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb; text-align: right;">
                                  <span style="color: #111827; font-size: 14px; font-weight: 500;">${sanitizedIpAddress}</span>
                                </td>
                              </tr>
                              <tr>
                                <td style="padding: 8px 0;">
                                  <span style="color: #6b7280; font-size: 14px;">🕐 Time:</span>
                                </td>
                                <td style="padding: 8px 0; text-align: right;">
                                  <span style="color: #111827; font-size: 14px; font-weight: 500;">${loginTime}</span>
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>
                      
                      <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 16px;">
                        <strong>Was this you?</strong>
                      </p>
                      
                      <p style="color: #6b7280; font-size: 14px; line-height: 1.6; margin: 0 0 24px;">
                        If you recognize this activity, you can safely ignore this email. If you don't recognize this login, we recommend:
                      </p>
                      
                      <ul style="color: #6b7280; font-size: 14px; line-height: 2; margin: 0 0 24px; padding-left: 20px;">
                        <li>Changing your password immediately</li>
                        <li>Enabling two-factor authentication (MFA)</li>
                        <li>Reviewing your recent account activity</li>
                        <li>Contacting support if you suspect unauthorized access</li>
                      </ul>
                    </td>
                  </tr>
                  
                  <!-- Footer -->
                  <tr>
                    <td style="background-color: #f9fafb; padding: 24px 30px; text-align: center; border-top: 1px solid #e5e7eb;">
                      <p style="color: #9ca3af; font-size: 12px; margin: 0;">
                        This is an automated security notification from ${platformName}.<br>
                        Please do not reply to this email.
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;

    const emailResponse = await resend.emails.send({
      from: `${platformName} Security <test@aicomputer.in>`,
      to: [email],
      subject: `${alertIcon} ${alertType} - ${platformName}`,
      html: emailHtml,
    });

    logSecurityEvent({ ...logContext, userId, action: 'login_alert_sent' }, `Login alert sent to ${email}`, 'info');

    return successResponse({ success: true, data: emailResponse });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error("Error sending login alert:", errorMessage);
    logSecurityEvent(logContext, `Error: ${errorMessage}`, 'error');
    return errorResponse('An unexpected error occurred', { status: 500 });
  }
};

serve(handler);
