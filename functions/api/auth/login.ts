import { Env } from '../../utils/db';
import { createCookieHeader, createSessionToken } from '../../utils/auth';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const body = await request.json().catch(() => ({})) as { password?: string; pin?: string };
    const provided = (body.password || body.pin || '').trim();
    const expected = (env.APP_PASSWORD || '').trim();

    if (!expected) {
      return jsonResponse({ error: 'Server APP_PASSWORD is not configured in environment variables' }, 500, corsHeaders);
    }

    if (provided !== expected) {
      return jsonResponse({ error: 'Incorrect PIN or password' }, 401, corsHeaders);
    }

    // Generate signed token
    const token = await createSessionToken(expected);
    const cookieHeader = createCookieHeader(token, true);

    corsHeaders.set('Set-Cookie', cookieHeader);

    return jsonResponse({
      success: true,
      token,
      message: 'Authentication successful'
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Login failed' }, 500, corsHeaders);
  }
};
