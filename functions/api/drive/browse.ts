import { Env, DriveFolderRecord, MediaRecord, ensureDriveSchema, purgeExpiredTrash } from '../../utils/db';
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
    context.waitUntil(purgeExpiredTrash(env));

    const rawFolderId = (url.searchParams.get('folder_id') || 'root').trim();
    const folderId = rawFolderId === 'root' || rawFolderId === '' ? null : rawFolderId;
    const q = (url.searchParams.get('q') || '').trim();
    const sort = (url.searchParams.get('sort') || 'name').trim(); // 'name' | 'date' | 'size'

    // 1. Build breadcrumbs by walking parent_id up to root
    const breadcrumbs: { id: string; name: string }[] = [{ id: 'root', name: 'My Drive' }];
    let currentFolder: DriveFolderRecord | null = null;

    if (folderId) {
      const chain: { id: string; name: string }[] = [];
      let cursorId: string | null = folderId;
      const visited = new Set<string>();

      while (cursorId && !visited.has(cursorId)) {
        visited.add(cursorId);
        const row = await env.DB.prepare(
          'SELECT id, name, parent_id, created_by, created_at, updated_at FROM drive_folders WHERE id = ? AND deleted_at IS NULL'
        ).bind(cursorId).first<DriveFolderRecord>();

        if (!row) break;
        if (!currentFolder) currentFolder = row;
        chain.unshift({ id: row.id, name: row.name });
        cursorId = row.parent_id;
      }

      if (!currentFolder) {
        return jsonResponse({ error: 'Folder not found' }, 404, corsHeaders);
      }

      breadcrumbs.push(...chain);
    }

    // 2. Query folders
    let folderSql = `
      SELECT f.id, f.name, f.parent_id, f.created_by, f.created_at, f.updated_at,
        (
          (SELECT COUNT(*) FROM drive_folders cf WHERE cf.parent_id = f.id AND cf.deleted_at IS NULL) +
          (SELECT COUNT(*) FROM media m WHERE m.folder_id = f.id AND COALESCE(m.in_drive, 0) = 1 AND m.deleted_at IS NULL)
        ) AS item_count
      FROM drive_folders f
      WHERE f.deleted_at IS NULL
    `;
    const folderParams: any[] = [];

    if (q) {
      folderSql += ' AND f.name LIKE ?';
      folderParams.push(`%${q}%`);
    } else if (folderId) {
      folderSql += ' AND f.parent_id = ?';
      folderParams.push(folderId);
    } else {
      folderSql += ' AND f.parent_id IS NULL';
    }

    if (sort === 'date') {
      folderSql += ' ORDER BY f.updated_at DESC, f.name COLLATE NOCASE ASC';
    } else {
      folderSql += ' ORDER BY f.name COLLATE NOCASE ASC';
    }

    const foldersResult = await env.DB.prepare(folderSql).bind(...folderParams).all();

    // 3. Query files in Drive
    let fileSql = `
      SELECT id, album_id, folder_id, in_drive, is_document, file_name, mime_type, file_size,
             taken_at, uploaded_at, is_chunked, total_chunks,
             CASE WHEN thumbnail_base64 IS NOT NULL AND thumbnail_base64 != '' THEN 1 ELSE 0 END AS has_thumbnail,
             COALESCE(uploaded_by, 'Malachi') AS uploaded_by
      FROM media
      WHERE COALESCE(in_drive, 0) = 1 AND deleted_at IS NULL
    `;
    const fileParams: any[] = [];

    if (q) {
      fileSql += ' AND file_name LIKE ?';
      fileParams.push(`%${q}%`);
    } else if (folderId) {
      fileSql += ' AND folder_id = ?';
      fileParams.push(folderId);
    } else {
      fileSql += ' AND folder_id IS NULL';
    }

    if (sort === 'size') {
      fileSql += ' ORDER BY file_size DESC, file_name COLLATE NOCASE ASC';
    } else if (sort === 'date') {
      fileSql += ' ORDER BY uploaded_at DESC, file_name COLLATE NOCASE ASC';
    } else {
      fileSql += ' ORDER BY file_name COLLATE NOCASE ASC';
    }

    const filesResult = await env.DB.prepare(fileSql).bind(...fileParams).all<MediaRecord>();

    return jsonResponse({
      breadcrumbs,
      currentFolder,
      folders: foldersResult.results || [],
      files: filesResult.results || []
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to browse Drive' }, 500, corsHeaders);
  }
};
