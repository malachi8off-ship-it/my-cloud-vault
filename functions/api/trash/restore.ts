import { Env, ensureDriveSchema } from '../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    const body = await request.json().catch(() => ({})) as {
      ids?: string[];
      type?: 'media' | 'folder' | 'mixed';
    };

    const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
    const reqType = body.type || 'mixed';

    if (ids.length === 0) {
      return jsonResponse({ error: 'ids array is required' }, 400, corsHeaders);
    }

    let restoredFolders = 0;
    let restoredFiles = 0;
    const ph = ids.map(() => '?').join(',');

    // 1. Restore folders (and recursively restore trashed subfolders/files inside them)
    if (reqType === 'folder' || reqType === 'mixed') {
      const matchedFolders = await env.DB.prepare(
        `SELECT id, parent_id FROM drive_folders WHERE id IN (${ph}) AND deleted_at IS NOT NULL`
      ).bind(...ids).all<{ id: string; parent_id: string | null }>();

      const rootRestoreFolders = matchedFolders.results || [];
      if (rootRestoreFolders.length > 0) {
        const allTrashedFolders = await env.DB.prepare(
          'SELECT id, parent_id FROM drive_folders WHERE deleted_at IS NOT NULL'
        ).all<{ id: string; parent_id: string | null }>();

        const childrenMap = new Map<string, string[]>();
        for (const f of allTrashedFolders.results || []) {
          if (f.parent_id) {
            const list = childrenMap.get(f.parent_id) || [];
            list.push(f.id);
            childrenMap.set(f.parent_id, list);
          }
        }

        const folderIdsToRestore: string[] = [];
        const seen = new Set<string>();
        const queue = rootRestoreFolders.map((f) => f.id);

        while (queue.length > 0) {
          const curr = queue.shift()!;
          if (seen.has(curr)) continue;
          seen.add(curr);
          folderIdsToRestore.push(curr);
          for (const kid of childrenMap.get(curr) || []) {
            queue.push(kid);
          }
        }

        // Restore all collected folders & their files
        for (let i = 0; i < folderIdsToRestore.length; i += 50) {
          const slice = folderIdsToRestore.slice(i, i + 50);
          const fPh = slice.map(() => '?').join(',');
          const fRes = await env.DB.prepare(
            `UPDATE drive_folders SET deleted_at = NULL, deleted_by = NULL WHERE id IN (${fPh})`
          ).bind(...slice).run();
          restoredFolders += fRes.meta?.changes || 0;

          const mRes = await env.DB.prepare(
            `UPDATE media SET deleted_at = NULL, deleted_by = NULL WHERE folder_id IN (${fPh}) AND deleted_at IS NOT NULL`
          ).bind(...slice).run();
          restoredFiles += mRes.meta?.changes || 0;
        }

        // For each top-level restored folder, verify its parent_id is active; otherwise fall back to root (NULL)
        for (const f of rootRestoreFolders) {
          if (f.parent_id) {
            const activeParent = await env.DB.prepare(
              'SELECT id FROM drive_folders WHERE id = ? AND deleted_at IS NULL'
            ).bind(f.parent_id).first();
            if (!activeParent) {
              await env.DB.prepare('UPDATE drive_folders SET parent_id = NULL WHERE id = ?').bind(f.id).run();
            }
          }
        }
      }
    }

    // 2. Restore individual media / Drive files
    if (reqType === 'media' || reqType === 'mixed') {
      const matchedMedia = await env.DB.prepare(
        `SELECT id, folder_id FROM media WHERE id IN (${ph}) AND deleted_at IS NOT NULL`
      ).bind(...ids).all<{ id: string; folder_id: string | null }>();

      const mediaToRestore = matchedMedia.results || [];
      if (mediaToRestore.length > 0) {
        const mIds = mediaToRestore.map((m) => m.id);
        for (let i = 0; i < mIds.length; i += 50) {
          const slice = mIds.slice(i, i + 50);
          const mPh = slice.map(() => '?').join(',');
          const res = await env.DB.prepare(
            `UPDATE media SET deleted_at = NULL, deleted_by = NULL WHERE id IN (${mPh})`
          ).bind(...slice).run();
          restoredFiles += res.meta?.changes || 0;
        }

        // If original folder_id no longer exists or is trashed, fall back to root (folder_id = NULL)
        for (const m of mediaToRestore) {
          if (m.folder_id) {
            const activeFolder = await env.DB.prepare(
              'SELECT id FROM drive_folders WHERE id = ? AND deleted_at IS NULL'
            ).bind(m.folder_id).first();
            if (!activeFolder) {
              await env.DB.prepare('UPDATE media SET folder_id = NULL WHERE id = ?').bind(m.id).run();
            }
          }
        }
      }
    }

    return jsonResponse({
      success: true,
      restoredFolders,
      restoredFiles
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to restore from Trash' }, 500, corsHeaders);
  }
};
