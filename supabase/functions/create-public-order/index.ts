/**
 * Create Public Order - Public Endpoint
 * 
 * SECURITY:
 * - Rate limited (prevent order fraud)
 * - Geo-blocking for restricted regions
 * - VPN/Proxy detection
 * - Input validation
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  corsPreflightResponse,
  errorResponse,
  successResponse,
  checkRateLimit,
  rateLimitResponse,
  getClientIp,
  RATE_LIMITS,
  logSecurityEvent,
  corsHeaders,
} from '../_shared/security.ts';

// List of restricted country codes
const RESTRICTED_COUNTRIES = ['IN']; // India

// Known VPN/Proxy detection indicators
const VPN_INDICATORS = ['vpn', 'proxy', 'tor', 'hosting', 'datacenter'];

interface GeoData {
  country: string;
  countryCode: string;
  isProxy: boolean;
  isVpn: boolean;
  org: string;
}

async function getGeoData(ip: string): Promise<GeoData | null> {
  try {
    // SECURITY: Timeout for external API calls
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    
    const response = await fetch(
      `http://ip-api.com/json/${ip}?fields=status,country,countryCode,org,proxy,hosting`,
      { signal: controller.signal }
    );
    
    clearTimeout(timeoutId);
    
    const data = await response.json();
    
    if (data.status === 'success') {
      const orgLower = (data.org || '').toLowerCase();
      const isVpnOrProxy = data.proxy || data.hosting || 
        VPN_INDICATORS.some(indicator => orgLower.includes(indicator));
      
      return {
        country: data.country || 'Unknown',
        countryCode: data.countryCode || '',
        isProxy: data.proxy || false,
        isVpn: isVpnOrProxy,
        org: data.org || ''
      };
    }
    return null;
  } catch (error) {
    console.error('Geo lookup error:', error);
    return null;
  }
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const functionName = 'create-public-order';
  const clientIp = getClientIp(req);

  // SECURITY: Rate limit this public endpoint strictly
  const rateLimitResult = checkRateLimit(clientIp, {
    windowMs: 60 * 1000,
    maxRequests: 5, // Only 5 attempts per minute
    keyPrefix: 'public_order',
  });
  
  if (!rateLimitResult.allowed) {
    logSecurityEvent(
      { functionName, ip: clientIp, action: 'rate_limit_exceeded' },
      'Rate limit exceeded for public order creation',
      'warn'
    );
    return rateLimitResponse(rateLimitResult);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    
    if (!supabaseUrl || !supabaseAnonKey) {
      return errorResponse('Service unavailable', { status: 503 });
    }
    
    const supabase = createClient(supabaseUrl, supabaseAnonKey);
    
    // Get custom error message from platform settings
    const { data: settingData } = await supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'order_failed_message')
      .maybeSingle();
    
    const customErrorMessage = settingData?.value || 
      'Order not available in India or you are using VPN, fake order.';
    
    // SECURITY: Perform geo detection
    console.log('Checking geo for IP:', clientIp.substring(0, clientIp.indexOf('.') + 4) + '***');
    const geoData = await getGeoData(clientIp);
    
    if (geoData) {
      // Check if from restricted country
      if (RESTRICTED_COUNTRIES.includes(geoData.countryCode)) {
        logSecurityEvent(
          { functionName, ip: clientIp, action: 'blocked_region' },
          `Order blocked - Restricted country: ${geoData.countryCode}`,
          'warn'
        );
        return new Response(
          JSON.stringify({ 
            error: customErrorMessage,
            disabled: true,
            reason: 'restricted_region'
          }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      
      // Check for VPN/Proxy
      if (geoData.isVpn || geoData.isProxy) {
        logSecurityEvent(
          { functionName, ip: clientIp, action: 'blocked_vpn' },
          `Order blocked - VPN/Proxy detected`,
          'warn'
        );
        return new Response(
          JSON.stringify({ 
            error: customErrorMessage,
            disabled: true,
            reason: 'vpn_detected'
          }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    // Public order creation is disabled - only admin can create orders
    logSecurityEvent(
      { functionName, ip: clientIp, action: 'orders_disabled' },
      'Public order creation attempted - returning disabled message',
      'info'
    );
    
    return new Response(
      JSON.stringify({ 
        error: customErrorMessage,
        disabled: true,
        reason: 'orders_disabled'
      }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Error processing request:', error);
    return errorResponse('An error occurred while processing your request.', { status: 500 });
  }
});
