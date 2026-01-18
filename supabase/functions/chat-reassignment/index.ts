import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  corsHeaders,
  corsPreflightResponse,
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
  getClientIp,
  isValidUUID,
  errorResponse,
  successResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyAuth,
  isAdmin,
} from "../_shared/security.ts";

interface ReassignmentRequest {
  action: 'user_left' | 'user_reconnected' | 'manual_assign' | 'manual_unassign' | 'inactivity_timeout' | 'agent_available';
  user_id?: string;
  chat_session_id?: string;
  trigger_reason?: string;
  target_agent_id?: string;
  admin_id?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const clientIp = getClientIp(req);
  const logContext = { functionName: 'chat-reassignment', ip: clientIp };

  try {
    // Rate limit by IP
    const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.authenticated);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(logContext, 'Rate limit exceeded for chat reassignment', 'warn');
      return rateLimitResponse(rateLimitResult);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    
    // Check if this is a server-to-server call (from other edge functions)
    const authHeader = req.headers.get('authorization');
    let authenticatedUserId: string | null = null;
    let isServiceCall = false;

    if (authHeader?.includes(supabaseServiceKey)) {
      isServiceCall = true;
    } else {
      // Verify user authentication
      const authResult = await verifyAuth(req, supabaseUrl, supabaseAnonKey);
      if (authResult.error) {
        logSecurityEvent(logContext, `Auth failed: ${authResult.error}`, 'warn');
        return errorResponse('Unauthorized', { status: 401 });
      }
      authenticatedUserId = authResult.user!.id;
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<ReassignmentRequest>(req);
    
    if (parseError || !body) {
      return errorResponse(parseError || 'Invalid request body', { status: 400 });
    }

    const { action, user_id, chat_session_id, trigger_reason, target_agent_id, admin_id } = body;

    // Validate action
    const validActions = ['user_left', 'user_reconnected', 'manual_assign', 'manual_unassign', 'inactivity_timeout', 'agent_available'];
    if (!action || !validActions.includes(action)) {
      return errorResponse('Invalid action', { status: 400 });
    }

    // Validate UUIDs if provided
    if (user_id && !isValidUUID(user_id)) {
      return errorResponse('Invalid user_id format', { status: 400 });
    }
    if (chat_session_id && !isValidUUID(chat_session_id)) {
      return errorResponse('Invalid chat_session_id format', { status: 400 });
    }
    if (target_agent_id && !isValidUUID(target_agent_id)) {
      return errorResponse('Invalid target_agent_id format', { status: 400 });
    }
    if (admin_id && !isValidUUID(admin_id)) {
      return errorResponse('Invalid admin_id format', { status: 400 });
    }

    // For manual actions, verify admin privileges
    if ((action === 'manual_assign' || action === 'manual_unassign') && !isServiceCall) {
      if (!authenticatedUserId) {
        return errorResponse('Authentication required', { status: 401 });
      }
      
      const userIsAdmin = await isAdmin(supabase, authenticatedUserId);
      if (!userIsAdmin) {
        logSecurityEvent({ ...logContext, userId: authenticatedUserId }, 'Non-admin attempted manual chat reassignment', 'warn');
        return errorResponse('Forbidden: Admin access required', { status: 403 });
      }
    }

    // For user actions, verify the user owns the session
    if ((action === 'user_left' || action === 'user_reconnected') && !isServiceCall) {
      if (!authenticatedUserId) {
        return errorResponse('Authentication required', { status: 401 });
      }
      if (user_id && user_id !== authenticatedUserId) {
        logSecurityEvent({ ...logContext, userId: authenticatedUserId }, `Attempted to modify session for different user: ${user_id}`, 'warn');
        return errorResponse('Forbidden: Can only modify own sessions', { status: 403 });
      }
    }

    logSecurityEvent({ ...logContext, userId: authenticatedUserId || 'service', action: `chat_${action}` }, `Chat reassignment: ${action}`, 'info');

    // Get settings for logging purposes
    const { data: settingsData } = await supabase
      .from('platform_settings')
      .select('key, value')
      .in('key', ['chat_enable_reassignment_logs']);

    const settings: Record<string, string> = {};
    settingsData?.forEach(s => { settings[s.key] = s.value; });
    const enableLogs = settings.chat_enable_reassignment_logs !== 'false';

    // Get or create chat session
    let session;
    if (chat_session_id) {
      const { data } = await supabase
        .from('chat_sessions')
        .select('*')
        .eq('id', chat_session_id)
        .single();
      session = data;
    } else if (user_id) {
      const { data } = await supabase
        .from('chat_sessions')
        .select('*')
        .eq('user_id', user_id)
        .maybeSingle();
      session = data;
    }

    // Create new session if doesn't exist (WITHOUT agent assignment)
    if (!session && user_id) {
      const { data: newSession } = await supabase
        .from('chat_sessions')
        .insert({
          user_id,
          status: 'waiting_for_support',
          assigned_agent_id: null, // No auto-assignment
        })
        .select()
        .single();
      session = newSession;
      console.log('Created new chat session without agent:', session?.id);
    }

    if (!session) {
      return errorResponse('Session not found', { status: 404 });
    }

    const previousAgentId = session.assigned_agent_id;

    // Handle different actions
    if (action === 'user_left' || action === 'inactivity_timeout') {
      // Just update session status - NO auto-reassignment
      await supabase
        .from('chat_sessions')
        .update({
          status: 'user_left',
          user_left_at: new Date().toISOString(),
        })
        .eq('id', session.id);

      console.log('User left - no auto-reassignment, waiting for admin action');

    } else if (action === 'user_reconnected') {
      // User returned - just mark as active, NO agent assignment
      await supabase
        .from('chat_sessions')
        .update({
          status: session.assigned_agent_id ? 'active' : 'waiting_for_support',
          last_user_activity_at: new Date().toISOString(),
          user_left_at: null,
          grace_period_expires_at: null,
        })
        .eq('id', session.id);

      console.log('User reconnected - keeping existing agent state (no auto-assignment)');

    } else if (action === 'manual_assign' && target_agent_id) {
      // ONLY manual assignment by admin is allowed
      const effectiveAdminId = admin_id || authenticatedUserId;
      console.log('Manual agent assignment by admin:', effectiveAdminId, 'to agent:', target_agent_id);

      // Get a random name for the agent
      let newAgentName: string | null = null;
      const { data: namesData } = await supabase
        .from('indian_names')
        .select('id, name')
        .eq('is_active', true)
        .limit(20);

      if (namesData && namesData.length > 0) {
        const selectedName = namesData[Math.floor(Math.random() * namesData.length)];
        newAgentName = selectedName.name;

        // Update or insert the customer name mapping
        await supabase
          .from('chat_customer_names')
          .upsert({
            user_id: session.user_id,
            indian_name_id: selectedName.id,
            assigned_at: new Date().toISOString(),
          }, {
            onConflict: 'user_id',
          });
      }

      // Assign the agent
      await supabase
        .from('chat_sessions')
        .update({
          status: 'active',
          assigned_agent_id: target_agent_id,
          user_left_at: null,
          grace_period_expires_at: null,
        })
        .eq('id', session.id);

      // Update agent presence count
      const { data: presenceData } = await supabase
        .from('support_agent_presence')
        .select('active_chat_count')
        .eq('user_id', target_agent_id)
        .single();

      if (presenceData) {
        await supabase
          .from('support_agent_presence')
          .update({
            active_chat_count: presenceData.active_chat_count + 1,
          })
          .eq('user_id', target_agent_id);
      }

      // Insert system message about assignment
      if (newAgentName) {
        await supabase
          .from('chat_messages')
          .insert({
            user_id: session.user_id,
            sender_role: 'admin',
            message: `${newAgentName} has joined the chat and will assist you.`,
            is_read: false,
          });
      }

      // Log the assignment
      if (enableLogs) {
        await supabase
          .from('chat_reassignment_logs')
          .insert({
            chat_session_id: session.id,
            user_id: session.user_id,
            previous_agent_id: previousAgentId,
            new_agent_id: target_agent_id,
            trigger_reason: 'manual_admin_assignment',
            metadata: {
              action,
              admin_id: effectiveAdminId,
              new_agent_name: newAgentName,
              timestamp: new Date().toISOString(),
            },
          });
      }

      return successResponse({
        success: true,
        session_id: session.id,
        new_agent_id: target_agent_id,
        new_agent_name: newAgentName,
        was_assigned: true,
      });

    } else if (action === 'manual_unassign') {
      // Manual unassignment by admin
      const effectiveAdminId = admin_id || authenticatedUserId;
      console.log('Manual agent unassignment by admin:', effectiveAdminId);

      // Remove agent assignment
      await supabase
        .from('chat_sessions')
        .update({
          status: 'waiting_for_support',
          assigned_agent_id: null,
          previous_agent_id: previousAgentId,
        })
        .eq('id', session.id);

      // Decrement previous agent's chat count
      if (previousAgentId) {
        const { data: presenceData } = await supabase
          .from('support_agent_presence')
          .select('active_chat_count')
          .eq('user_id', previousAgentId)
          .single();

        if (presenceData && presenceData.active_chat_count > 0) {
          await supabase
            .from('support_agent_presence')
            .update({
              active_chat_count: presenceData.active_chat_count - 1,
            })
            .eq('user_id', previousAgentId);
        }
      }

      // Remove customer name
      await supabase
        .from('chat_customer_names')
        .delete()
        .eq('user_id', session.user_id);

      // Log the unassignment
      if (enableLogs) {
        await supabase
          .from('chat_reassignment_logs')
          .insert({
            chat_session_id: session.id,
            user_id: session.user_id,
            previous_agent_id: previousAgentId,
            new_agent_id: null,
            trigger_reason: 'manual_admin_unassignment',
            metadata: {
              action,
              admin_id: effectiveAdminId,
              timestamp: new Date().toISOString(),
            },
          });
      }

      return successResponse({
        success: true,
        session_id: session.id,
        was_unassigned: true,
      });
    }

    return successResponse({
      success: true,
      session_id: session.id,
      message: 'Session updated - no auto-assignment performed',
      status: session.assigned_agent_id ? 'assigned' : 'waiting_for_support',
    });

  } catch (error) {
    console.error('Chat reassignment error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logSecurityEvent(logContext, `Error: ${errorMessage}`, 'error');
    return errorResponse('An unexpected error occurred', { status: 500 });
  }
});
