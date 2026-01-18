import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  corsHeaders,
  corsPreflightResponse,
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
  getClientIp,
  isValidUUID,
  sanitizeString,
  errorResponse,
  successResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyAuth,
  isAdmin,
} from "../_shared/security.ts";

interface PresenceUpdate {
  user_id: string;
  is_online: boolean;
  disconnect_reason?: 'logout' | 'offline' | 'manual_leave' | 'admin_removal' | 'reassigned' | 'browser_close';
}

// Track recently processed disconnect events to prevent duplicates
const processedDisconnects = new Map<string, number>();
const DUPLICATE_WINDOW_MS = 10000; // 10 second window to prevent duplicate messages

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const clientIp = getClientIp(req);
  const logContext = { functionName: 'agent-presence-update', ip: clientIp };

  try {
    // Rate limit by IP
    const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.authenticated);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(logContext, 'Rate limit exceeded for presence update', 'warn');
      return rateLimitResponse(rateLimitResult);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    
    // Verify authentication
    const authResult = await verifyAuth(req, supabaseUrl, supabaseAnonKey);
    if (authResult.error) {
      logSecurityEvent(logContext, `Auth failed: ${authResult.error}`, 'warn');
      return errorResponse('Unauthorized', { status: 401 });
    }

    const authenticatedUserId = authResult.user!.id;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Verify user is an admin (support agents are admins)
    const userIsAdmin = await isAdmin(supabase, authenticatedUserId);
    if (!userIsAdmin) {
      logSecurityEvent({ ...logContext, userId: authenticatedUserId }, 'Non-admin attempted presence update', 'warn');
      return errorResponse('Forbidden: Admin access required', { status: 403 });
    }

    // Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<PresenceUpdate>(req);
    
    if (parseError || !body) {
      return errorResponse(parseError || 'Invalid request body', { status: 400 });
    }

    const { user_id, is_online, disconnect_reason = 'offline' } = body;

    // Validate user_id is a valid UUID
    if (!user_id || !isValidUUID(user_id)) {
      return errorResponse('Invalid user ID format', { status: 400 });
    }

    // Ensure the authenticated user is updating their own presence
    if (user_id !== authenticatedUserId) {
      logSecurityEvent({ ...logContext, userId: authenticatedUserId }, `Attempted to update presence for different user: ${user_id}`, 'warn');
      return errorResponse('Forbidden: Can only update own presence', { status: 403 });
    }

    // Validate disconnect_reason
    const validReasons = ['logout', 'offline', 'manual_leave', 'admin_removal', 'reassigned', 'browser_close'];
    const sanitizedReason = validReasons.includes(disconnect_reason) ? disconnect_reason : 'offline';

    logSecurityEvent({ ...logContext, userId: user_id, action: 'presence_update' }, `Agent presence: ${is_online ? 'online' : 'offline'}`, 'info');

    // Get agent grace period setting
    const { data: gracePeriodSetting } = await supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'agent_reconnect_grace_period')
      .single();
    
    const agentGracePeriod = parseInt(gracePeriodSetting?.value || '30'); // Default 30 seconds

    // Update agent presence with disconnect timestamp if going offline
    const updateData: Record<string, unknown> = {
      user_id,
      is_online,
      last_seen_at: new Date().toISOString(),
    };

    if (!is_online) {
      updateData.disconnect_reason = sanitizedReason;
      updateData.disconnected_at = new Date().toISOString();
      updateData.grace_period_expires_at = new Date(Date.now() + agentGracePeriod * 1000).toISOString();
    } else {
      // Agent reconnecting - clear disconnect fields
      updateData.disconnect_reason = null;
      updateData.disconnected_at = null;
      updateData.grace_period_expires_at = null;
    }

    const { error } = await supabase
      .from('support_agent_presence')
      .upsert(updateData, {
        onConflict: 'user_id',
      });

    if (error) {
      throw error;
    }

    // If agent went offline, handle their active chats
    if (!is_online) {
      const { data: activeSessions } = await supabase
        .from('chat_sessions')
        .select('id, user_id')
        .eq('assigned_agent_id', user_id)
        .in('status', ['active', 'waiting_for_support']);

      if (activeSessions && activeSessions.length > 0) {
        // Get previous agent name for the system message
        let previousAgentName: string | null = null;
        
        for (const session of activeSessions) {
          // Check for duplicate processing
          const sessionKey = `${session.id}-${user_id}`;
          const lastProcessed = processedDisconnects.get(sessionKey);
          const now = Date.now();
          
          if (lastProcessed && (now - lastProcessed) < DUPLICATE_WINDOW_MS) {
            console.log('Skipping duplicate disconnect event for session:', session.id);
            continue;
          }
          processedDisconnects.set(sessionKey, now);

          // Get the agent name shown to user
          const { data: customerName } = await supabase
            .from('chat_customer_names')
            .select('indian_name_id')
            .eq('user_id', session.user_id)
            .single();

          if (customerName?.indian_name_id) {
            const { data: nameData } = await supabase
              .from('indian_names')
              .select('name')
              .eq('id', customerName.indian_name_id)
              .single();
            
            if (nameData) {
              previousAgentName = nameData.name;
            }
          }

          // Update session status to agent_disconnected
          await supabase
            .from('chat_sessions')
            .update({
              status: 'waiting_for_support',
              previous_agent_id: user_id,
              assigned_agent_id: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', session.id);

          // Insert system message about agent disconnect
          const systemMessage = 'The support agent has temporarily left the chat. Please wait while we connect you with another representative.';
          
          await supabase
            .from('chat_messages')
            .insert({
              user_id: session.user_id,
              sender_role: 'system',
              message: systemMessage,
              is_read: false,
            });

          // Log the disconnect event
          await supabase
            .from('chat_reassignment_logs')
            .insert({
              chat_session_id: session.id,
              user_id: session.user_id,
              previous_agent_id: user_id,
              new_agent_id: null,
              trigger_reason: `agent_${sanitizedReason}`,
              metadata: {
                action: 'agent_disconnect',
                disconnect_reason: sanitizedReason,
                previous_agent_name: previousAgentName,
                timestamp: new Date().toISOString(),
              },
            });

          // Trigger reassignment for the session
          await fetch(`${supabaseUrl}/functions/v1/chat-reassignment`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${supabaseServiceKey}`,
            },
            body: JSON.stringify({
              action: 'agent_available',
              chat_session_id: session.id,
              trigger_reason: `agent_${sanitizedReason}`,
            }),
          });
        }

        // Reset agent chat count
        await supabase
          .from('support_agent_presence')
          .update({ active_chat_count: 0 })
          .eq('user_id', user_id);

        // Check if agent disconnects frequently - notify admin
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const { count: disconnectCount } = await supabase
          .from('chat_reassignment_logs')
          .select('*', { count: 'exact', head: true })
          .eq('previous_agent_id', user_id)
          .like('trigger_reason', 'agent_%')
          .gte('created_at', oneHourAgo);

        if (disconnectCount && disconnectCount >= 5) {
          // Notify admin about frequent disconnects
          try {
            await fetch(`${supabaseUrl}/functions/v1/send-chat-failure-notification`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${supabaseServiceKey}`,
              },
              body: JSON.stringify({
                agent_id: user_id,
                failure_reason: `Agent has disconnected ${disconnectCount} times in the last hour`,
                failure_type: 'frequent_agent_disconnects',
              }),
            });
          } catch (emailError) {
            console.error('Failed to send frequent disconnect notification:', emailError);
          }
        }
      }
    } else {
      // Agent came back online - check if within grace period
      const { data: agentPresence } = await supabase
        .from('support_agent_presence')
        .select('disconnected_at, grace_period_expires_at')
        .eq('user_id', user_id)
        .single();

      if (agentPresence?.grace_period_expires_at) {
        const gracePeriodExpiry = new Date(agentPresence.grace_period_expires_at).getTime();
        const isWithinGracePeriod = Date.now() < gracePeriodExpiry;

        if (isWithinGracePeriod) {
          // Agent returned within grace period - try to restore their previous sessions
          const { data: recentSessions } = await supabase
            .from('chat_sessions')
            .select('id, user_id')
            .eq('previous_agent_id', user_id)
            .eq('status', 'waiting_for_support')
            .order('updated_at', { ascending: false })
            .limit(5);

          if (recentSessions && recentSessions.length > 0) {
            for (const session of recentSessions) {
              // Restore agent to session
              await supabase
                .from('chat_sessions')
                .update({
                  status: 'active',
                  assigned_agent_id: user_id,
                  previous_agent_id: null,
                })
                .eq('id', session.id);

              // Insert restoration message
              await supabase
                .from('chat_messages')
                .insert({
                  user_id: session.user_id,
                  sender_role: 'system',
                  message: 'Your support agent has reconnected and will continue assisting you.',
                  is_read: false,
                });

              // Log the restoration
              await supabase
                .from('chat_reassignment_logs')
                .insert({
                  chat_session_id: session.id,
                  user_id: session.user_id,
                  previous_agent_id: null,
                  new_agent_id: user_id,
                  trigger_reason: 'agent_reconnected_grace_period',
                  metadata: {
                    action: 'agent_restore',
                    timestamp: new Date().toISOString(),
                  },
                });
            }

            // Update agent chat count
            await supabase
              .from('support_agent_presence')
              .update({ 
                active_chat_count: recentSessions.length,
                disconnected_at: null,
                grace_period_expires_at: null,
                disconnect_reason: null,
              })
              .eq('user_id', user_id);

            return successResponse({ 
              success: true, 
              message: 'Agent restored within grace period',
              restored_sessions: recentSessions.length,
            });
          }
        }
      }

      // Agent came online normally - check for waiting chats
      const { data: autoAssign } = await supabase
        .from('platform_settings')
        .select('value')
        .eq('key', 'chat_auto_assign_on_availability')
        .single();

      if (autoAssign?.value !== 'false') {
        const { data: waitingSessions } = await supabase
          .from('chat_sessions')
          .select('id')
          .eq('status', 'waiting_for_support')
          .limit(5);

        if (waitingSessions && waitingSessions.length > 0) {
          for (const session of waitingSessions) {
            await fetch(`${supabaseUrl}/functions/v1/chat-reassignment`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${supabaseServiceKey}`,
              },
              body: JSON.stringify({
                action: 'agent_available',
                chat_session_id: session.id,
                trigger_reason: 'agent_became_available',
              }),
            });
          }
        }
      }
    }

    // Clean up old entries from processedDisconnects map
    const cleanupTime = Date.now() - DUPLICATE_WINDOW_MS * 2;
    for (const [key, timestamp] of processedDisconnects.entries()) {
      if (timestamp < cleanupTime) {
        processedDisconnects.delete(key);
      }
    }

    return successResponse({ success: true });

  } catch (error) {
    console.error('Agent presence update error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logSecurityEvent(logContext, `Error: ${errorMessage}`, 'error');
    return errorResponse('An unexpected error occurred', { status: 500 });
  }
});
