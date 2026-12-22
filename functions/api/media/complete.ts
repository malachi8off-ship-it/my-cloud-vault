import { Env, checkAndTriggerAutoBackup, ensureDriveSchema } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    await ensureDriveSchema(env.DB);
    const body = await request.json().catch(() => ({})) as any;
    const {
      id,
      album_id = null,
      folder_id = null,
      in_drive = 0,
      is_document = 0,
      folder_name = null,
      file_name,
      mime_type,
      file_size,
      taken_at,
      thumbnail_base64 = null,
      uploaded_by = 'Malachi',
      chunks = []
    } = body;

    if (!id || !file_name || !mime_type || typeof file_size !== 'number' || !Array.isArray(chunks) || chunks.length === 0) {
      return jsonResponse({ error: 'Missing required media metadata or chunks' }, 400, corsHeaders);
    }

    const totalChunks = chunks.length;
    const isChunked = totalChunks > 1 ? 1 : 0;
    const uploadedAt = Date.now();
    const mediaTakenAt = taken_at || uploadedAt;

    // Resolve album_id: if album_id is empty and folder_name is provided, find or auto-create matching album
    let resolvedAlbumId: string | null = album_id || null;
    const cleanFolderName = folder_name ? String(folder_name).trim() : '';

    if (!resolvedAlbumId && cleanFolderName) {
      const existingAlbum = await env.DB.prepare(
        'SELECT id, cover_thumbnail FROM albums WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1'
      ).bind(cleanFolderName).first<{ id: string; cover_thumbnail: string | null }>();

      if (existingAlbum) {
        resolvedAlbumId = existingAlbum.id;
        if (!existingAlbum.cover_thumbnail && thumbnail_base64) {
          await env.DB.prepare(
            'UPDATE albums SET cover_thumbnail = ? WHERE id = ?'
          ).bind(thumbnail_base64, resolvedAlbumId).run();
        }
      } else {
        resolvedAlbumId = crypto.randomUUID();
        await env.DB.prepare(
          'INSERT INTO albums (id, name, cover_thumbnail, created_at) VALUES (?, ?, ?, ?)'
        ).bind(resolvedAlbumId, cleanFolderName, thumbnail_base64 || null, uploadedAt).run();
      }
    }

    // Sort chunks by chunk_index to ensure exact sequence
    const sortedChunks = [...chunks].sort((a, b) => a.chunk_index - b.chunk_index);

    // D1 Batch insertion:
    // 1. Insert into media
    // 2. Insert into media_chunks
    const safeUploadedBy = (uploaded_by && String(uploaded_by).trim()) || 'Malachi';
    const resolvedDriveFolderId = folder_id === 'root' || folder_id === '' ? null : (folder_id || null);
    const inDriveInt = in_drive ? 1 : 0;
    const isDocumentInt = is_document ? 1 : 0;

    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(`
        INSERT INTO media (id, album_id, folder_id, in_drive, is_document, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, thumbnail_base64, uploaded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id,
        resolvedAlbumId,
        resolvedDriveFolderId,
        inDriveInt,
        isDocumentInt,
        file_name,
        mime_type,
        file_size,
        mediaTakenAt,
        uploadedAt,
        isChunked,
        totalChunks,
        thumbnail_base64 || null,
        safeUploadedBy
      )
    ];

    for (const chunk of sortedChunks) {
      stmts.push(
        env.DB.prepare(`
          INSERT INTO media_chunks (media_id, chunk_index, telegram_file_id, telegram_message_id, chunk_size)
          VALUES (?, ?, ?, ?, ?)
        `).bind(
          id,
          chunk.chunk_index,
          chunk.telegram_file_id,
          chunk.telegram_message_id,
          chunk.chunk_size
        )
      );
    }

    // Execute batch
    await env.DB.batch(stmts);

    // Auto disaster-recovery check in background (skip during Drive bulk uploads to avoid D1 read spikes)
    if (!inDriveInt) {
      context.waitUntil(checkAndTriggerAutoBackup(env));
    }

    return jsonResponse({
      success: true,
      media: {
        id,
        album_id: resolvedAlbumId,
        file_name,
        mime_type,
        file_size,
        taken_at: mediaTakenAt,
        uploaded_at: uploadedAt,
        is_chunked: isChunked,
        total_chunks: totalChunks,
        uploaded_by: safeUploadedBy
      }
    }, 201, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to complete media commit' }, 500, corsHeaders);
  }
};
