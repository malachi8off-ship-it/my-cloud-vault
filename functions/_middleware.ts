import { getCorsHeaders, handleOptions } from './utils/cors';
import { extractAuthToken, verifySessionToken } from './utils/auth';
import { Env } from './utils/db';

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env, next } = context;
  const url = new URL(request.url);

  // 1. Handle CORS Preflight OPTIONS requests immediately
  if (request.method === 'OPTIONS') {
    return handleOptions(request);
  }

  // 2. Check if route is an API route that requires authentication
  if (url.pathname.startsWith('/api/')) {
    // Exempted public endpoints:
    // - /api/auth/login
    // - /api/share/[token]/meta
    // - /api/share/[token]/chunk/...
    const isLoginEndpoint = url.pathname === '/api/auth/login';
    const isPublicShareEndpoint = url.pathname.startsWith('/api/share/') && 
      !url.pathname.endsWith('/index') && 
      url.pathname !== '/api/share/list';
    const isPublicSharesReadEndpoint = url.pathname.startsWith('/api/shares/') && request.method === 'GET';

    if (!isLoginEndpoint && !isPublicShareEndpoint && !isPublicSharesReadEndpoint) {
      const token = extractAuthToken(request);
      const secret = (env.APP_PASSWORD || '').trim();

      const isValid = await verifySessionToken(token, secret);
      if (!isValid) {
        const corsHeaders = getCorsHeaders(request);
        corsHeaders.set('Content-Type', 'application/json');
        return new Response(JSON.stringify({
          error: 'Unauthorized: Invalid or missing session token. Please log in again.'
        }), {
          status: 401,
          headers: corsHeaders
        });
      }
    }
  }

  // 3. Process the request
  const response = await next();

  // 4. Attach CORS headers to response
  const corsHeaders = getCorsHeaders(request);
  const newHeaders = new Headers(response.headers);
  corsHeaders.forEach((value, key) => {
    newHeaders.set(key, value);
  });

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders
  });
};
