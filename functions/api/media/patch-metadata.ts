import { Env } from '../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const body = await request.json().catch(() => ({})) as {
      id?: string;
      thumbnail_base64?: string;
      folder_name?: string;
    };

    const id = body.id ? String(body.id).trim() : '';
    if (!id) {
      return jsonResponse({ error: 'Missing media id' }, 400, corsHeaders);
    }

    const updates: string[] = [];
    const bindings: any[] = [];

    // 1. Thumbnail update
    if (body.thumbnail_base64 && typeof body.thumbnail_base64 === 'string' && body.thumbnail_base64.startsWith('data:image/')) {
      updates.push('thumbnail_base64 = ?');
      bindings.push(body.thumbnail_base64);
    }

    // 2. Folder name -> Album linking
    let resolvedAlbumId: string | null = null;
    const cleanFolderName = body.folder_name ? String(body.folder_name).trim() : '';
    if (cleanFolderName) {
      const existing = await env.DB.prepare(
        'SELECT id, cover_thumbnail FROM albums WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1'
      ).bind(cleanFolderName).first<{ id: string; cover_thumbnail: string | null }>();

      if (existing) {
        resolvedAlbumId = existing.id;
        if (!existing.cover_thumbnail && body.thumbnail_base64) {
          await env.DB.prepare('UPDATE albums SET cover_thumbnail = ? WHERE id = ?')
            .bind(body.thumbnail_base64, existing.id).run();
        }
      } else {
        resolvedAlbumId = crypto.randomUUID();
        await env.DB.prepare(
          'INSERT INTO albums (id, name, cover_thumbnail, created_at) VALUES (?, ?, ?, ?)'
        ).bind(resolvedAlbumId, cleanFolderName, body.thumbnail_base64 || null, Date.now()).run();
      }

      updates.push('album_id = ?');
      bindings.push(resolvedAlbumId);
    }

    if (updates.length === 0) {
      return jsonResponse({ message: 'No metadata changes requested' }, 200, corsHeaders);
    }

    bindings.push(id);
    const sql = `UPDATE media SET ${updates.join(', ')} WHERE id = ?`;
    const res = await env.DB.prepare(sql).bind(...bindings).run();

    if (res.meta.changes === 0) {
      return jsonResponse({ error: 'Media not found' }, 404, corsHeaders);
    }

    return jsonResponse({
      success: true,
      id,
      album_id: resolvedAlbumId,
      updatedThumbnail: Boolean(body.thumbnail_base64)
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to patch media metadata' }, 500, corsHeaders);
  }
};
