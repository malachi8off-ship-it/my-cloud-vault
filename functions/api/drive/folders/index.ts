import { Env, DriveFolderRecord, ensureDriveSchema } from '../../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    const result = await env.DB.prepare(
      'SELECT id, name, parent_id, created_by, created_at, updated_at FROM drive_folders WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE ASC'
    ).all<DriveFolderRecord>();

    return jsonResponse({ folders: result.results || [] }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to list folders' }, 500, corsHeaders);
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    const body = await request.json().catch(() => ({})) as {
      name?: string;
      parent_id?: string | null;
      created_by?: string;
    };

    const name = (body.name || '').trim();
    if (!name) {
      return jsonResponse({ error: 'Folder name is required' }, 400, corsHeaders);
    }

    const parentId =
      body.parent_id === 'root' || body.parent_id === '' || !body.parent_id
        ? null
        : body.parent_id.trim();

    const createdBy =
      (body.created_by || request.headers.get('X-Uploaded-By') || 'Malachi').trim();

    // Check if folder with same name already exists under this parent
    const existing = parentId
      ? await env.DB.prepare(
          'SELECT id, name, parent_id, created_by, created_at, updated_at FROM drive_folders WHERE parent_id = ? AND deleted_at IS NULL AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1'
        ).bind(parentId, name).first<DriveFolderRecord>()
      : await env.DB.prepare(
          'SELECT id, name, parent_id, created_by, created_at, updated_at FROM drive_folders WHERE parent_id IS NULL AND deleted_at IS NULL AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1'
        ).bind(name).first<DriveFolderRecord>();

    if (existing) {
      return jsonResponse({ folder: existing, existed: true }, 200, corsHeaders);
    }

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    await env.DB.prepare(
      'INSERT INTO drive_folders (id, name, parent_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(id, name, parentId, createdBy, nowIso, nowIso).run();

    const folder: DriveFolderRecord = {
      id,
      name,
      parent_id: parentId,
      created_by: createdBy,
      created_at: nowIso,
      updated_at: nowIso
    };

    return jsonResponse({ folder, existed: false }, 201, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to create folder' }, 500, corsHeaders);
  }
};
