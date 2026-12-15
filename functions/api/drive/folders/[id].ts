import { Env, DriveFolderRecord, ensureDriveSchema } from '../../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const folderId = params.id as string;

  try {
    await ensureDriveSchema(env.DB);
    const existing = await env.DB.prepare(
      'SELECT id, name, parent_id FROM drive_folders WHERE id = ?'
    ).bind(folderId).first<DriveFolderRecord>();

    if (!existing) {
      return jsonResponse({ error: 'Folder not found' }, 404, corsHeaders);
    }

    const body = await request.json().catch(() => ({})) as {
      name?: string;
      parent_id?: string | null;
    };

    const nextName = body.name !== undefined ? body.name.trim() : existing.name;
    if (!nextName) {
      return jsonResponse({ error: 'Folder name cannot be empty' }, 400, corsHeaders);
    }

    let nextParentId = existing.parent_id;
    if (body.parent_id !== undefined) {
      nextParentId =
        body.parent_id === 'root' || body.parent_id === '' || body.parent_id === null
          ? null
          : body.parent_id.trim();

      // Prevent circular move into self or own descendants
      if (nextParentId) {
        if (nextParentId === folderId) {
          return jsonResponse({ error: 'Cannot move a folder into itself' }, 400, corsHeaders);
        }

        let cursor: string | null = nextParentId;
        const visited = new Set<string>();
        while (cursor && !visited.has(cursor)) {
          if (cursor === folderId) {
            return jsonResponse({ error: 'Cannot move a folder into one of its own subfolders' }, 400, corsHeaders);
          }
          visited.add(cursor);
          const parentRow = await env.DB.prepare(
            'SELECT parent_id FROM drive_folders WHERE id = ?'
          ).bind(cursor).first<{ parent_id: string | null }>();
          cursor = parentRow?.parent_id || null;
        }
      }
    }

    const updatedAt = new Date().toISOString();
    await env.DB.prepare(
      'UPDATE drive_folders SET name = ?, parent_id = ?, updated_at = ? WHERE id = ?'
    ).bind(nextName, nextParentId, updatedAt, folderId).run();

    return jsonResponse({
      success: true,
      folder: {
        ...existing,
        name: nextName,
        parent_id: nextParentId,
        updated_at: updatedAt
      }
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to update folder' }, 500, corsHeaders);
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const folderId = params.id as string;

  try {
    await ensureDriveSchema(env.DB);
    const rootFolder = await env.DB.prepare(
      'SELECT id FROM drive_folders WHERE id = ? AND deleted_at IS NULL'
    ).bind(folderId).first<{ id: string }>();

    if (!rootFolder) {
      return jsonResponse({ error: 'Folder not found' }, 404, corsHeaders);
    }

    // Collect all active descendant folder IDs via BFS
    const allFolders = await env.DB.prepare(
      'SELECT id, parent_id FROM drive_folders WHERE deleted_at IS NULL'
    ).all<{ id: string; parent_id: string | null }>();
    const childrenMap = new Map<string, string[]>();
    for (const f of allFolders.results || []) {
      if (f.parent_id) {
        const list = childrenMap.get(f.parent_id) || [];
        list.push(f.id);
        childrenMap.set(f.parent_id, list);
      }
    }

    const folderIdsToTrash: string[] = [];
    const queue: string[] = [folderId];
    const seen = new Set<string>();

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (seen.has(curr)) continue;
      seen.add(curr);
      folderIdsToTrash.push(curr);
      const kids = childrenMap.get(curr) || [];
      for (const kid of kids) {
        queue.push(kid);
      }
    }

    const deletedBy = (request.headers.get('X-Uploaded-By') || 'Malachi').trim();
    const nowRow = await env.DB.prepare("SELECT datetime('now') AS ts").first<{ ts: string }>();
    const deletedAt = nowRow?.ts || new Date().toISOString().replace('T', ' ').slice(0, 19);

    // Soft-delete all collected folders and their active files with the same deleted_at timestamp
    for (let i = 0; i < folderIdsToTrash.length; i += 50) {
      const slice = folderIdsToTrash.slice(i, i + 50);
      const ph = slice.map(() => '?').join(',');
      await env.DB.prepare(
        `UPDATE media SET deleted_at = ?, deleted_by = ? WHERE folder_id IN (${ph}) AND deleted_at IS NULL`
      ).bind(deletedAt, deletedBy, ...slice).run();

      await env.DB.prepare(
        `UPDATE drive_folders SET deleted_at = ?, deleted_by = ? WHERE id IN (${ph}) AND deleted_at IS NULL`
      ).bind(deletedAt, deletedBy, ...slice).run();
    }

    return jsonResponse({
      success: true,
      softDeleted: true,
      id: folderId,
      trashedFolders: folderIdsToTrash.length
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to move folder to Trash' }, 500, corsHeaders);
  }
};
