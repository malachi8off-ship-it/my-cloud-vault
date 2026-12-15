import { Env, AlbumRecord } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    // List albums with item counts and latest thumbnail
    const result = await env.DB.prepare(`
      SELECT 
        a.id, 
        a.name, 
        a.cover_thumbnail, 
        a.created_at,
        COUNT(m.id) as media_count,
        MAX(m.taken_at) as latest_media_time
      FROM albums a
      LEFT JOIN media m ON a.id = m.album_id AND m.deleted_at IS NULL
      GROUP BY a.id
      ORDER BY a.created_at DESC
    `).all();

    return jsonResponse(result.results || [], 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to list albums' }, 500, corsHeaders);
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const body = await request.json().catch(() => ({})) as { name?: string };
    const name = (body.name || '').trim();

    if (!name) {
      return jsonResponse({ error: 'Album name is required' }, 400, corsHeaders);
    }

    const id = crypto.randomUUID();
    const createdAt = Date.now();

    await env.DB.prepare(
      'INSERT INTO albums (id, name, cover_thumbnail, created_at) VALUES (?, ?, ?, ?)'
    ).bind(id, name, null, createdAt).run();

    return jsonResponse({
      id,
      name,
      cover_thumbnail: null,
      created_at: createdAt,
      media_count: 0
    }, 201, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to create album' }, 500, corsHeaders);
  }
};
