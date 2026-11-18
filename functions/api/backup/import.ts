import { Env } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const snapshot = await request.json().catch(() => ({})) as any;
    if (!snapshot || !Array.isArray(snapshot.media) || !Array.isArray(snapshot.media_chunks)) {
      return jsonResponse({ error: 'Invalid backup JSON file structure' }, 400, corsHeaders);
    }

    const { albums = [], media = [], media_chunks = [], share_links = [], app_settings = [] } = snapshot;

    // Execute in batches
    const stmts: D1PreparedStatement[] = [];

    // Optional: insert or replace into albums
    for (const a of albums) {
      stmts.push(
        env.DB.prepare(
          'INSERT OR REPLACE INTO albums (id, name, cover_thumbnail, created_at) VALUES (?, ?, ?, ?)'
        ).bind(a.id, a.name, a.cover_thumbnail || null, a.created_at)
      );
    }

    // Insert or replace into media
    for (const m of media) {
      stmts.push(
        env.DB.prepare(`
          INSERT OR REPLACE INTO media (id, album_id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, thumbnail_base64, uploaded_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          m.id,
          m.album_id || null,
          m.file_name,
          m.mime_type,
          m.file_size,
          m.taken_at,
          m.uploaded_at,
          m.is_chunked ?? 0,
          m.total_chunks ?? 1,
          m.thumbnail_base64 || null,
          m.uploaded_by || 'Malachi'
        )
      );
    }

    // Insert or replace into media_chunks
    for (const c of media_chunks) {
      stmts.push(
        env.DB.prepare(`
          INSERT OR REPLACE INTO media_chunks (id, media_id, chunk_index, telegram_file_id, telegram_message_id, chunk_size)
          VALUES (?, ?, ?, ?, ?, ?)
        `).bind(
          c.id || null,
          c.media_id,
          c.chunk_index,
          c.telegram_file_id,
          c.telegram_message_id,
          c.chunk_size
        )
      );
    }

    // Insert or replace into share_links
    for (const s of share_links) {
      stmts.push(
        env.DB.prepare(`
          INSERT OR REPLACE INTO share_links (token, media_id, created_at, expires_at, views_count)
          VALUES (?, ?, ?, ?, ?)
        `).bind(
          s.token,
          s.media_id,
          s.created_at,
          s.expires_at || null,
          s.views_count ?? 0
        )
      );
    }

    // Process statements in chunks of 50 to avoid D1 batch limit
    const CHUNK_SIZE = 50;
    for (let i = 0; i < stmts.length; i += CHUNK_SIZE) {
      const slice = stmts.slice(i, i + CHUNK_SIZE);
      await env.DB.batch(slice);
    }

    return jsonResponse({
      success: true,
      message: 'Database restored successfully',
      restored: {
        albums: albums.length,
        media: media.length,
        media_chunks: media_chunks.length,
        share_links: share_links.length
      }
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Import failed' }, 500, corsHeaders);
  }
};
