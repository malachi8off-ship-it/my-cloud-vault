import { Env, MediaRecord, ensureDriveSchema } from '../../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const fileId = params.id as string;

  try {
    await ensureDriveSchema(env.DB);
    const existing = await env.DB.prepare(
      'SELECT id, file_name, folder_id FROM media WHERE id = ?'
    ).bind(fileId).first<MediaRecord>();

    if (!existing) {
      return jsonResponse({ error: 'File not found' }, 404, corsHeaders);
    }

    const body = await request.json().catch(() => ({})) as {
      file_name?: string;
      folder_id?: string | null;
    };

    const nextName = body.file_name !== undefined ? body.file_name.trim() : existing.file_name;
    if (!nextName) {
      return jsonResponse({ error: 'File name cannot be empty' }, 400, corsHeaders);
    }

    let nextFolderId = existing.folder_id ?? null;
    if (body.folder_id !== undefined) {
      nextFolderId =
        body.folder_id === 'root' || body.folder_id === '' || body.folder_id === null
          ? null
          : body.folder_id.trim();
    }

    await env.DB.prepare(
      'UPDATE media SET file_name = ?, folder_id = ?, in_drive = 1 WHERE id = ?'
    ).bind(nextName, nextFolderId, fileId).run();

    return jsonResponse({
      success: true,
      file: {
        ...existing,
        file_name: nextName,
        folder_id: nextFolderId
      }
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to update file' }, 500, corsHeaders);
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const fileId = params.id as string;

  try {
    await ensureDriveSchema(env.DB);
    const existing = await env.DB.prepare('SELECT id FROM media WHERE id = ? AND deleted_at IS NULL').bind(fileId).first();
    if (!existing) {
      return jsonResponse({ error: 'File not found' }, 404, corsHeaders);
    }

    const deletedBy = (request.headers.get('X-Uploaded-By') || 'Malachi').trim();
    await env.DB.prepare(
      "UPDATE media SET deleted_at = datetime('now'), deleted_by = ? WHERE id = ?"
    ).bind(deletedBy, fileId).run();

    return jsonResponse({ success: true, softDeleted: true, id: fileId }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to move file to Trash' }, 500, corsHeaders);
  }
};
