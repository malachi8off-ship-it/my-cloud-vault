import { Env, ShareLinkRecord, ensureDriveSchema } from './db';

export async function findShareByToken(db: D1Database, token: string): Promise<{ source: 'shares' | 'share_links'; share: ShareLinkRecord } | null> {
  await ensureDriveSchema(db);

  const share = await db.prepare(
    'SELECT token, media_id, folder_id, title, created_at, expires_at, views_count FROM shares WHERE token = ?'
  ).bind(token).first<ShareLinkRecord>();

  if (share) {
    return { source: 'shares', share };
  }

  const legacy = await db.prepare(
    'SELECT token, media_id, folder_id, created_at, expires_at, views_count FROM share_links WHERE token = ?'
  ).bind(token).first<ShareLinkRecord>();

  if (legacy) {
    return { source: 'share_links', share: legacy };
  }

  return null;
}

/**
 * Checks whether targetFolderId is rootFolderId or a descendant of rootFolderId.
 */
export async function isFolderInsideRoot(db: D1Database, rootFolderId: string, targetFolderId: string): Promise<boolean> {
  if (rootFolderId === targetFolderId) return true;

  let cursor: string | null = targetFolderId;
  const visited = new Set<string>();

  while (cursor && !visited.has(cursor)) {
    if (cursor === rootFolderId) return true;
    visited.add(cursor);
    const row = await db.prepare(
      'SELECT parent_id FROM drive_folders WHERE id = ?'
    ).bind(cursor).first<{ parent_id: string | null }>();
    cursor = row?.parent_id || null;
  }

  return false;
}

/**
 * Verifies a share token is active and grants access to the given mediaId.
 */
export async function verifyShareAccessToMedia(
  db: D1Database,
  token: string,
  mediaId: string
): Promise<{ valid: boolean; status?: number; error?: string }> {
  const found = await findShareByToken(db, token);
  if (!found) {
    return { valid: false, status: 404, error: 'Share link not found' };
  }

  const { share } = found;
  if (share.expires_at !== null && Date.now() > share.expires_at) {
    return { valid: false, status: 410, error: 'Share link expired' };
  }

  if (share.media_id && share.media_id === mediaId) {
    return { valid: true };
  }

  if (share.folder_id) {
    const media = await db.prepare(
      'SELECT folder_id FROM media WHERE id = ?'
    ).bind(mediaId).first<{ folder_id: string | null }>();

    if (!media || !media.folder_id) {
      return { valid: false, status: 403, error: 'Access denied' };
    }

    const allowed = await isFolderInsideRoot(db, share.folder_id, media.folder_id);
    if (allowed) {
      return { valid: true };
    }
  }

  const itemMatch = await db.prepare(
    'SELECT 1 FROM share_items WHERE token = ? AND media_id = ? LIMIT 1'
  ).bind(token, mediaId).first();
  if (itemMatch) {
    return { valid: true };
  }

  return { valid: false, status: 403, error: 'Access denied' };
}
