import { Env } from '../../utils/db';
import { extractAuthToken, verifySessionToken } from '../../utils/auth';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  const token = extractAuthToken(request);
  const secret = env.APP_PASSWORD || '';
  const isValid = await verifySessionToken(token, secret);

  if (!isValid) {
    return jsonResponse({ authenticated: false }, 401, corsHeaders);
  }

  return jsonResponse({ authenticated: true }, 200, corsHeaders);
};
