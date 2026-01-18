import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.2";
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
  verifyAuth,
} from "../_shared/security.ts";

interface NotificationEmailRequest {
  type: 
    | 'test_email' 
    | 'new_chat_message' 
    | 'admin_chat_message'
    | 'kyc_submitted' 
    | 'payout_request' 
    | 'new_payout_request_admin'
    | 'payout_cancelled_admin'
    | 'payout_blocked_pending_payment'
    | 'new_order' 
    | 'order_status_change'
    | 'admin_new_order'
    | 'support_ticket' 
    | 'affiliate_order_created' 
    | 'payout_approved' 
    | 'payout_rejected' 
    | 'payout_completed'
    | 'order_chat_to_admin'
    | 'order_chat_to_user'
    | 'payment_confirmed'
    | 'order_completed_notification'
    | 'crypto_payment_verified'
    | 'crypto_payment_rejected'
    | 'proof_approved'
    | 'proof_rejected'
    | 'chat_ended'
    | 'payout_created';
  userId?: string;
  userName?: string;
  userEmail?: string;
  message?: string;
  orderId?: string;
  orderNumber?: string;
  amount?: number;
  ticketCategory?: string;
  ticketSubject?: string;
  productName?: string;
  customerName?: string;
  adminNotes?: string;
  recipientEmail?: string;
  orderStatus?: string;
  previousStatus?: string;
  walletName?: string;
  currencySymbol?: string;
  transactionHash?: string;
  workTitle?: string;
  adminRemark?: string;
  pendingOrderCount?: number;
}

// HTML escape function to prevent XSS in email content
const escapeHtml = (str: string | undefined | null): string => {
  if (!str) return 'N/A';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
};

const formatStatus = (status: string): string => {
  return status.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
};

const handler = async (req: Request): Promise<Response> => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return corsPreflightResponse();
  }

  const clientIp = getClientIp(req);
  const logContext = { functionName: 'send-notification-email', ip: clientIp };

  try {
    // Rate limit by IP
    const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.email);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(logContext, 'Rate limit exceeded for notification email', 'warn');
      return rateLimitResponse(rateLimitResult);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    
    // Verify the caller is authenticated
    const authResult = await verifyAuth(req, supabaseUrl, supabaseAnonKey);
    if (authResult.error) {
      logSecurityEvent(logContext, `Auth failed: ${authResult.error}`, 'warn');
      return errorResponse('Unauthorized', { status: 401 });
    }

    logSecurityEvent({ ...logContext, userId: authResult.user!.id, action: 'send_notification' }, 'Sending notification email', 'info');

    // Use service role client for database operations
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Fetch settings from platform_settings table
    const { data: settings, error: settingsError } = await supabase
      .from("platform_settings")
      .select("key, value")
      .in("key", ["resend_api_key", "email_notifications_enabled", "admin_email", "site_name", "sender_email"]);

    if (settingsError) {
      console.error("Error fetching settings:", settingsError);
      throw new Error("Failed to fetch email settings");
    }

    const settingsMap: Record<string, string> = {};
    settings?.forEach((s: { key: string; value: string }) => {
      settingsMap[s.key] = s.value;
    });

    const resendApiKey = settingsMap["resend_api_key"];
    const emailEnabled = settingsMap["email_notifications_enabled"] === "true";
    const adminEmail = settingsMap["admin_email"];
    const siteName = settingsMap["site_name"] || "Platform";
    const senderEmail = settingsMap["sender_email"] || "onboarding@resend.dev";

    console.log("Email settings loaded:", { 
      emailEnabled, 
      hasApiKey: !!resendApiKey, 
      apiKeyLength: resendApiKey?.length || 0,
      apiKeyPrefix: resendApiKey?.substring(0, 10) || 'N/A',
      hasAdminEmail: !!adminEmail,
      adminEmail: adminEmail || 'N/A'
    });

    if (!emailEnabled) {
      console.log("Email notifications are disabled in settings");
      return new Response(
        JSON.stringify({ success: false, message: "Email notifications are disabled" }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    if (!resendApiKey) {
      console.error("CRITICAL: Resend API key is missing from platform_settings");
      return new Response(
        JSON.stringify({ success: false, message: "Resend API key not configured" }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    if (!adminEmail) {
      console.error("CRITICAL: Admin email is missing from platform_settings");
      return new Response(
        JSON.stringify({ success: false, message: "Admin email not configured" }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const requestData: NotificationEmailRequest = await req.json();
    const { type, orderId, orderNumber, amount, orderStatus, previousStatus, userId } = requestData;
    
    // SECURITY: Validate userId if provided
    if (userId && !isValidUUID(userId)) {
      return errorResponse('Invalid user ID format', { status: 400 });
    }
    
    // SECURITY: Validate orderId if provided
    if (orderId && !isValidUUID(orderId)) {
      return errorResponse('Invalid order ID format', { status: 400 });
    }
    
    // SECURITY: Validate email if provided
    if (requestData.userEmail && !isValidEmail(requestData.userEmail)) {
      return errorResponse('Invalid email format', { status: 400 });
    }
    
    if (requestData.recipientEmail && !isValidEmail(requestData.recipientEmail)) {
      return errorResponse('Invalid recipient email format', { status: 400 });
    }
    
    // Sanitize all user-provided input to prevent XSS
    const userName = escapeHtml(sanitizeString(requestData.userName, 100));
    const userEmail = escapeHtml(sanitizeString(requestData.userEmail, 254));
    const message = escapeHtml(sanitizeString(requestData.message, 5000));
    const ticketCategory = escapeHtml(sanitizeString(requestData.ticketCategory, 100));
    const ticketSubject = escapeHtml(sanitizeString(requestData.ticketSubject, 200));
    const productName = escapeHtml(sanitizeString(requestData.productName, 200));
    const customerName = escapeHtml(sanitizeString(requestData.customerName, 100));
    const adminNotes = escapeHtml(sanitizeString(requestData.adminNotes, 1000));
    const recipientEmail = requestData.recipientEmail;

    let subject = "";
    let htmlContent = "";

    switch (type) {
      case "test_email":
        subject = `✅ Test Email from ${siteName}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">✅ Email Configuration Test Successful!</h2>
            <p>Congratulations! Your email configuration is working correctly.</p>
            
            <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #059669;">
              <h3 style="margin-top: 0; color: #065f46;">Configuration Details</h3>
              <p style="margin: 10px 0;"><strong>Platform:</strong> ${siteName}</p>
              <p style="margin: 10px 0;"><strong>Admin Email:</strong> ${adminEmail}</p>
              <p style="margin: 10px 0;"><strong>Test Time:</strong> ${new Date().toISOString()}</p>
            </div>
            
            <p>You will now receive email notifications for:</p>
            <ul>
              <li>New orders and order status changes</li>
              <li>Payout requests and status updates</li>
              <li>Chat messages</li>
              <li>Support tickets</li>
              <li>KYC submissions</li>
            </ul>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated test notification from ${siteName}.
            </p>
          </div>
        `;
        break;

      case "new_chat_message":
        subject = `💬 New Chat Message from ${userName}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #2563eb;">💬 New Chat Message</h2>
            <p><strong>From:</strong> ${userName} (${userEmail})</p>
            <p><strong>Message:</strong></p>
            <blockquote style="border-left: 4px solid #2563eb; padding: 15px; margin: 15px 0; background: #eff6ff;">
              ${message}
            </blockquote>
            <p style="margin-top: 20px;">
              <a href="#" style="background: #2563eb; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View in Admin Panel</a>
            </p>
          </div>
        `;
        break;

      case "admin_chat_message":
        subject = `💬 Admin Reply to Your Message`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">💬 You Have a Reply!</h2>
            <p>Hello ${userName},</p>
            <p>An admin has responded to your message:</p>
            <blockquote style="border-left: 4px solid #059669; padding: 15px; margin: 15px 0; background: #ecfdf5;">
              ${message}
            </blockquote>
            <p>Log in to your dashboard to continue the conversation.</p>
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "support_ticket":
        subject = `🎫 New Support Ticket from ${userName}`;
        htmlContent = `
          <h2 style="color: #2563eb;">New Support Ticket</h2>
          <table style="border-collapse: collapse; margin: 15px 0;">
            <tr>
              <td style="padding: 8px 15px; background: #f3f4f6; font-weight: bold;">From:</td>
              <td style="padding: 8px 15px;">${userName} (${userEmail})</td>
            </tr>
            <tr>
              <td style="padding: 8px 15px; background: #f3f4f6; font-weight: bold;">Category:</td>
              <td style="padding: 8px 15px;">${ticketCategory || 'General'}</td>
            </tr>
            <tr>
              <td style="padding: 8px 15px; background: #f3f4f6; font-weight: bold;">Subject:</td>
              <td style="padding: 8px 15px;">${ticketSubject || 'No Subject'}</td>
            </tr>
          </table>
          <p><strong>Message:</strong></p>
          <blockquote style="border-left: 4px solid #2563eb; padding: 15px; margin: 15px 0; background: #eff6ff;">
            ${message}
          </blockquote>
          <p style="margin-top: 20px;">
            <a href="#" style="background: #2563eb; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View in Admin Panel</a>
          </p>
        `;
        break;

      case "kyc_submitted":
        subject = `📋 New KYC Submission from ${userName}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #f59e0b;">📋 New KYC Submission</h2>
            <p><strong>User:</strong> ${userName} (${userEmail})</p>
            <p>A new KYC submission is awaiting your review.</p>
            <p style="margin-top: 20px;">
              <a href="#" style="background: #f59e0b; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Review KYC</a>
            </p>
          </div>
        `;
        break;

      case "payout_request":
        subject = `💰 New Payout Request from ${userName}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #7c3aed;">💰 New Payout Request</h2>
            <p><strong>User:</strong> ${userName} (${userEmail})</p>
            <p><strong>Amount:</strong> $${amount?.toFixed(2) || "0.00"}</p>
            <p>Please review this payout request in the admin panel.</p>
          </div>
        `;
        break;

      case "new_payout_request_admin":
        subject = `💰 New Payout Request - $${amount?.toFixed(2) || "0.00"}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #7c3aed;">💰 New Payout Request</h2>
            <p>A new payout request has been submitted and is awaiting your review.</p>
            
            <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
              <h3 style="margin-top: 0; color: #374151;">Request Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>User:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${userName} (${userEmail})</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0;"><strong>Amount:</strong></td>
                  <td style="padding: 8px 0; font-weight: bold; color: #7c3aed;">$${amount?.toFixed(2) || "0.00"}</td>
                </tr>
              </table>
            </div>
            
            <p style="margin-top: 20px;">
              <a href="#" style="background: #7c3aed; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Review Payout Request</a>
            </p>
          </div>
        `;
        break;

      case "payout_cancelled_admin":
        subject = `🚫 Payout Request Cancelled - $${amount?.toFixed(2) || "0.00"}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #dc2626;">🚫 Payout Request Cancelled</h2>
            <p>A user has cancelled their pending payout request.</p>
            
            <div style="background: #fef2f2; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc2626;">
              <h3 style="margin-top: 0; color: #991b1b;">Request Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fecaca;"><strong>User:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fecaca;">${userName} (${userEmail})</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0;"><strong>Amount:</strong></td>
                  <td style="padding: 8px 0; font-weight: bold; color: #dc2626;">$${amount?.toFixed(2) || "0.00"}</td>
                </tr>
              </table>
            </div>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification from ${siteName}. The funds have been returned to the user's available balance.
            </p>
          </div>
        `;
        break;

      case "new_order":
        subject = `🛒 New Order Received - ${escapeHtml(orderId)}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">🛒 New Order Received</h2>
            <p><strong>Order ID:</strong> ${escapeHtml(orderId)}</p>
            <p><strong>Affiliate:</strong> ${userName}</p>
          </div>
        `;
        break;

      case "admin_new_order":
        subject = `🛒 New Order Created - ${escapeHtml(orderNumber)}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">🛒 New Order Created</h2>
            <p>A new order has been created on the platform.</p>
            
            <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
              <h3 style="margin-top: 0; color: #374151;">Order Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Order Number:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${escapeHtml(orderNumber)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Product:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${productName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Customer:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${customerName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Affiliate:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${userName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0;"><strong>Amount:</strong></td>
                  <td style="padding: 8px 0; font-weight: bold; color: #059669;">$${amount?.toFixed(2) || "0.00"}</td>
                </tr>
              </table>
            </div>
            
            <p style="margin-top: 20px;">
              <a href="#" style="background: #059669; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View Order</a>
            </p>
          </div>
        `;
        break;

      case "order_status_change":
        const statusColor = orderStatus === 'completed' ? '#059669' : 
                           orderStatus === 'cancelled' ? '#dc2626' : 
                           orderStatus === 'processing' ? '#2563eb' : '#f59e0b';
        subject = `📦 Order ${escapeHtml(orderNumber)} Status Updated: ${formatStatus(orderStatus || '')}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: ${statusColor};">📦 Order Status Updated</h2>
            <p>Hello ${userName},</p>
            <p>Your order status has been updated.</p>
            
            <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
              <h3 style="margin-top: 0; color: #374151;">Order Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Order Number:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${escapeHtml(orderNumber)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Product:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${productName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Previous Status:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${formatStatus(previousStatus || 'N/A')}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0;"><strong>New Status:</strong></td>
                  <td style="padding: 8px 0; font-weight: bold; color: ${statusColor};">${formatStatus(orderStatus || '')}</td>
                </tr>
              </table>
            </div>
            
            <p>Log in to your dashboard to view the full order details.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "affiliate_order_created":
        subject = `🎉 New Order Created for You - ${escapeHtml(orderNumber)}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">🎉 Congratulations! A New Order Has Been Created</h2>
            <p>Hello ${userName},</p>
            <p>Great news! An administrator has created a new order for your storefront.</p>
            
            <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
              <h3 style="margin-top: 0; color: #374151;">Order Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Order Number:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${escapeHtml(orderNumber)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Product:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${productName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Customer:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${customerName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0;"><strong>Amount:</strong></td>
                  <td style="padding: 8px 0; font-weight: bold; color: #059669;">$${amount?.toFixed(2) || "0.00"}</td>
                </tr>
              </table>
            </div>
            
            <p>You can view the full order details in your dashboard.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "payout_approved":
        subject = `✅ Your Payout Request Has Been Approved`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">✅ Payout Approved!</h2>
            <p>Hello ${userName},</p>
            <p>Great news! Your payout request has been approved and is being processed.</p>
            
            <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #059669;">
              <h3 style="margin-top: 0; color: #065f46;">Payout Details</h3>
              <p style="margin: 10px 0;"><strong>Amount:</strong> <span style="font-size: 18px; color: #059669;">$${amount?.toFixed(2) || "0.00"}</span></p>
              ${adminNotes !== 'N/A' ? `<p style="margin: 10px 0;"><strong>Notes:</strong> ${adminNotes}</p>` : ''}
            </div>
            
            <p>Your payment will be processed shortly. You'll receive another notification once the payment is completed.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "payout_rejected":
        subject = `❌ Your Payout Request Was Rejected`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #dc2626;">❌ Payout Request Rejected</h2>
            <p>Hello ${userName},</p>
            <p>Unfortunately, your payout request has been rejected.</p>
            
            <div style="background: #fef2f2; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc2626;">
              <h3 style="margin-top: 0; color: #991b1b;">Payout Details</h3>
              <p style="margin: 10px 0;"><strong>Amount:</strong> $${amount?.toFixed(2) || "0.00"}</p>
              ${adminNotes !== 'N/A' ? `<p style="margin: 10px 0;"><strong>Reason:</strong> ${adminNotes}</p>` : ''}
            </div>
            
            <p>The funds have been returned to your wallet balance. If you have questions about this decision, please contact support.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "payout_completed":
        subject = `🎉 Your Payout Has Been Completed`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">🎉 Payout Completed!</h2>
            <p>Hello ${userName},</p>
            <p>Your payout has been successfully processed and sent to your account.</p>
            
            <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #059669;">
              <h3 style="margin-top: 0; color: #065f46;">Payment Details</h3>
              <p style="margin: 10px 0;"><strong>Amount Sent:</strong> <span style="font-size: 18px; color: #059669;">$${amount?.toFixed(2) || "0.00"}</span></p>
              ${adminNotes !== 'N/A' ? `<p style="margin: 10px 0;"><strong>Notes:</strong> ${adminNotes}</p>` : ''}
            </div>
            
            <p>The payment should arrive in your account within the standard processing time for your payment method.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "order_chat_to_admin":
        subject = `💬 New Order Chat Message - ${escapeHtml(orderNumber)}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #2563eb;">💬 New Order Chat Message</h2>
            <p>You have received a new message regarding order <strong>${escapeHtml(orderNumber)}</strong>.</p>
            
            <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
              <h3 style="margin-top: 0; color: #374151;">Message Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>Order:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${escapeHtml(orderNumber)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;"><strong>From:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #e5e7eb;">${userName} (Affiliate)</td>
                </tr>
              </table>
              <div style="margin-top: 15px; padding: 15px; background: white; border-radius: 6px; border-left: 4px solid #2563eb;">
                ${message}
              </div>
            </div>
            
            <p style="margin-top: 20px;">
              <a href="#" style="background: #2563eb; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View in Admin Panel</a>
            </p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "order_chat_to_user":
        subject = `💬 New Message on Order ${escapeHtml(orderNumber)}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">💬 New Message on Your Order</h2>
            <p>Hello ${userName},</p>
            <p>You have received a new message regarding your order <strong>${escapeHtml(orderNumber)}</strong>.</p>
            
            <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
              <h3 style="margin-top: 0; color: #374151;">Message</h3>
              <div style="margin-top: 10px; padding: 15px; background: white; border-radius: 6px; border-left: 4px solid #059669;">
                ${message}
              </div>
            </div>
            
            <p>Log in to your dashboard to view the full conversation and reply.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "payment_confirmed":
        subject = `💳 Payment Confirmed for Order ${escapeHtml(orderNumber)}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">💳 Payment Confirmed</h2>
            <p>Hello ${userName},</p>
            <p>Your payment for order <strong>${escapeHtml(orderNumber)}</strong> has been successfully submitted.</p>
            
            <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #059669;">
              <h3 style="margin-top: 0; color: #065f46;">Payment Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;"><strong>Order Number:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;">${escapeHtml(orderNumber)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;"><strong>Product:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;">${productName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0;"><strong>Amount Paid:</strong></td>
                  <td style="padding: 8px 0; font-weight: bold; color: #059669;">$${amount?.toFixed(2) || "0.00"}</td>
                </tr>
              </table>
            </div>
            
            <p>The admin will review and process your order shortly. You will receive another notification when your order is completed.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "order_completed_notification":
        subject = `🎉 Order Completed - ${escapeHtml(orderNumber)}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">🎉 Order Completed!</h2>
            <p>Hello ${userName},</p>
            <p>Great news! Your order <strong>${escapeHtml(orderNumber)}</strong> has been completed successfully.</p>
            
            <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #059669;">
              <h3 style="margin-top: 0; color: #065f46;">Order Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;"><strong>Order Number:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;">${escapeHtml(orderNumber)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;"><strong>Product:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;">${productName}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0;"><strong>Status:</strong></td>
                  <td style="padding: 8px 0; font-weight: bold; color: #059669;">✅ Completed</td>
                </tr>
              </table>
            </div>
            
            <p>The full selling price has been credited to your wallet. You can view your updated balance in your dashboard.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "crypto_payment_verified":
        const walletNameVerified = escapeHtml(requestData.walletName);
        const currencyVerified = escapeHtml(requestData.currencySymbol) || '$';
        subject = `✅ Crypto Payment Verified - ${currencyVerified}${amount?.toFixed(2) || "0.00"}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">✅ Crypto Payment Verified!</h2>
            <p>Hello ${userName},</p>
            <p>Great news! Your crypto payment has been verified by our team.</p>
            
            <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #059669;">
              <h3 style="margin-top: 0; color: #065f46;">Payment Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;"><strong>Amount:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0; font-weight: bold; color: #059669;">${currencyVerified}${amount?.toFixed(2) || "0.00"}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;"><strong>Wallet:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;">${walletNameVerified}</td>
                </tr>
                ${requestData.transactionHash ? `
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0;"><strong>Transaction Hash:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #a7f3d0; font-family: monospace; font-size: 12px;">${escapeHtml(requestData.transactionHash)?.substring(0, 20)}...</td>
                </tr>
                ` : ''}
                <tr>
                  <td style="padding: 8px 0;"><strong>Status:</strong></td>
                  <td style="padding: 8px 0; font-weight: bold; color: #059669;">✅ Verified</td>
                </tr>
              </table>
            </div>
            
            ${adminNotes ? `
            <div style="background: #f3f4f6; padding: 15px; border-radius: 8px; margin: 20px 0;">
              <p style="margin: 0;"><strong>Admin Notes:</strong> ${adminNotes}</p>
            </div>
            ` : ''}
            
            <p>Thank you for your payment!</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification from ${siteName}. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "crypto_payment_rejected":
        const walletNameRejected = escapeHtml(requestData.walletName);
        const currencyRejected = escapeHtml(requestData.currencySymbol) || '$';
        subject = `❌ Crypto Payment Rejected - ${currencyRejected}${amount?.toFixed(2) || "0.00"}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #dc2626;">❌ Crypto Payment Rejected</h2>
            <p>Hello ${userName},</p>
            <p>Unfortunately, your crypto payment could not be verified.</p>
            
            <div style="background: #fef2f2; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc2626;">
              <h3 style="margin-top: 0; color: #991b1b;">Payment Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fecaca;"><strong>Amount:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fecaca;">${currencyRejected}${amount?.toFixed(2) || "0.00"}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fecaca;"><strong>Wallet:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fecaca;">${walletNameRejected}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0;"><strong>Status:</strong></td>
                  <td style="padding: 8px 0; font-weight: bold; color: #dc2626;">❌ Rejected</td>
                </tr>
              </table>
            </div>
            
            ${adminNotes ? `
            <div style="background: #fef2f2; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #f87171;">
              <p style="margin: 0;"><strong>Reason:</strong> ${adminNotes}</p>
            </div>
            ` : ''}
            
            <p>If you believe this was an error, please contact our support team or submit a new payment with the correct transaction details.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification from ${siteName}. Please do not reply to this email.
            </p>
          </div>
        `;
        break;

      case "proof_approved":
        subject = `✅ Your Proof of Work Has Been Approved!`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #059669;">✅ Proof of Work Approved</h2>
            <p>Hello ${userName},</p>
            <p>Great news! Your proof of work submission has been approved.</p>
            
            <div style="background: #ecfdf5; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #059669;">
              <h3 style="margin-top: 0; color: #065f46;">Submission Details</h3>
              <p style="margin: 10px 0;"><strong>Work Title:</strong> ${escapeHtml(requestData.workTitle)}</p>
              ${requestData.adminRemark ? `<p style="margin: 10px 0;"><strong>Admin Remark:</strong> ${escapeHtml(requestData.adminRemark)}</p>` : ''}
            </div>
            
            <p>Thank you for your contribution!</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification from ${siteName}.
            </p>
          </div>
        `;
        break;

      case "proof_rejected":
        subject = `❌ Your Proof of Work Requires Attention`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #dc2626;">❌ Proof of Work Not Approved</h2>
            <p>Hello ${userName},</p>
            <p>Unfortunately, your proof of work submission was not approved.</p>
            
            <div style="background: #fef2f2; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #dc2626;">
              <h3 style="margin-top: 0; color: #991b1b;">Submission Details</h3>
              <p style="margin: 10px 0;"><strong>Work Title:</strong> ${escapeHtml(requestData.workTitle)}</p>
              ${requestData.adminRemark ? `<p style="margin: 10px 0;"><strong>Reason:</strong> ${escapeHtml(requestData.adminRemark)}</p>` : ''}
            </div>
            
            <p>You can submit a new proof of work with the required corrections.</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification from ${siteName}.
            </p>
          </div>
        `;
        break;

      case "chat_ended":
        subject = `💬 Your Support Conversation Has Ended`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #6b7280;">💬 Support Conversation Closed</h2>
            <p>Hello ${userName},</p>
            <p>Your support conversation has been closed by our team.</p>
            
            <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #6b7280;">
              <h3 style="margin-top: 0; color: #374151;">Final Message</h3>
              <p style="margin: 10px 0;">${message}</p>
            </div>
            
            <p>If you need further assistance, feel free to start a new conversation anytime through your dashboard.</p>
            
            <p>Thank you for contacting our support team!</p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification from ${siteName}.
            </p>
          </div>
        `;
        break;

      case "payout_blocked_pending_payment":
        subject = `⚠️ Payout Request Blocked - ${userName}`;
        htmlContent = `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #f59e0b;">⚠️ Payout Request Blocked</h2>
            <p>A user attempted to request a payout but was blocked due to pending order payments.</p>
            
            <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #f59e0b;">
              <h3 style="margin-top: 0; color: #92400e;">User Details</h3>
              <table style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fde68a;"><strong>User:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fde68a;">${userName} (${userEmail})</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fde68a;"><strong>Pending Orders:</strong></td>
                  <td style="padding: 8px 0; border-bottom: 1px solid #fde68a;">${requestData.pendingOrderCount || 0} order(s)</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0;"><strong>Block Reason:</strong></td>
                  <td style="padding: 8px 0;">User has pending order payments that must be resolved first</td>
                </tr>
              </table>
            </div>
            
            <p>This notification is for your awareness. The user has been shown an informational popup explaining the restriction.</p>
            
            <p style="margin-top: 20px;">
              <a href="#" style="background: #f59e0b; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View Pending Orders</a>
            </p>
            
            <p style="color: #6b7280; font-size: 14px; margin-top: 30px;">
              This is an automated notification from ${siteName}.
            </p>
          </div>
        `;
        break;

      default:
        subject = `${siteName} Notification`;
        htmlContent = `<p>${message}</p>`;
    }
    
    // Determine recipient - use recipientEmail for user notifications, adminEmail for admin notifications
    const toEmail = recipientEmail || adminEmail;

    console.log("Preparing to send email:", {
      to: toEmail,
      subject: subject,
      type: type,
      apiKeyValid: resendApiKey?.startsWith('re_')
    });
    
    // Send email using Resend API directly
    const emailPayload = {
      from: `${siteName} <${senderEmail}>`,
      to: [toEmail],
      subject,
      html: htmlContent,
    };
    
    console.log("Resend API request payload:", JSON.stringify(emailPayload, null, 2));

    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(emailPayload),
    });

    const emailResult = await emailResponse.json();
    
    console.log("Resend API response status:", emailResponse.status);
    console.log("Resend API response body:", JSON.stringify(emailResult, null, 2));

    if (!emailResponse.ok) {
      console.error("Resend API error - Status:", emailResponse.status, "Body:", JSON.stringify(emailResult));
      
      // Provide more specific error messages based on Resend error codes
      let userMessage = "Failed to send email";
      if (emailResult.statusCode === 401 || emailResult.message?.includes('API key')) {
        userMessage = "Invalid Resend API key. Please check your API key in settings.";
      } else if (emailResult.message?.includes('domain')) {
        userMessage = "Domain not verified in Resend. Use a verified domain or send to your Resend account email.";
      } else if (emailResult.message) {
        userMessage = emailResult.message;
      }
      
      return new Response(
        JSON.stringify({ success: false, error: userMessage, details: emailResult }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    console.log("Email sent successfully! ID:", emailResult.id);

    return new Response(
      JSON.stringify({ success: true, emailResponse: emailResult }),
      { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  } catch (error: any) {
    console.error("Unhandled error in send-notification-email function:", error.message, error.stack);
    return new Response(
      JSON.stringify({ error: error.message, stack: error.stack }),
      { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }
};

serve(handler);
