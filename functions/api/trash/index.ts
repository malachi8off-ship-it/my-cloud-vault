import { Env, DriveFolderRecord, MediaRecord, ensureDriveSchema, purgeExpiredTrash } from '../../utils/db';
import { TelegramService } from '../../utils/telegram';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../utils/cors';

function computeDaysRemaining(deletedAt: string | null | undefined): number {
  if (!deletedAt) return 30;
  // SQLite datetime('now') is UTC 'YYYY-MM-DD HH:MM:SS'
  const normalized = deletedAt.includes('T') ? deletedAt : `${deletedAt.replace(' ', 'T')}Z`;
  const deletedMs = new Date(normalized).getTime();
  if (isNaN(deletedMs)) return 30;
  const elapsedDays = Math.floor((Date.now() - deletedMs) / (1000 * 60 * 60 * 24));
  return Math.max(0, 30 - Math.max(0, elapsedDays));
}

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    context.waitUntil(purgeExpiredTrash(env));

    const trashedFolders = await env.DB.prepare(`
      SELECT id, name, parent_id, created_by, created_at, updated_at, deleted_at, deleted_by
      FROM drive_folders
      WHERE deleted_at IS NOT NULL
      ORDER BY deleted_at DESC
    `).all<DriveFolderRecord>();

    const trashedFiles = await env.DB.prepare(`
      SELECT id, album_id, folder_id, in_drive, is_document, file_name, mime_type, file_size,
             taken_at, uploaded_at, is_chunked, total_chunks,
             CASE WHEN thumbnail_base64 IS NOT NULL AND thumbnail_base64 != '' THEN 1 ELSE 0 END AS has_thumbnail,
             COALESCE(uploaded_by, 'Malachi') AS uploaded_by,
             deleted_at, deleted_by
      FROM media
      WHERE deleted_at IS NOT NULL
      ORDER BY deleted_at DESC
    `).all<MediaRecord>();

    const folders = (trashedFolders.results || []).map((f) => ({
      ...f,
      days_remaining: computeDaysRemaining(f.deleted_at)
    }));

    const files = (trashedFiles.results || []).map((f) => ({
      ...f,
      days_remaining: computeDaysRemaining(f.deleted_at)
    }));

    return jsonResponse({
      folders,
      files,
      totalCount: folders.length + files.length
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to load Trash' }, 500, corsHeaders);
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    const body = await request.json().catch(() => ({})) as {
      ids?: string[];
      emptyAll?: boolean;
    };

    let mediaIdsToDelete: string[] = [];
    let folderIdsToDelete: string[] = [];

    if (body.emptyAll) {
      const allMedia = await env.DB.prepare('SELECT id FROM media WHERE deleted_at IS NOT NULL').all<{ id: string }>();
      const allFolders = await env.DB.prepare('SELECT id FROM drive_folders WHERE deleted_at IS NOT NULL').all<{ id: string }>();
      mediaIdsToDelete = (allMedia.results || []).map((m) => m.id);
      folderIdsToDelete = (allFolders.results || []).map((f) => f.id);
    } else if (Array.isArray(body.ids) && body.ids.length > 0) {
      const targetIds = body.ids;
      const ph = targetIds.map(() => '?').join(',');

      const matchedMedia = await env.DB.prepare(
        `SELECT id FROM media WHERE id IN (${ph}) AND deleted_at IS NOT NULL`
      ).bind(...targetIds).all<{ id: string }>();
      mediaIdsToDelete = (matchedMedia.results || []).map((m) => m.id);

      const matchedFolders = await env.DB.prepare(
        `SELECT id FROM drive_folders WHERE id IN (${ph}) AND deleted_at IS NOT NULL`
      ).bind(...targetIds).all<{ id: string }>();
      const rootFolderIds = (matchedFolders.results || []).map((f) => f.id);

      if (rootFolderIds.length > 0) {
        // Also collect any trashed descendants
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
        const seen = new Set<string>();
        const queue = [...rootFolderIds];
        while (queue.length > 0) {
          const curr = queue.shift()!;
          if (seen.has(curr)) continue;
          seen.add(curr);
          folderIdsToDelete.push(curr);
          for (const kid of childrenMap.get(curr) || []) {
            queue.push(kid);
          }
        }

        const fPh = folderIdsToDelete.map(() => '?').join(',');
        const folderMedia = await env.DB.prepare(
          `SELECT id FROM media WHERE folder_id IN (${fPh}) AND deleted_at IS NOT NULL`
        ).bind(...folderIdsToDelete).all<{ id: string }>();
        const set = new Set(mediaIdsToDelete);
        for (const m of folderMedia.results || []) {
          set.add(m.id);
        }
        mediaIdsToDelete = Array.from(set);
      }
    }

    // Best-effort Telegram message cleanup in background
    if (mediaIdsToDelete.length > 0 && env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
      const msgIds: number[] = [];
      for (let i = 0; i < mediaIdsToDelete.length; i += 50) {
        const slice = mediaIdsToDelete.slice(i, i + 50);
        const ph = slice.map(() => '?').join(',');
        const chunks = await env.DB.prepare(
          `SELECT telegram_message_id FROM media_chunks WHERE media_id IN (${ph})`
        ).bind(...slice).all<{ telegram_message_id: number }>();
        for (const c of chunks.results || []) {
          if (c.telegram_message_id) msgIds.push(c.telegram_message_id);
        }
      }

      if (msgIds.length > 0) {
        const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
        context.waitUntil(
          Promise.allSettled(msgIds.slice(0, 100).map((msgId) => tg.deleteMessage(msgId)))
        );
      }
    }

    // Permanently delete from D1
    for (let i = 0; i < mediaIdsToDelete.length; i += 50) {
      const slice = mediaIdsToDelete.slice(i, i + 50);
      const ph = slice.map(() => '?').join(',');
      await env.DB.prepare(`DELETE FROM media_chunks WHERE media_id IN (${ph})`).bind(...slice).run();
      await env.DB.prepare(`DELETE FROM media WHERE id IN (${ph})`).bind(...slice).run();
    }

    for (let i = 0; i < folderIdsToDelete.length; i += 50) {
      const slice = folderIdsToDelete.slice(i, i + 50);
      const ph = slice.map(() => '?').join(',');
      await env.DB.prepare(`DELETE FROM drive_folders WHERE id IN (${ph})`).bind(...slice).run();
    }

    return jsonResponse({
      success: true,
      deletedFiles: mediaIdsToDelete.length,
      deletedFolders: folderIdsToDelete.length
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to permanently delete Trash items' }, 500, corsHeaders);
  }
};
