/**
 * CJ Product Search - Admin Protected Endpoint
 * 
 * SECURITY:
 * - Authentication required
 * - Admin role verification
 * - Rate limited
 * - Input validation
 */

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  corsHeaders,
  corsPreflightResponse,
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
  getClientIp,
  sanitizeString,
  isValidString,
  errorResponse,
  successResponse,
  logSecurityEvent,
  verifyAuth,
  isAdmin,
} from "../_shared/security.ts";

interface CJSearchRequest {
  action: 'search' | 'categories' | 'details' | 'token';
  query?: string;
  pageNum?: number;
  pageSize?: number;
  categoryId?: string;
  productId?: string;
}

// Get access token from CJ API
async function getAccessToken(apiKey: string): Promise<string> {
  // CJ API key format: email@api@token
  // We need to use the refreshToken endpoint to get an access token
  const response = await fetch('https://developers.cjdropshipping.com/api2.0/v1/authentication/getAccessToken', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: apiKey.split('@api@')[0],
      password: apiKey.split('@api@')[1],
    }),
  });

  const data = await response.json();
  
  if (data.code === 200 && data.data?.accessToken) {
    return data.data.accessToken;
  }
  
  // If the token endpoint doesn't work, try using the key directly as a token
  // Some CJ API keys are already access tokens
  return apiKey;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return corsPreflightResponse();
  }

  const clientIp = getClientIp(req);
  const logContext = { functionName: 'cj-product-search', ip: clientIp };

  try {
    // Rate limit by IP
    const rateLimitResult = checkRateLimit(clientIp, RATE_LIMITS.authenticated);
    if (!rateLimitResult.allowed) {
      logSecurityEvent(logContext, 'Rate limit exceeded for CJ product search', 'warn');
      return rateLimitResponse(rateLimitResult);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Verify authentication
    const authResult = await verifyAuth(req, supabaseUrl, supabaseAnonKey);
    if (authResult.error) {
      logSecurityEvent(logContext, `Auth failed: ${authResult.error}`, 'warn');
      return errorResponse('Unauthorized', { status: 401 });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Verify user is admin
    const userIsAdmin = await isAdmin(supabase, authResult.user!.id);
    if (!userIsAdmin) {
      logSecurityEvent({ ...logContext, userId: authResult.user!.id }, 'Non-admin attempted CJ product search', 'warn');
      return errorResponse('Forbidden: Admin access required', { status: 403 });
    }

    const body: CJSearchRequest = await req.json();
    const { action } = body;
    
    // Validate action
    const validActions = ['search', 'categories', 'details', 'token'];
    if (!action || !validActions.includes(action)) {
      return errorResponse('Invalid action. Use: search, categories, or details', { status: 400 });
    }
    
    // Sanitize and validate inputs
    const query = sanitizeString(body.query, 200);
    const pageNum = Math.max(1, Math.min(1000, Number(body.pageNum) || 1));
    const pageSize = Math.max(1, Math.min(200, Number(body.pageSize) || 20));
    const categoryId = sanitizeString(body.categoryId, 50);
    const productId = sanitizeString(body.productId, 100);
    
    // Get API key from secrets
    const apiKey = Deno.env.get('CJ_DROPSHIPPING_API_KEY');

    if (!apiKey) {
      return errorResponse('CJ Dropshipping API key not configured', { status: 400 });
    }

    logSecurityEvent({ ...logContext, userId: authResult.user!.id, action: `cj_${action}` }, `CJ API request: ${action}`, 'info');

    // Try to get access token
    let accessToken: string;
    try {
      accessToken = await getAccessToken(apiKey);
    } catch (e) {
      // Fall back to using the API key directly
      accessToken = apiKey;
    }

    const headers = {
      'Content-Type': 'application/json',
      'CJ-Access-Token': accessToken,
    };

    // Get Categories
    if (action === 'categories') {
      const response = await fetch('https://developers.cjdropshipping.com/api2.0/v1/product/getCategory', {
        method: 'GET',
        headers,
      });

      const data = await response.json();
      if (data.code !== 200) {
        console.error('CJ API error:', JSON.stringify(data));
        return errorResponse(data.message || 'Failed to fetch categories', { status: 400 });
      }

      return successResponse({ success: true, categories: data.data });
    }

    // Get Product Details
    if (action === 'details' && productId) {
      const url = new URL('https://developers.cjdropshipping.com/api2.0/v1/product/query');
      url.searchParams.set('pid', productId);

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers,
      });

      const data = await response.json();
      if (data.code !== 200) {
        console.error('CJ API error:', JSON.stringify(data));
        return errorResponse(data.message || 'Failed to fetch product details', { status: 400 });
      }

      return successResponse({ success: true, product: data.data });
    }

    // Search Products using the standard list API (more reliable)
    if (action === 'search') {
      if (!query && !categoryId) {
        return errorResponse('Search query or category ID is required', { status: 400 });
      }

      const url = new URL('https://developers.cjdropshipping.com/api2.0/v1/product/list');
      url.searchParams.set('pageNum', pageNum.toString());
      url.searchParams.set('pageSize', pageSize.toString());
      
      if (query) {
        url.searchParams.set('productNameEn', query);
      }
      if (categoryId) {
        url.searchParams.set('categoryId', categoryId);
      }

      console.log('Fetching from CJ API:', url.toString());

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers,
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('CJ API HTTP error:', errorText);
        return errorResponse('Failed to fetch from CJ Dropshipping API', { status: response.status });
      }

      const data = await response.json();

      if (data.code !== 200) {
        console.error('CJ API error:', JSON.stringify(data));
        return errorResponse(data.message || 'CJ API error', { status: 400 });
      }

      // Transform CJ product data to our format
      const products = (data.data?.list || []).map((product: Record<string, unknown>) => ({
        pid: product.pid,
        productName: product.productNameEn || product.productName,
        productImage: product.productImage,
        sellPrice: parseFloat(String(product.sellPrice)) || 0,
        categoryName: product.categoryName || 'Uncategorized',
        productWeight: product.productWeight || 0,
        productSku: product.productSku || product.pid,
        listedNum: product.listedNum || 0,
        isVideo: product.isVideo === 1,
        isFreeShipping: product.addMarkStatus === 1 || product.isFreeShipping === true,
        inventory: product.stock || 0,
      }));

      return successResponse({ 
        success: true, 
        products,
        total: data.data?.total || products.length,
        pageNum: data.data?.pageNum || pageNum,
        pageSize: data.data?.pageSize || pageSize,
      });
    }

    return errorResponse('Invalid action. Use: search, categories, or details', { status: 400 });

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error in cj-product-search:', errorMessage);
    logSecurityEvent(logContext, `Error: ${errorMessage}`, 'error');
    return errorResponse('Internal server error', { status: 500 });
  }
});
