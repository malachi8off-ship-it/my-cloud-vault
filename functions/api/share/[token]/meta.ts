import { Env, MediaRecord, ShareLinkRecord } from '../../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const token = params.token as string;

  try {
    const share = await env.DB.prepare(
      'SELECT token, media_id, created_at, expires_at, views_count FROM share_links WHERE token = ?'
    ).bind(token).first<ShareLinkRecord>();

    if (!share) {
      return jsonResponse({ error: 'Share link not found or expired' }, 404, corsHeaders);
    }

    if (share.expires_at !== null && Date.now() > share.expires_at) {
      return jsonResponse({ error: 'This share link has expired' }, 410, corsHeaders);
    }

    // Increment views_count
    await env.DB.prepare('UPDATE share_links SET views_count = views_count + 1 WHERE token = ?').bind(token).run();

    const media = await env.DB.prepare(`
      SELECT id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, thumbnail_base64
      FROM media WHERE id = ?
    `).bind(share.media_id).first<MediaRecord>();

    if (!media) {
      return jsonResponse({ error: 'Shared media no longer exists' }, 404, corsHeaders);
    }

    const chunks = await env.DB.prepare(
      'SELECT chunk_index, chunk_size FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
    ).bind(media.id).all();

    return jsonResponse({
      token: share.token,
      expires_at: share.expires_at,
      views_count: share.views_count + 1,
      media: {
        id: media.id,
        file_name: media.file_name,
        mime_type: media.mime_type,
        file_size: media.file_size,
        taken_at: media.taken_at,
        is_chunked: media.is_chunked,
        total_chunks: media.total_chunks,
        thumbnail_base64: media.thumbnail_base64,
        chunks: chunks.results || []
      }
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to get shared media' }, 500, corsHeaders);
  }
};
