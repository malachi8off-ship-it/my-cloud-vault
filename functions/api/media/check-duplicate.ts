import { Env, MediaRecord, ensureDriveSchema } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    const body = await request.json().catch(() => ({})) as {
      file_name?: string;
      file_size?: number;
      folder_id?: string | null;
      in_drive?: boolean;
    };
    const fileName = (body.file_name || '').trim();
    const fileSize = Number(body.file_size);

    if (!fileName || isNaN(fileSize)) {
      return jsonResponse({ error: 'file_name and file_size are required' }, 400, corsHeaders);
    }

    let existing: MediaRecord | null = null;
    if (body.folder_id !== undefined || body.in_drive) {
      const normalizedFolderId =
        body.folder_id === 'root' || body.folder_id === '' || body.folder_id === null
          ? null
          : body.folder_id;

      if (normalizedFolderId === null) {
        existing = await env.DB.prepare(
          'SELECT id, file_name, file_size, taken_at, uploaded_at, folder_id FROM media WHERE folder_id IS NULL AND COALESCE(in_drive, 0) = 1 AND deleted_at IS NULL AND file_name = ? AND file_size = ? LIMIT 1'
        ).bind(fileName, fileSize).first<MediaRecord>();
      } else {
        existing = await env.DB.prepare(
          'SELECT id, file_name, file_size, taken_at, uploaded_at, folder_id FROM media WHERE folder_id = ? AND deleted_at IS NULL AND file_name = ? AND file_size = ? LIMIT 1'
        ).bind(normalizedFolderId, fileName, fileSize).first<MediaRecord>();
      }
    } else {
      existing = await env.DB.prepare(
        'SELECT id, file_name, file_size, taken_at, uploaded_at FROM media WHERE deleted_at IS NULL AND file_name = ? AND file_size = ? LIMIT 1'
      ).bind(fileName, fileSize).first<MediaRecord>();
    }

    return jsonResponse({
      exists: !!existing,
      media: existing || null
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Duplicate check failed' }, 500, corsHeaders);
  }
};
