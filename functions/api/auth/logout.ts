import { createClearCookieHeader } from '../../utils/auth';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestPost: PagesFunction = async (context) => {
  const { request } = context;
  const corsHeaders = getCorsHeaders(request);
  corsHeaders.set('Set-Cookie', createClearCookieHeader());

  return jsonResponse({ success: true, message: 'Logged out successfully' }, 200, corsHeaders);
};
