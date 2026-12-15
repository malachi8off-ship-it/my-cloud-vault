import { Env, MediaRecord, ensureDriveSchema } from '../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);
  const url = new URL(request.url);

  try {
    await ensureDriveSchema(env.DB);
    const q = (url.searchParams.get('q') || '').trim();
    const albumId = url.searchParams.get('album_id');
    const uploader = (url.searchParams.get('uploaded_by') || '').trim();
    const type = url.searchParams.get('type') || url.searchParams.get('media_type'); // 'image', 'video', 'all'
    const startDate = url.searchParams.get('startDate'); // timestamp or ISO string
    const endDate = url.searchParams.get('endDate');     // timestamp or ISO string
    const limitParam = url.searchParams.get('limit');
    const limit = limitParam ? Math.min(parseInt(limitParam, 10), 10000) : 60;
    const offset = parseInt(url.searchParams.get('offset') || '0', 10);
    const countOnly = url.searchParams.get('count_only') === 'true' || url.searchParams.get('summary_only') === 'true';

    let whereClause = ' WHERE COALESCE(is_document, 0) = 0 AND deleted_at IS NULL';
    const params: any[] = [];

    if (q) {
      whereClause += ' AND file_name LIKE ?';
      params.push(`%${q}%`);
    }

    if (uploader && uploader !== 'all') {
      whereClause += ' AND LOWER(COALESCE(uploaded_by, \'Malachi\')) = LOWER(?)';
      params.push(uploader);
    }

    if (albumId && albumId !== 'all') {
      if (albumId === 'null' || albumId === 'none' || albumId === 'unsorted') {
        whereClause += ' AND album_id IS NULL';
      } else {
        whereClause += ' AND album_id = ?';
        params.push(albumId);
      }
    }

    if (type === 'image') {
      whereClause += " AND mime_type LIKE 'image/%'";
    } else if (type === 'video') {
      whereClause += " AND mime_type LIKE 'video/%'";
    }

    // Support both numeric epoch millis and ISO-8601 strings
    if (startDate) {
      let s = parseInt(startDate, 10);
      if (isNaN(s)) {
        s = new Date(startDate).getTime();
      }
      if (!isNaN(s) && s > 0) {
        whereClause += ' AND COALESCE(taken_at, uploaded_at) >= ?';
        params.push(s);
      }
    }

    if (endDate) {
      let e = parseInt(endDate, 10);
      if (isNaN(e)) {
        e = new Date(endDate).getTime();
      }
      if (!isNaN(e) && e > 0) {
        whereClause += ' AND COALESCE(taken_at, uploaded_at) <= ?';
        params.push(e);
      }
    }

    // Always fetch total count and total bytes matching the filter
    const statsQuery = `SELECT COUNT(*) AS total_count, COALESCE(SUM(file_size), 0) AS total_bytes FROM media ${whereClause}`;
    const statsResult = await env.DB.prepare(statsQuery).bind(...params).first<{ total_count: number; total_bytes: number }>();
    const totalCount = statsResult?.total_count || 0;
    const totalBytes = statsResult?.total_bytes || 0;

    if (countOnly) {
      return jsonResponse({
        total_count: totalCount,
        total_bytes: totalBytes,
        items: []
      }, 200, corsHeaders);
    }

    let query = `SELECT id, album_id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, CASE WHEN thumbnail_base64 IS NOT NULL AND thumbnail_base64 != '' THEN 1 ELSE 0 END AS has_thumbnail, COALESCE(uploaded_by, 'Malachi') AS uploaded_by FROM media ${whereClause}`;
    query += ' ORDER BY COALESCE(taken_at, uploaded_at) DESC, uploaded_at DESC LIMIT ? OFFSET ?';

    const queryParams = [...params, limit, offset];
    const result = await env.DB.prepare(query).bind(...queryParams).all<MediaRecord>();

    return jsonResponse({
      items: result.results || [],
      offset,
      limit,
      total_count: totalCount,
      total_bytes: totalBytes,
      hasMore: offset + (result.results?.length || 0) < totalCount
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to list media' }, 500, corsHeaders);
  }
};
