/**
 * Validate IFSC Code - Public Endpoint
 * 
 * SECURITY:
 * - Rate limited (prevent abuse)
 * - Input validation and sanitization
 * - No sensitive data exposure
 */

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
  sanitizeString,
} from '../_shared/security.ts';

// IFSC format: 4 letters + 0 + 6 alphanumeric characters
const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const MAX_IFSC_LENGTH = 11;

interface ValidateIfscRequest {
  ifsc?: string;
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const functionName = 'validate-ifsc';
  const clientIp = getClientIp(req);

  // SECURITY: Rate limit this public endpoint
  const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.public);
  if (!rateLimitResult.allowed) {
    logSecurityEvent(
      { functionName, ip: clientIp, action: 'rate_limit_exceeded' },
      'Rate limit exceeded for IFSC validation',
      'warn'
    );
    return rateLimitResponse(rateLimitResult);
  }

  try {
    // SECURITY: Parse and validate request body
    const { data: body, error: parseError } = await parseJsonBody<ValidateIfscRequest>(req);
    
    if (parseError) {
      return errorResponse(parseError, { status: 400 });
    }

    // SECURITY: Validate and sanitize IFSC input
    const ifsc = sanitizeString(body?.ifsc, MAX_IFSC_LENGTH).toUpperCase();
    
    if (!ifsc) {
      logSecurityEvent(
        { functionName, ip: clientIp, action: 'validation_failed' },
        'No IFSC code provided',
        'info'
      );
      return new Response(
        JSON.stringify({ valid: false, error: 'IFSC code is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // SECURITY: Validate IFSC format before making external API call
    if (!IFSC_PATTERN.test(ifsc)) {
      logSecurityEvent(
        { functionName, ip: clientIp, action: 'invalid_format' },
        `Invalid IFSC format: ${ifsc.substring(0, 4)}***`,
        'info'
      );
      return successResponse({ valid: false, error: 'Invalid IFSC format' });
    }

    // Call Razorpay IFSC API (free, no API key needed)
    console.log(`Validating IFSC: ${ifsc.substring(0, 4)}****`);
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout
    
    try {
      const response = await fetch(`https://ifsc.razorpay.com/${ifsc}`, {
        signal: controller.signal,
      });
      
      clearTimeout(timeoutId);
      
      if (!response.ok) {
        logSecurityEvent(
          { functionName, ip: clientIp, action: 'ifsc_not_found' },
          `Bank not found for IFSC: ${ifsc.substring(0, 4)}****`,
          'info'
        );
        return successResponse({ valid: false, error: 'Invalid IFSC code' });
      }

      const bankData = await response.json();
      
      // SECURITY: Only return safe, non-sensitive bank information
      return successResponse({
        valid: true,
        bank: sanitizeString(bankData.BANK, 100),
        branch: sanitizeString(bankData.BRANCH, 100),
        city: sanitizeString(bankData.CITY, 50),
        state: sanitizeString(bankData.STATE, 50),
        // Omitting full address for privacy
      });
    } catch (fetchError) {
      clearTimeout(timeoutId);
      if ((fetchError as Error).name === 'AbortError') {
        return errorResponse('Validation service timeout', { status: 504 });
      }
      throw fetchError;
    }
  } catch (error) {
    console.error('IFSC validation error:', error);
    return errorResponse('Failed to validate IFSC', { status: 500 });
  }
});
