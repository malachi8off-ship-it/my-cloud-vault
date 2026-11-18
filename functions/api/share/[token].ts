import { Env } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const token = params.token as string;

  try {
    await env.DB.prepare('DELETE FROM share_links WHERE token = ?').bind(token).run();
    return jsonResponse({ success: true, message: 'Share link revoked' }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to revoke share link' }, 500, corsHeaders);
  }
};
