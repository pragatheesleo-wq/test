/**
 * AI Support Chat - Authenticated Endpoint
 * 
 * SECURITY:
 * - Authentication required
 * - Rate limited (prevent AI abuse)
 * - Input validation
 * - Message sanitization
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  corsHeaders,
  corsPreflightResponse,
  errorResponse,
  checkRateLimit,
  rateLimitResponse,
  getClientIp,
  logSecurityEvent,
  parseJsonBody,
  verifyAuth,
  sanitizeString,
} from '../_shared/security.ts';

interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface ChatRequest {
  messages?: Message[];
  stream?: boolean;
}

// Rate limit config for AI chat (stricter to prevent abuse)
const AI_RATE_LIMIT = {
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 20, // 20 messages per minute
  keyPrefix: 'ai_chat',
};

// Max message length to prevent prompt injection attempts
const MAX_MESSAGE_LENGTH = 10000;
const MAX_MESSAGES = 50;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const functionName = 'ai-support-chat';
  const clientIp = getClientIp(req);

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    // SECURITY: Verify authentication
    const authResult = await verifyAuth(req, supabaseUrl, supabaseAnonKey);
    if (!authResult.user) {
      return errorResponse('Unauthorized. Please log in to use AI chat.', { status: 401 });
    }

    // SECURITY: Rate limit by user ID (authenticated)
    const rateLimitResult = checkRateLimit(authResult.user.id, AI_RATE_LIMIT);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(
        { functionName, ip: clientIp, userId: authResult.user.id, action: 'rate_limit_exceeded' },
        'AI chat rate limit exceeded',
        'warn'
      );
      return rateLimitResponse(rateLimitResult);
    }

    const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
    if (!LOVABLE_API_KEY) {
      console.error('LOVABLE_API_KEY is not configured');
      return errorResponse('AI service is not configured', { status: 503 });
    }

    // SECURITY: Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<ChatRequest>(req);
    if (parseError) {
      return errorResponse(parseError, { status: 400 });
    }

    const { messages, stream = true } = body || {};

    // SECURITY: Validate messages array
    if (!messages || !Array.isArray(messages)) {
      return errorResponse('Messages array is required', { status: 400 });
    }

    // SECURITY: Limit number of messages
    if (messages.length > MAX_MESSAGES) {
      return errorResponse(`Maximum ${MAX_MESSAGES} messages allowed`, { status: 400 });
    }

    // SECURITY: Validate and sanitize each message
    const sanitizedMessages: Message[] = [];
    for (const msg of messages) {
      if (!msg || typeof msg !== 'object') {
        return errorResponse('Invalid message format', { status: 400 });
      }

      if (!['user', 'assistant', 'system'].includes(msg.role)) {
        return errorResponse('Invalid message role', { status: 400 });
      }

      if (typeof msg.content !== 'string') {
        return errorResponse('Message content must be a string', { status: 400 });
      }

      // SECURITY: Enforce message length limit
      const sanitizedContent = sanitizeString(msg.content, MAX_MESSAGE_LENGTH);
      
      sanitizedMessages.push({
        role: msg.role,
        content: sanitizedContent,
      });
    }

    console.log('Processing AI chat request with', sanitizedMessages.length, 'messages');

    const systemPrompt = `You are a friendly and professional AI customer support assistant for Afflux, an affiliate commerce platform. Your role is to help users with:

1. **Account Issues**: Help with login problems, password resets, account verification
2. **KYC Process**: Guide users through the KYC (Know Your Customer) verification process
3. **Storefront Setup**: Assist with creating and customizing their affiliate storefronts
4. **Product Management**: Help with adding products, setting prices, and managing inventory
5. **Orders & Payments**: Answer questions about order status, payment processing, and payouts
6. **Commission & Earnings**: Explain commission structures and help track earnings
7. **Technical Support**: Troubleshoot common technical issues

**Guidelines:**
- Be concise but helpful
- If you don't know something specific about a user's account, suggest they check their dashboard or contact a human admin
- For sensitive account changes, always recommend users go through official channels
- Be empathetic and patient
- Use bullet points and clear formatting when explaining steps
- If a question is outside your scope, politely redirect to human support

**Important:** You cannot access actual user data, account balances, or make changes to accounts. You can only provide general guidance and support.`;

    const allMessages: Message[] = [
      { role: 'system', content: systemPrompt },
      ...sanitizedMessages,
    ];

    const response = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: allMessages,
        stream,
        max_tokens: 1024,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('AI gateway error:', response.status, errorText);
      
      if (response.status === 429) {
        return new Response(
          JSON.stringify({ error: 'AI service is temporarily busy. Please try again in a moment.' }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      
      if (response.status === 402) {
        return new Response(
          JSON.stringify({ error: 'AI service quota exceeded. Please contact support.' }),
          { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      
      return errorResponse('AI service error', { status: 500 });
    }

    if (stream) {
      return new Response(response.body, {
        headers: { ...corsHeaders, 'Content-Type': 'text/event-stream' },
      });
    } else {
      const data = await response.json();
      return new Response(JSON.stringify(data), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  } catch (error) {
    console.error('Error in ai-support-chat function:', error);
    return errorResponse('An unexpected error occurred', { status: 500 });
  }
});
