import { Env, AlbumRecord, MediaRecord } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const albumId = params.id as string;

  try {
    const album = await env.DB.prepare(
      'SELECT id, name, cover_thumbnail, created_at FROM albums WHERE id = ?'
    ).bind(albumId).first<AlbumRecord>();

    if (!album) {
      return jsonResponse({ error: 'Album not found' }, 404, corsHeaders);
    }

    const mediaList = await env.DB.prepare(`
      SELECT id, album_id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks,
        CASE WHEN thumbnail_base64 IS NOT NULL AND thumbnail_base64 != '' THEN 1 ELSE 0 END AS has_thumbnail,
        COALESCE(uploaded_by, 'Malachi') AS uploaded_by
      FROM media
      WHERE album_id = ? AND deleted_at IS NULL
      ORDER BY COALESCE(taken_at, uploaded_at) DESC, uploaded_at DESC
    `).bind(albumId).all<MediaRecord>();

    return jsonResponse({
      album,
      media: mediaList.results || []
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to get album' }, 500, corsHeaders);
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const albumId = params.id as string;

  try {
    const body = await request.json().catch(() => ({})) as { name?: string; cover_thumbnail?: string };

    if (body.name) {
      await env.DB.prepare('UPDATE albums SET name = ? WHERE id = ?').bind(body.name.trim(), albumId).run();
    }
    if ('cover_thumbnail' in body) {
      await env.DB.prepare('UPDATE albums SET cover_thumbnail = ? WHERE id = ?').bind(body.cover_thumbnail || null, albumId).run();
    }

    return jsonResponse({ success: true }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to update album' }, 500, corsHeaders);
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const albumId = params.id as string;

  try {
    // Delete album (media.album_id will be set to NULL via ON DELETE SET NULL)
    await env.DB.prepare('DELETE FROM albums WHERE id = ?').bind(albumId).run();
    return jsonResponse({ success: true, message: 'Album deleted' }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to delete album' }, 500, corsHeaders);
  }
};
