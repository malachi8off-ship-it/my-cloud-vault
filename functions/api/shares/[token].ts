import { Env, DriveFolderRecord, MediaRecord } from '../../utils/db';
import { findShareByToken, isFolderInsideRoot } from '../../utils/shares';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const token = params.token as string;

  try {
    await env.DB.prepare('DELETE FROM share_items WHERE token = ?').bind(token).run();
    await env.DB.prepare('DELETE FROM shares WHERE token = ?').bind(token).run();
    await env.DB.prepare('DELETE FROM share_links WHERE token = ?').bind(token).run();
    return jsonResponse({ success: true }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to revoke share' }, 500, corsHeaders);
  }
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const token = params.token as string;
  const url = new URL(request.url);
  const requestedSubfolderId = url.searchParams.get('folder_id');

  try {
    const found = await findShareByToken(env.DB, token);
    if (!found) {
      return jsonResponse({ error: 'Share link not found or expired' }, 404, corsHeaders);
    }

    const { source, share } = found;
    if (share.expires_at !== null && Date.now() > share.expires_at) {
      return jsonResponse({ error: 'This share link has expired' }, 410, corsHeaders);
    }

    // Increment views_count
    const table = source === 'shares' ? 'shares' : 'share_links';
    await env.DB.prepare(`UPDATE ${table} SET views_count = views_count + 1 WHERE token = ?`).bind(token).run();

    // Folder Share
    if (share.folder_id) {
      const rootFolder = await env.DB.prepare(
        'SELECT id, name, parent_id, created_at, updated_at FROM drive_folders WHERE id = ? AND deleted_at IS NULL'
      ).bind(share.folder_id).first<DriveFolderRecord>();

      if (!rootFolder) {
        return jsonResponse({ error: 'Shared folder no longer exists' }, 404, corsHeaders);
      }

      let activeFolderId = share.folder_id;
      if (requestedSubfolderId && requestedSubfolderId !== share.folder_id) {
        const inside = await isFolderInsideRoot(env.DB, share.folder_id, requestedSubfolderId);
        if (!inside) {
          return jsonResponse({ error: 'Access denied to folder outside share' }, 403, corsHeaders);
        }
        activeFolderId = requestedSubfolderId;
      }

      // Build breadcrumbs from share root to activeFolderId
      const breadcrumbs: { id: string; name: string }[] = [];
      let cursor: string | null = activeFolderId;
      const visited = new Set<string>();
      while (cursor && !visited.has(cursor)) {
        visited.add(cursor);
        const f = await env.DB.prepare(
          'SELECT id, name, parent_id FROM drive_folders WHERE id = ?'
        ).bind(cursor).first<DriveFolderRecord>();
        if (!f) break;
        breadcrumbs.unshift({ id: f.id, name: f.name });
        if (f.id === share.folder_id) break;
        cursor = f.parent_id;
      }

      const subfolders = await env.DB.prepare(
        'SELECT id, name, parent_id, created_at, updated_at FROM drive_folders WHERE parent_id = ? AND deleted_at IS NULL ORDER BY name COLLATE NOCASE ASC'
      ).bind(activeFolderId).all<DriveFolderRecord>();

      const files = await env.DB.prepare(`
        SELECT id, folder_id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, thumbnail_base64, is_document
        FROM media
        WHERE folder_id = ? AND COALESCE(in_drive, 0) = 1 AND deleted_at IS NULL
        ORDER BY file_name COLLATE NOCASE ASC
      `).bind(activeFolderId).all<MediaRecord>();

      return jsonResponse({
        type: 'folder',
        token: share.token,
        expires_at: share.expires_at,
        views_count: share.views_count + 1,
        rootFolder,
        currentFolderId: activeFolderId,
        breadcrumbs,
        folders: subfolders.results || [],
        files: files.results || []
      }, 200, corsHeaders);
    }

    // Single-file Share
    if (share.media_id) {
      const media = await env.DB.prepare(`
        SELECT id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, thumbnail_base64, is_document
        FROM media WHERE id = ? AND deleted_at IS NULL
      `).bind(share.media_id).first<MediaRecord>();

      if (!media) {
        return jsonResponse({ error: 'Shared media no longer exists' }, 404, corsHeaders);
      }

      const chunks = await env.DB.prepare(
        'SELECT chunk_index, chunk_size FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
      ).bind(media.id).all();

      return jsonResponse({
        type: 'file',
        token: share.token,
        expires_at: share.expires_at,
        views_count: share.views_count + 1,
        media: {
          id: media.id,
          file_name: media.file_name,
          mime_type: media.mime_type,
          file_size: media.file_size,
          taken_at: media.taken_at,
          is_chunked: media.is_chunked,
          total_chunks: media.total_chunks,
          thumbnail_base64: media.thumbnail_base64,
          is_document: media.is_document,
          chunks: chunks.results || []
        }
      }, 200, corsHeaders);
    }

    // Multi-item Collection Share (share_items)
    const collectionFiles = await env.DB.prepare(`
      SELECT m.id, m.file_name, m.mime_type, m.file_size, m.taken_at, m.uploaded_at, m.is_chunked, m.total_chunks, m.is_document,
             CASE WHEN m.thumbnail_base64 IS NOT NULL THEN 1 ELSE 0 END AS has_thumbnail
      FROM share_items si
      JOIN media m ON m.id = si.media_id
      WHERE si.token = ? AND m.deleted_at IS NULL
      ORDER BY si.sort_order ASC, COALESCE(m.taken_at, m.uploaded_at) DESC
    `).bind(share.token).all<MediaRecord & { has_thumbnail: number }>();

    if ((collectionFiles.results || []).length > 0) {
      return jsonResponse({
        type: 'collection',
        token: share.token,
        title: share.title || `${collectionFiles.results!.length} Shared Items`,
        expires_at: share.expires_at,
        views_count: share.views_count + 1,
        files: collectionFiles.results || []
      }, 200, corsHeaders);
    }

    return jsonResponse({ error: 'Invalid share target' }, 404, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to load share' }, 500, corsHeaders);
  }
};
