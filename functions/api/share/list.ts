import { Env } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const result = await env.DB.prepare(`
      SELECT 
        s.token, 
        s.media_id, 
        s.created_at, 
        s.expires_at, 
        s.views_count,
        m.file_name,
        m.mime_type,
        m.file_size,
        m.thumbnail_base64
      FROM share_links s
      JOIN media m ON s.media_id = m.id
      ORDER BY s.created_at DESC
    `).all();

    return jsonResponse(result.results || [], 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to list shares' }, 500, corsHeaders);
  }
};
