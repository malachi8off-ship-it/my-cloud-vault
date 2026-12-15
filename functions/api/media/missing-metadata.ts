import { Env, MediaRecord } from '../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const query = `
      SELECT 
        id, 
        file_name, 
        file_size, 
        mime_type, 
        (thumbnail_base64 IS NULL OR thumbnail_base64 = '') AS needs_thumbnail,
        (album_id IS NULL OR album_id = '') AS needs_album
      FROM media
      WHERE deleted_at IS NULL
        AND ((thumbnail_base64 IS NULL OR thumbnail_base64 = '')
         OR (album_id IS NULL OR album_id = ''))
      ORDER BY uploaded_at DESC
      LIMIT 1000
    `;

    const result = await env.DB.prepare(query).all<{
      id: string;
      file_name: string;
      file_size: number;
      mime_type: string;
      needs_thumbnail: number;
      needs_album: number;
    }>();

    const items = (result.results || []).map(row => ({
      id: row.id,
      file_name: row.file_name,
      file_size: row.file_size,
      mime_type: row.mime_type,
      needs_thumbnail: Boolean(row.needs_thumbnail),
      needs_album: Boolean(row.needs_album)
    }));

    return jsonResponse({
      items,
      count: items.length
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to fetch missing metadata' }, 500, corsHeaders);
  }
};
