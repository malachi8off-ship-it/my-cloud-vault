import { Env, MediaRecord } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const body = await request.json().catch(() => ({})) as { file_name?: string; file_size?: number };
    const fileName = (body.file_name || '').trim();
    const fileSize = Number(body.file_size);

    if (!fileName || isNaN(fileSize)) {
      return jsonResponse({ error: 'file_name and file_size are required' }, 400, corsHeaders);
    }

    const existing = await env.DB.prepare(
      'SELECT id, file_name, file_size, taken_at, uploaded_at FROM media WHERE file_name = ? AND file_size = ? LIMIT 1'
    ).bind(fileName, fileSize).first<MediaRecord>();

    return jsonResponse({
      exists: !!existing,
      media: existing || null
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Duplicate check failed' }, 500, corsHeaders);
  }
};
