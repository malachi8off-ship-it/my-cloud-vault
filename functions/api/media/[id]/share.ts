import { Env, MediaRecord } from '../../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../../utils/cors';

function generateRandomToken(len = 32): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const array = new Uint8Array(len);
  crypto.getRandomValues(array);
  let res = '';
  for (let i = 0; i < len; i++) {
    res += chars[array[i] % chars.length];
  }
  return res;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    const media = await env.DB.prepare('SELECT id FROM media WHERE id = ?').bind(mediaId).first<MediaRecord>();
    if (!media) {
      return jsonResponse({ error: 'Media not found' }, 404, corsHeaders);
    }

    const body = await request.json().catch(() => ({})) as { duration?: string };
    const duration = body.duration || '24h';

    let expiresAt: number | null = null;
    const now = Date.now();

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
      'INSERT INTO share_links (token, media_id, created_at, expires_at, views_count) VALUES (?, ?, ?, ?, 0)'
    ).bind(token, mediaId, now, expiresAt).run();

    return jsonResponse({
      token,
      expires_at: expiresAt,
      created_at: now
    }, 201, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to create share link' }, 500, corsHeaders);
  }
};
