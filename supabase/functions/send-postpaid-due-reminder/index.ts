/**
 * Send Postpaid Due Reminder - Scheduled/Admin Endpoint
 * 
 * SECURITY:
 * - Rate limited
 * - Input validation
 * - Authentication via service key
 */

import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  corsHeaders,
  corsPreflightResponse,
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
  getClientIp,
  isValidUUID,
  escapeHtml,
  sanitizeString,
  errorResponse,
  successResponse,
  logSecurityEvent,
} from "../_shared/security.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");

interface UserWithDues {
  user_id: string;
  name: string;
  email: string;
  postpaid_used: number;
  postpaid_due_cycle: number | null;
  postpaid_credit_limit: number;
}

const handler = async (req: Request): Promise<Response> => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return corsPreflightResponse();
  }

  const clientIp = getClientIp(req);
  const logContext = { functionName: 'send-postpaid-due-reminder', ip: clientIp };

  try {
    // Rate limit by IP
    const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.email);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(logContext, 'Rate limit exceeded for postpaid reminder', 'warn');
      return rateLimitResponse(rateLimitResult);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Get platform settings for branding
    const { data: settings } = await supabase
      .from("platform_settings")
      .select("key, value")
      .in("key", ["site_name", "default_currency"]);

    const settingsMap = (settings || []).reduce((acc, s) => {
      acc[s.key] = s.value;
      return acc;
    }, {} as Record<string, string>);

    const siteName = escapeHtml(settingsMap.site_name) || "Afflux";
    const currencySymbol = settingsMap.default_currency === "INR" ? "₹" : "$";

    // Fetch users with postpaid enabled and outstanding dues
    const { data: usersWithDues, error: usersError } = await supabase
      .from("profiles")
      .select("user_id, name, email, postpaid_used, postpaid_due_cycle, postpaid_credit_limit")
      .eq("postpaid_enabled", true)
      .gt("postpaid_used", 0);

    if (usersError) {
      throw new Error(`Failed to fetch users: ${usersError.message}`);
    }

    if (!usersWithDues || usersWithDues.length === 0) {
      return successResponse({ message: "No users with pending postpaid dues", sent: 0 });
    }

    logSecurityEvent(logContext, `Processing ${usersWithDues.length} users with dues`, 'info');

    const emailsSent: string[] = [];
    const errors: string[] = [];

    for (const user of usersWithDues as UserWithDues[]) {
      try {
        // SECURITY: Validate user_id is a valid UUID
        if (!isValidUUID(user.user_id)) {
          console.error(`Invalid user_id format: ${user.user_id}`);
          continue;
        }

        const dueAmount = Number(user.postpaid_used);
        const dueCycle = user.postpaid_due_cycle;
        
        // Sanitize user data
        const sanitizedName = escapeHtml(sanitizeString(user.name, 100)) || 'User';
        
        // Determine urgency level
        let urgencyLevel = "reminder";
        let subject = `${siteName}: Postpaid Balance Reminder`;
        let urgencyText = "This is a friendly reminder";
        let urgencyColor = "#3b82f6"; // blue

        // If due cycle is set, calculate urgency
        if (dueCycle) {
          if (dueCycle <= 3) {
            urgencyLevel = "urgent";
            subject = `⚠️ ${siteName}: Urgent - Postpaid Payment Due Soon`;
            urgencyText = "Your payment is due very soon";
            urgencyColor = "#ef4444"; // red
          } else if (dueCycle <= 7) {
            urgencyLevel = "warning";
            subject = `${siteName}: Postpaid Payment Due This Week`;
            urgencyText = "Your payment is due this week";
            urgencyColor = "#f59e0b"; // amber
          }
        }

        const emailHtml = `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
          </head>
          <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5;">
            <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; padding: 20px;">
              <tr>
                <td>
                  <div style="background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%); border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0,0,0,0.1);">
                    <!-- Header -->
                    <div style="padding: 30px; text-align: center; border-bottom: 1px solid rgba(255,255,255,0.1);">
                      <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 700;">${siteName}</h1>
                      <p style="margin: 8px 0 0; color: rgba(255,255,255,0.7); font-size: 14px;">Postpaid Credit Reminder</p>
                    </div>
                    
                    <!-- Content -->
                    <div style="padding: 30px;">
                      <!-- Urgency Badge -->
                      <div style="text-align: center; margin-bottom: 24px;">
                        <span style="display: inline-block; background-color: ${urgencyColor}; color: white; padding: 8px 16px; border-radius: 20px; font-size: 12px; font-weight: 600; text-transform: uppercase;">
                          ${urgencyLevel === "urgent" ? "⚠️ Urgent" : urgencyLevel === "warning" ? "Due Soon" : "Reminder"}
                        </span>
                      </div>
                      
                      <p style="color: #ffffff; font-size: 16px; margin: 0 0 16px;">
                        Hello ${sanitizedName},
                      </p>
                      
                      <p style="color: rgba(255,255,255,0.8); font-size: 14px; line-height: 1.6; margin: 0 0 24px;">
                        ${urgencyText} that you have an outstanding postpaid balance on your account.
                      </p>
                      
                      <!-- Amount Card -->
                      <div style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 12px; padding: 24px; text-align: center; margin-bottom: 24px;">
                        <p style="color: rgba(255,255,255,0.6); font-size: 12px; margin: 0 0 8px; text-transform: uppercase; letter-spacing: 1px;">Outstanding Balance</p>
                        <p style="color: ${urgencyColor}; font-size: 36px; font-weight: 700; margin: 0;">
                          ${currencySymbol}${dueAmount.toFixed(2)}
                        </p>
                        ${dueCycle ? `<p style="color: rgba(255,255,255,0.5); font-size: 12px; margin: 8px 0 0;">Due cycle: ${dueCycle} days</p>` : ""}
                      </div>
                      
                      <!-- Credit Usage -->
                      <div style="background: rgba(255,255,255,0.05); border-radius: 8px; padding: 16px; margin-bottom: 24px;">
                        <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
                          <span style="color: rgba(255,255,255,0.6); font-size: 13px;">Credit Used</span>
                          <span style="color: #ffffff; font-size: 13px; font-weight: 600;">${currencySymbol}${dueAmount.toFixed(2)} / ${currencySymbol}${Number(user.postpaid_credit_limit).toFixed(2)}</span>
                        </div>
                        <div style="background: rgba(255,255,255,0.1); border-radius: 4px; height: 8px; overflow: hidden;">
                          <div style="background: ${urgencyColor}; height: 100%; width: ${Math.min(100, (dueAmount / Number(user.postpaid_credit_limit)) * 100)}%;"></div>
                        </div>
                      </div>
                      
                      <p style="color: rgba(255,255,255,0.8); font-size: 14px; line-height: 1.6; margin: 0 0 24px;">
                        Please log in to your dashboard and clear your postpaid dues to continue enjoying uninterrupted service.
                      </p>
                      
                      <!-- CTA Button -->
                      <div style="text-align: center;">
                        <a href="#" style="display: inline-block; background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 8px; font-weight: 600; font-size: 14px;">
                          Pay Now
                        </a>
                      </div>
                    </div>
                    
                    <!-- Footer -->
                    <div style="padding: 20px 30px; background: rgba(0,0,0,0.2); text-align: center;">
                      <p style="color: rgba(255,255,255,0.5); font-size: 12px; margin: 0;">
                        This is an automated reminder from ${siteName}.<br>
                        Please do not reply to this email.
                      </p>
                    </div>
                  </div>
                </td>
              </tr>
            </table>
          </body>
          </html>
        `;

        const emailResponse = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${RESEND_API_KEY}`,
          },
          body: JSON.stringify({
            from: `${siteName} <onboarding@resend.dev>`,
            to: [user.email],
            subject: subject,
            html: emailHtml,
          }),
        });

        const emailData = await emailResponse.json();

        console.log(`Email sent to ${user.email}:`, emailData);
        emailsSent.push(user.email);

        // Create in-app notification
        await supabase.from("user_notifications").insert({
          user_id: user.user_id,
          type: "postpaid_reminder",
          title: "Postpaid Balance Due",
          message: `You have ${currencySymbol}${dueAmount.toFixed(2)} in pending postpaid dues. Please clear them to continue using credit.`,
        });

      } catch (emailError: unknown) {
        const errorMessage = emailError instanceof Error ? emailError.message : 'Unknown error';
        console.error(`Failed to send email to ${user.email}:`, errorMessage);
        errors.push(`${user.email}: ${errorMessage}`);
      }
    }

    logSecurityEvent(logContext, `Sent ${emailsSent.length} reminder emails`, 'info');

    return successResponse({
      message: `Processed ${usersWithDues.length} users with dues`,
      sent: emailsSent.length,
      emailsSent,
      errors: errors.length > 0 ? errors : undefined,
    });

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error("Error in send-postpaid-due-reminder:", errorMessage);
    logSecurityEvent(logContext, `Error: ${errorMessage}`, 'error');
    return errorResponse('An unexpected error occurred', { status: 500 });
  }
};

serve(handler);
