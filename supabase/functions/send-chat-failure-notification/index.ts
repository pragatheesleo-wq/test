import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface FailureNotificationRequest {
  user_id: string;
  session_id: string;
  failure_reason: string;
  failure_type: 'no_agents_available' | 'max_reassignments_reached' | 'other';
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const { user_id, session_id, failure_reason, failure_type }: FailureNotificationRequest = await req.json();

    console.log("Sending chat failure notification:", { user_id, session_id, failure_type });

    // Get settings from platform_settings
    const { data: settingsData } = await supabase
      .from('platform_settings')
      .select('key, value')
      .in('key', ['chat_notify_admin_on_failure', 'admin_email', 'email_notifications_enabled', 'site_name', 'resend_api_key', 'sender_email']);

    const settings: Record<string, string> = {};
    settingsData?.forEach(s => { settings[s.key] = s.value; });

    const notifyAdminOnFailure = settings.chat_notify_admin_on_failure === 'true';
    const emailNotificationsEnabled = settings.email_notifications_enabled === 'true';
    const adminEmail = settings.admin_email;
    const siteName = settings.site_name || 'Affiliate Platform';
    const resendApiKey = settings.resend_api_key;
    const senderEmail = settings.sender_email || 'onboarding@resend.dev';

    if (!notifyAdminOnFailure || !emailNotificationsEnabled) {
      console.log("Admin failure notifications disabled");
      return new Response(
        JSON.stringify({ success: true, message: "Notifications disabled" }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    if (!adminEmail) {
      console.log("No admin email configured");
      return new Response(
        JSON.stringify({ success: false, message: "No admin email configured" }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    if (!resendApiKey) {
      console.log("RESEND_API_KEY not configured, skipping email notification");
      return new Response(
        JSON.stringify({ success: false, message: "Email not configured" }),
        { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // Get user details
    const { data: profile } = await supabase
      .from('profiles')
      .select('name, email')
      .eq('user_id', user_id)
      .single();

    const userName = profile?.name || 'Unknown User';
    const userEmail = profile?.email || 'N/A';

    // Get online agent count
    const { count: onlineAgentsCount } = await supabase
      .from('support_agent_presence')
      .select('*', { count: 'exact', head: true })
      .eq('is_online', true);

    // Build email content
    const failureTypeText = {
      no_agents_available: 'No agents available',
      max_reassignments_reached: 'Maximum reassignments reached',
      other: 'Other failure',
    }[failure_type] || 'Unknown failure';

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #ef4444 0%, #dc2626 100%); padding: 30px; border-radius: 12px 12px 0 0;">
          <h1 style="color: white; margin: 0; font-size: 24px;">⚠️ Chat Reassignment Failed</h1>
        </div>
        
        <div style="background: #ffffff; padding: 30px; border: 1px solid #e5e7eb; border-top: none; border-radius: 0 0 12px 12px;">
          <p style="color: #374151; font-size: 16px; margin-bottom: 20px;">
            A chat reassignment has failed and requires your attention.
          </p>
          
          <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 20px; margin-bottom: 20px;">
            <h3 style="color: #dc2626; margin: 0 0 10px 0; font-size: 16px;">Failure Details</h3>
            <table style="width: 100%; color: #374151; font-size: 14px;">
              <tr>
                <td style="padding: 5px 0; font-weight: bold;">Failure Type:</td>
                <td style="padding: 5px 0;">${failureTypeText}</td>
              </tr>
              <tr>
                <td style="padding: 5px 0; font-weight: bold;">Reason:</td>
                <td style="padding: 5px 0;">${failure_reason}</td>
              </tr>
            </table>
          </div>
          
          <div style="background: #f3f4f6; border-radius: 8px; padding: 20px; margin-bottom: 20px;">
            <h3 style="color: #374151; margin: 0 0 10px 0; font-size: 16px;">Customer Information</h3>
            <table style="width: 100%; color: #374151; font-size: 14px;">
              <tr>
                <td style="padding: 5px 0; font-weight: bold;">Name:</td>
                <td style="padding: 5px 0;">${userName}</td>
              </tr>
              <tr>
                <td style="padding: 5px 0; font-weight: bold;">Email:</td>
                <td style="padding: 5px 0;">${userEmail}</td>
              </tr>
              <tr>
                <td style="padding: 5px 0; font-weight: bold;">Session ID:</td>
                <td style="padding: 5px 0; font-family: monospace; font-size: 12px;">${session_id}</td>
              </tr>
            </table>
          </div>
          
          <div style="background: #fef3c7; border: 1px solid #fcd34d; border-radius: 8px; padding: 15px; margin-bottom: 20px;">
            <p style="color: #92400e; margin: 0; font-size: 14px;">
              <strong>Current Status:</strong> ${onlineAgentsCount || 0} agent(s) online
            </p>
          </div>
          
          <p style="color: #6b7280; font-size: 14px; margin-bottom: 20px;">
            The customer's chat has been marked as "Waiting for Support". Please ensure an agent is available to assist them.
          </p>
          
          <p style="color: #9ca3af; font-size: 12px; margin-top: 30px; text-align: center;">
            This is an automated notification from ${siteName}
          </p>
        </div>
      </div>
    `;

    // Send email using Resend API directly
    const emailResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${siteName} <${senderEmail}>`,
        to: [adminEmail],
        subject: `⚠️ Chat Reassignment Failed - ${failureTypeText}`,
        html: emailHtml,
      }),
    });

    const emailResult = await emailResponse.json();

    if (!emailResponse.ok) {
      console.error("Email send failed:", emailResult);
      throw new Error(emailResult.message || 'Failed to send email');
    }

    console.log("Email sent successfully:", emailResult);

    // Log the notification in audit logs
    await supabase
      .from('audit_logs')
      .insert({
        action_type: 'chat_failure_notification_sent',
        entity_type: 'chat_session',
        entity_id: session_id,
        user_id: user_id,
        metadata: {
          failure_type,
          failure_reason,
          admin_email: adminEmail,
          email_id: emailResult.id,
        },
      });

    return new Response(
      JSON.stringify({ success: true, emailId: emailResult.id }),
      { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  } catch (error: any) {
    console.error("Error sending chat failure notification:", error);
    return new Response(
      JSON.stringify({ success: false, error: error.message }),
      { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }
});
