import { Env, MediaRecord, MediaChunkRecord, ensureDriveSchema } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    await ensureDriveSchema(env.DB);
    const media = await env.DB.prepare(
      'SELECT id, album_id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, thumbnail_base64, COALESCE(uploaded_by, \'Malachi\') AS uploaded_by FROM media WHERE id = ? AND deleted_at IS NULL'
    ).bind(mediaId).first<MediaRecord>();

    if (!media) {
      return jsonResponse({ error: 'Media not found' }, 404, corsHeaders);
    }

    const chunks = await env.DB.prepare(
      'SELECT id, chunk_index, telegram_file_id, chunk_size FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
    ).bind(mediaId).all<MediaChunkRecord>();

    return jsonResponse({
      ...media,
      chunks: chunks.results || []
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to get media' }, 500, corsHeaders);
  }
};

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    const body = await request.json().catch(() => ({})) as { album_id?: string | null; file_name?: string };

    if ('album_id' in body) {
      await env.DB.prepare('UPDATE media SET album_id = ? WHERE id = ?').bind(body.album_id || null, mediaId).run();
    }

    if (body.file_name) {
      await env.DB.prepare('UPDATE media SET file_name = ? WHERE id = ?').bind(body.file_name.trim(), mediaId).run();
    }

    return jsonResponse({ success: true }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to update media' }, 500, corsHeaders);
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    await ensureDriveSchema(env.DB);
    const deletedBy = (request.headers.get('X-Uploaded-By') || 'Malachi').trim();

    await env.DB.prepare(
      "UPDATE media SET deleted_at = datetime('now'), deleted_by = ? WHERE id = ? AND deleted_at IS NULL"
    ).bind(deletedBy, mediaId).run();

    return jsonResponse({ success: true, softDeleted: true, id: mediaId, message: 'Moved to Trash' }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to move media to Trash' }, 500, corsHeaders);
  }
};
