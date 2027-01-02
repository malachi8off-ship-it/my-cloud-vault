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
      media_ids?: string[] | null;
      title?: string | null;
      duration?: string;
    };

    const mediaId = body.media_id ? body.media_id.trim() : null;
    const folderId = body.folder_id && body.folder_id !== 'root' ? body.folder_id.trim() : null;
    const rawMediaIds = Array.isArray(body.media_ids)
      ? Array.from(new Set(body.media_ids.map(id => String(id).trim()).filter(Boolean)))
      : [];

    if (!mediaId && !folderId && rawMediaIds.length === 0) {
      return jsonResponse({ error: 'media_id, folder_id, or media_ids is required' }, 400, corsHeaders);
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
    const shareTitle = body.title
      ? String(body.title).trim().slice(0, 120)
      : (rawMediaIds.length > 0 ? `${rawMediaIds.length} Shared Items` : null);

    await env.DB.prepare(
      'INSERT INTO shares (token, media_id, folder_id, title, created_at, expires_at, views_count) VALUES (?, ?, ?, ?, ?, ?, 0)'
    ).bind(
      token,
      rawMediaIds.length > 0 ? null : mediaId,
      rawMediaIds.length > 0 ? null : folderId,
      shareTitle,
      now,
      expiresAt
    ).run();

    if (rawMediaIds.length > 0) {
      const BATCH_SIZE = 50;
      for (let i = 0; i < rawMediaIds.length; i += BATCH_SIZE) {
        const slice = rawMediaIds.slice(i, i + BATCH_SIZE);
        const stmts = slice.map((id, idx) =>
          env.DB.prepare(
            'INSERT OR IGNORE INTO share_items (token, media_id, sort_order) VALUES (?, ?, ?)'
          ).bind(token, id, i + idx)
        );
        await env.DB.batch(stmts);
      }
    }

    return jsonResponse({
      token,
      media_id: rawMediaIds.length > 0 ? null : mediaId,
      folder_id: rawMediaIds.length > 0 ? null : folderId,
      title: shareTitle,
      item_count: rawMediaIds.length || undefined,
      expires_at: expiresAt,
      created_at: now
    }, 201, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to create share link' }, 500, corsHeaders);
  }
};
