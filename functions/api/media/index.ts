import { Env, MediaRecord } from '../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);
  const url = new URL(request.url);

  try {
    const q = (url.searchParams.get('q') || '').trim();
    const albumId = url.searchParams.get('album_id');
    const uploader = (url.searchParams.get('uploaded_by') || '').trim();
    const type = url.searchParams.get('type'); // 'image', 'video', 'all'
    const startDate = url.searchParams.get('startDate'); // timestamp
    const endDate = url.searchParams.get('endDate');     // timestamp
    const limit = Math.min(parseInt(url.searchParams.get('limit') || '60', 10), 200);
    const offset = parseInt(url.searchParams.get('offset') || '0', 10);

    let query = "SELECT id, album_id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, CASE WHEN thumbnail_base64 IS NOT NULL AND thumbnail_base64 != '' THEN 1 ELSE 0 END AS has_thumbnail, COALESCE(uploaded_by, 'Malachi') AS uploaded_by FROM media WHERE 1=1";
    const params: any[] = [];

    if (q) {
      query += ' AND file_name LIKE ?';
      params.push(`%${q}%`);
    }

    if (uploader && uploader !== 'all') {
      query += ' AND COALESCE(uploaded_by, \'Malachi\') = ?';
      params.push(uploader);
    }

    if (albumId) {
      if (albumId === 'null' || albumId === 'none') {
        query += ' AND album_id IS NULL';
      } else {
        query += ' AND album_id = ?';
        params.push(albumId);
      }
    }

    if (type === 'image') {
      query += " AND mime_type LIKE 'image/%'";
    } else if (type === 'video') {
      query += " AND mime_type LIKE 'video/%'";
    }

    if (startDate) {
      const s = parseInt(startDate, 10);
      if (!isNaN(s)) {
        query += ' AND taken_at >= ?';
        params.push(s);
      }
    }

    if (endDate) {
      const e = parseInt(endDate, 10);
      if (!isNaN(e)) {
        query += ' AND taken_at <= ?';
        params.push(e);
      }
    }

    query += ' ORDER BY COALESCE(taken_at, uploaded_at) DESC, uploaded_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const result = await env.DB.prepare(query).bind(...params).all<MediaRecord>();

    return jsonResponse({
      items: result.results || [],
      offset,
      limit,
      hasMore: (result.results?.length || 0) === limit
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to list media' }, 500, corsHeaders);
  }
};
