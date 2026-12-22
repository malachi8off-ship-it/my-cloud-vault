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
      files?: { file_name: string; file_size: number }[];
    };

    // Batch duplicate check for a single folder (1 D1 query for hundreds of files)
    if (Array.isArray(body.files)) {
      const normalizedFolderId =
        body.folder_id === 'root' || body.folder_id === '' || body.folder_id === null || body.folder_id === undefined
          ? null
          : body.folder_id;

      const rows = normalizedFolderId === null
        ? await env.DB.prepare(
            'SELECT file_name, file_size FROM media WHERE folder_id IS NULL AND in_drive = 1 AND deleted_at IS NULL'
          ).all<{ file_name: string; file_size: number }>()
        : await env.DB.prepare(
            'SELECT file_name, file_size FROM media WHERE folder_id = ? AND deleted_at IS NULL'
          ).bind(normalizedFolderId).all<{ file_name: string; file_size: number }>();

      const existingSet = new Set<string>();
      for (const r of rows.results || []) {
        existingSet.add(`${r.file_name}::${r.file_size}`);
      }

      const existingKeys: string[] = [];
      for (const f of body.files) {
        const key = `${(f.file_name || '').trim()}::${Number(f.file_size)}`;
        if (existingSet.has(key)) {
          existingKeys.push(key);
        }
      }

      return jsonResponse({ existingKeys }, 200, corsHeaders);
    }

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
          'SELECT id, file_name, file_size, taken_at, uploaded_at, folder_id FROM media WHERE folder_id IS NULL AND in_drive = 1 AND file_name = ? AND file_size = ? AND deleted_at IS NULL LIMIT 1'
        ).bind(fileName, fileSize).first<MediaRecord>();
      } else {
        existing = await env.DB.prepare(
          'SELECT id, file_name, file_size, taken_at, uploaded_at, folder_id FROM media WHERE folder_id = ? AND file_name = ? AND file_size = ? AND deleted_at IS NULL LIMIT 1'
        ).bind(normalizedFolderId, fileName, fileSize).first<MediaRecord>();
      }
    } else {
      existing = await env.DB.prepare(
        'SELECT id, file_name, file_size, taken_at, uploaded_at FROM media WHERE file_name = ? AND file_size = ? AND deleted_at IS NULL LIMIT 1'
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
