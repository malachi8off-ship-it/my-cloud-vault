import { Env } from '../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

function classifyFolder(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.startsWith('screenshot_') || lower.startsWith('screenshots_') || lower.includes('screenshot')) {
    return 'Screenshots';
  }
  if (/-wa0\d+/i.test(fileName) || lower.startsWith('whatsapp')) {
    return 'WhatsApp';
  }
  if (/^(img|vid|pxl)_/i.test(fileName)) {
    return 'Camera';
  }
  return 'Manual Uploads';
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    // 1. Fetch all unsorted media rows (album_id IS NULL)
    const unsortedResult = await env.DB.prepare(
      'SELECT id, file_name, thumbnail_base64 FROM media WHERE album_id IS NULL'
    ).all<{ id: string; file_name: string; thumbnail_base64: string | null }>();

    const unsorted = unsortedResult.results || [];
    if (unsorted.length === 0) {
      return jsonResponse({
        success: true,
        organizedCount: 0,
        albumsCreated: 0,
        breakdown: {}
      }, 200, corsHeaders);
    }

    // 2. Fetch existing albums
    const existingAlbumsResult = await env.DB.prepare(
      'SELECT id, name, cover_thumbnail FROM albums'
    ).all<{ id: string; name: string; cover_thumbnail: string | null }>();

    const albumByLowerName = new Map<string, { id: string; name: string; cover_thumbnail: string | null }>();
    for (const album of existingAlbumsResult.results || []) {
      albumByLowerName.set(album.name.trim().toLowerCase(), album);
    }

    // 3. Group media by target folder name
    const groups = new Map<string, { id: string; file_name: string; thumbnail_base64: string | null }[]>();
    for (const item of unsorted) {
      const folder = classifyFolder(item.file_name);
      if (!groups.has(folder)) {
        groups.set(folder, []);
      }
      groups.get(folder)!.push(item);
    }

    let albumsCreated = 0;
    let organizedCount = 0;
    const breakdown: Record<string, number> = {};
    const updateStatements: D1PreparedStatement[] = [];
    const now = Date.now();

    for (const [folderName, items] of groups.entries()) {
      const key = folderName.toLowerCase();
      let targetAlbum = albumByLowerName.get(key);
      const firstThumb = items.find(i => !!i.thumbnail_base64)?.thumbnail_base64 || null;

      if (!targetAlbum) {
        const newAlbumId = crypto.randomUUID();
        await env.DB.prepare(
          'INSERT INTO albums (id, name, cover_thumbnail, created_at) VALUES (?, ?, ?, ?)'
        ).bind(newAlbumId, folderName, firstThumb, now).run();

        targetAlbum = { id: newAlbumId, name: folderName, cover_thumbnail: firstThumb };
        albumByLowerName.set(key, targetAlbum);
        albumsCreated++;
      } else if (!targetAlbum.cover_thumbnail && firstThumb) {
        await env.DB.prepare(
          'UPDATE albums SET cover_thumbnail = ? WHERE id = ?'
        ).bind(firstThumb, targetAlbum.id).run();
      }

      breakdown[folderName] = items.length;
      organizedCount += items.length;

      for (const item of items) {
        updateStatements.push(
          env.DB.prepare('UPDATE media SET album_id = ? WHERE id = ?').bind(targetAlbum.id, item.id)
        );
      }
    }

    // 4. Execute updates in batches of 100
    const BATCH_SIZE = 100;
    for (let i = 0; i < updateStatements.length; i += BATCH_SIZE) {
      await env.DB.batch(updateStatements.slice(i, i + BATCH_SIZE));
    }

    return jsonResponse({
      success: true,
      organizedCount,
      albumsCreated,
      breakdown
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to organize existing albums' }, 500, corsHeaders);
  }
};
