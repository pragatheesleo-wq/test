/**
 * Security Utilities for Edge Functions
 * 
 * OWASP Best Practices Implementation:
 * - Rate limiting (IP + User based)
 * - Input validation and sanitization
 * - Secure error handling
 * - Request logging
 */

import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// ============================================================================
// CORS Headers (standardized across all functions)
// ============================================================================
export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-forwarded-for, cf-connecting-ip',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
};

// ============================================================================
// Rate Limiting
// ============================================================================

interface RateLimitConfig {
  windowMs: number;      // Time window in milliseconds
  maxRequests: number;   // Max requests per window
  keyPrefix: string;     // Prefix for rate limit key
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
  retryAfter?: number;   // Seconds until reset
}

// In-memory rate limit store (per-instance, resets on cold start)
// For production, consider using Supabase table or external cache like Upstash Redis
const rateLimitStore = new Map<string, { count: number; resetAt: number }>();

// Default rate limit configurations by endpoint type
export const RATE_LIMITS = {
  // Public endpoints - stricter limits
  public: { windowMs: 60 * 1000, maxRequests: 10, keyPrefix: 'public' },
  // Auth endpoints - prevent brute force
  auth: { windowMs: 15 * 60 * 1000, maxRequests: 5, keyPrefix: 'auth' },
  // Authenticated endpoints - reasonable limits
  authenticated: { windowMs: 60 * 1000, maxRequests: 60, keyPrefix: 'auth_user' },
  // Admin endpoints - higher limits
  admin: { windowMs: 60 * 1000, maxRequests: 100, keyPrefix: 'admin' },
  // MFA/OTP endpoints - very strict
  mfa: { windowMs: 15 * 60 * 1000, maxRequests: 3, keyPrefix: 'mfa' },
  // Email endpoints - prevent spam
  email: { windowMs: 60 * 60 * 1000, maxRequests: 10, keyPrefix: 'email' },
} as const;

/**
 * Extract client IP from request headers
 * Checks multiple headers for proxied requests (Cloudflare, etc.)
 */
export function getClientIp(req: Request): string {
  const cfConnectingIp = req.headers.get('cf-connecting-ip');
  const xForwardedFor = req.headers.get('x-forwarded-for');
  const xRealIp = req.headers.get('x-real-ip');
  
  if (cfConnectingIp) return cfConnectingIp;
  if (xForwardedFor) return xForwardedFor.split(',')[0].trim();
  if (xRealIp) return xRealIp;
  
  return 'unknown';
}

/**
 * Check rate limit for a given key
 * Returns whether the request should be allowed and remaining quota
 */
export function checkRateLimit(
  key: string,
  config: RateLimitConfig = RATE_LIMITS.authenticated
): RateLimitResult {
  const now = Date.now();
  const fullKey = `${config.keyPrefix}:${key}`;
  const entry = rateLimitStore.get(fullKey);
  
  // If no entry or window expired, create new entry
  if (!entry || entry.resetAt <= now) {
    const resetAt = now + config.windowMs;
    rateLimitStore.set(fullKey, { count: 1, resetAt });
    return {
      allowed: true,
      remaining: config.maxRequests - 1,
      resetAt: new Date(resetAt),
    };
  }
  
  // Increment count
  entry.count++;
  
  // Check if over limit
  if (entry.count > config.maxRequests) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
    return {
      allowed: false,
      remaining: 0,
      resetAt: new Date(entry.resetAt),
      retryAfter,
    };
  }
  
  return {
    allowed: true,
    remaining: config.maxRequests - entry.count,
    resetAt: new Date(entry.resetAt),
  };
}

/**
 * Generate rate-limited error response with proper headers
 */
export function rateLimitResponse(result: RateLimitResult): Response {
  return new Response(
    JSON.stringify({
      error: 'Too many requests. Please try again later.',
      retryAfter: result.retryAfter,
      resetAt: result.resetAt.toISOString(),
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Retry-After': String(result.retryAfter || 60),
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': result.resetAt.toISOString(),
      },
    }
  );
}

// Clean up expired entries periodically
const CLEANUP_INTERVAL = 5 * 60 * 1000; // 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
}, CLEANUP_INTERVAL);

// ============================================================================
// Input Validation and Sanitization
// ============================================================================

/**
 * Escape HTML special characters to prevent XSS
 */
export function escapeHtml(str: string | undefined | null): string {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
}

/**
 * Validate email format
 */
export function isValidEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  // RFC 5322 compliant regex (simplified)
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email) && email.length <= 254;
}

/**
 * Validate UUID format
 */
export function isValidUUID(uuid: string): boolean {
  if (!uuid || typeof uuid !== 'string') return false;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidRegex.test(uuid);
}

/**
 * Validate string with length limits
 */
export function isValidString(
  str: unknown,
  options: { minLength?: number; maxLength?: number; pattern?: RegExp } = {}
): boolean {
  if (typeof str !== 'string') return false;
  const { minLength = 0, maxLength = 10000, pattern } = options;
  if (str.length < minLength || str.length > maxLength) return false;
  if (pattern && !pattern.test(str)) return false;
  return true;
}

/**
 * Validate and sanitize a string input
 */
export function sanitizeString(str: unknown, maxLength = 10000): string {
  if (typeof str !== 'string') return '';
  return str.trim().slice(0, maxLength);
}

/**
 * Validate positive number
 */
export function isValidPositiveNumber(num: unknown): boolean {
  if (typeof num !== 'number') return false;
  return Number.isFinite(num) && num > 0;
}

/**
 * Validate non-negative number
 */
export function isValidNonNegativeNumber(num: unknown): boolean {
  if (typeof num !== 'number') return false;
  return Number.isFinite(num) && num >= 0;
}

/**
 * Remove unexpected fields from an object (allowlist approach)
 */
export function pickFields<T extends Record<string, unknown>>(
  obj: Record<string, unknown>,
  allowedFields: string[]
): Partial<T> {
  const result: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in obj) {
      result[field] = obj[field];
    }
  }
  return result as Partial<T>;
}

// ============================================================================
// Authentication Helpers
// ============================================================================

interface AuthResult {
  user: { id: string; email?: string } | null;
  error: string | null;
}

/**
 * Verify JWT and get user from authorization header
 * Returns user object or null with error message
 */
export async function verifyAuth(
  req: Request,
  supabaseUrl: string,
  supabaseAnonKey: string
): Promise<AuthResult> {
  const authHeader = req.headers.get('authorization');
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { user: null, error: 'Missing or invalid authorization header' };
  }
  
  const token = authHeader.replace('Bearer ', '');
  
  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  
  const { data: { user }, error } = await supabase.auth.getUser();
  
  if (error || !user) {
    return { user: null, error: error?.message || 'Invalid or expired token' };
  }
  
  return { user: { id: user.id, email: user.email }, error: null };
}

/**
 * Check if user has admin role
 */
export async function isAdmin(
  supabase: SupabaseClient,
  userId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from('user_roles')
    .select('role')
    .eq('user_id', userId)
    .single();
  
  if (error || !data) return false;
  return data.role === 'admin';
}

// ============================================================================
// Error Response Helpers
// ============================================================================

interface ErrorResponseOptions {
  status?: number;
  logError?: boolean;
  internalMessage?: string;
}

/**
 * Create a standardized error response
 * Hides internal details from client (OWASP security)
 */
export function errorResponse(
  publicMessage: string,
  options: ErrorResponseOptions = {}
): Response {
  const { status = 500, logError = true, internalMessage } = options;
  
  // Log internal message if provided (never exposed to client)
  if (logError && internalMessage) {
    console.error(`[Security] ${internalMessage}`);
  }
  
  return new Response(
    JSON.stringify({ error: publicMessage }),
    {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

/**
 * Create a success response
 */
export function successResponse(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

/**
 * Create CORS preflight response
 */
export function corsPreflightResponse(): Response {
  return new Response(null, { headers: corsHeaders });
}

// ============================================================================
// Request Logging (for audit trails)
// ============================================================================

interface LogContext {
  functionName: string;
  userId?: string;
  ip?: string;
  action?: string;
}

/**
 * Log security-relevant events
 * Can be extended to write to audit_logs table
 */
export function logSecurityEvent(
  context: LogContext,
  message: string,
  level: 'info' | 'warn' | 'error' = 'info'
): void {
  const timestamp = new Date().toISOString();
  const logData = {
    timestamp,
    function: context.functionName,
    userId: context.userId || 'anonymous',
    ip: context.ip || 'unknown',
    action: context.action,
    message,
    level,
  };
  
  // Use appropriate console method based on level
  switch (level) {
    case 'error':
      console.error('[Security]', JSON.stringify(logData));
      break;
    case 'warn':
      console.warn('[Security]', JSON.stringify(logData));
      break;
    default:
      console.log('[Security]', JSON.stringify(logData));
  }
}

// ============================================================================
// Password Validation
// ============================================================================

/**
 * Validate password strength
 * Minimum 8 characters, at least one letter and one number
 */
export function isStrongPassword(password: string): { valid: boolean; message?: string } {
  if (!password || typeof password !== 'string') {
    return { valid: false, message: 'Password is required' };
  }
  
  if (password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long' };
  }
  
  if (password.length > 128) {
    return { valid: false, message: 'Password must be less than 128 characters' };
  }
  
  // Check for at least one letter and one number
  if (!/[a-zA-Z]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one letter' };
  }
  
  if (!/[0-9]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one number' };
  }
  
  return { valid: true };
}

// ============================================================================
// JSON Body Parser with Validation
// ============================================================================

/**
 * Safely parse JSON request body with size limit
 */
export async function parseJsonBody<T = Record<string, unknown>>(
  req: Request,
  maxSizeBytes = 1024 * 100 // 100KB default
): Promise<{ data: T | null; error: string | null }> {
  try {
    // Check content-type
    const contentType = req.headers.get('content-type');
    if (!contentType?.includes('application/json')) {
      return { data: null, error: 'Content-Type must be application/json' };
    }
    
    // Check content-length if provided
    const contentLength = req.headers.get('content-length');
    if (contentLength && parseInt(contentLength) > maxSizeBytes) {
      return { data: null, error: 'Request body too large' };
    }
    
    const text = await req.text();
    
    // Enforce size limit
    if (text.length > maxSizeBytes) {
      return { data: null, error: 'Request body too large' };
    }
    
    if (!text) {
      return { data: {} as T, error: null };
    }
    
    const data = JSON.parse(text) as T;
    return { data, error: null };
  } catch (err) {
    return { data: null, error: 'Invalid JSON in request body' };
  }
}
