import { Env, ensureDriveSchema } from '../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../utils/cors';

function generateRandomToken(len = 24): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const array = new Uint8Array(len);
  crypto.getRandomValues(array);
  let res = '';
  for (let i = 0; i < len; i++) {
    res += chars[array[i] % chars.length];
  }
  return res;
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);
  const url = new URL(request.url);
  const mediaId = url.searchParams.get('media_id');
  const folderId = url.searchParams.get('folder_id');

  try {
    await ensureDriveSchema(env.DB);
    let sql = 'SELECT token, media_id, folder_id, created_at, expires_at, views_count FROM shares WHERE 1=1';
    const params: any[] = [];

    if (mediaId) {
      sql += ' AND media_id = ?';
      params.push(mediaId);
    }
    if (folderId) {
      sql += ' AND folder_id = ?';
      params.push(folderId);
    }

    sql += ' ORDER BY created_at DESC';
    const res = await env.DB.prepare(sql).bind(...params).all();
    return jsonResponse(res.results || [], 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to list shares' }, 500, corsHeaders);
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    const body = await request.json().catch(() => ({})) as {
      media_id?: string | null;
      folder_id?: string | null;
      duration?: string;
    };

    const mediaId = body.media_id ? body.media_id.trim() : null;
    const folderId = body.folder_id && body.folder_id !== 'root' ? body.folder_id.trim() : null;

    if (!mediaId && !folderId) {
      return jsonResponse({ error: 'Either media_id or folder_id is required' }, 400, corsHeaders);
    }

    if (mediaId) {
      const m = await env.DB.prepare('SELECT id FROM media WHERE id = ?').bind(mediaId).first();
      if (!m) return jsonResponse({ error: 'Media not found' }, 404, corsHeaders);
    }

    if (folderId) {
      const f = await env.DB.prepare('SELECT id FROM drive_folders WHERE id = ?').bind(folderId).first();
      if (!f) return jsonResponse({ error: 'Folder not found' }, 404, corsHeaders);
    }

    const duration = body.duration || '24h';
    const now = Date.now();
    let expiresAt: number | null = null;

    switch (duration) {
      case '1h':
        expiresAt = now + 60 * 60 * 1000;
        break;
      case '24h':
        expiresAt = now + 24 * 60 * 60 * 1000;
        break;
      case '7d':
        expiresAt = now + 7 * 24 * 60 * 60 * 1000;
        break;
      case '30d':
        expiresAt = now + 30 * 24 * 60 * 60 * 1000;
        break;
      case 'never':
      default:
        expiresAt = null;
        break;
    }

    const token = generateRandomToken(24);
    await env.DB.prepare(
      'INSERT INTO shares (token, media_id, folder_id, created_at, expires_at, views_count) VALUES (?, ?, ?, ?, ?, 0)'
    ).bind(token, mediaId, folderId, now, expiresAt).run();

    return jsonResponse({
      token,
      media_id: mediaId,
      folder_id: folderId,
      expires_at: expiresAt,
      created_at: now
    }, 201, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to create share link' }, 500, corsHeaders);
  }
};
