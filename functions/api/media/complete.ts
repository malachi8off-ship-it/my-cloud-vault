import { Env, checkAndTriggerAutoBackup } from '../../utils/db';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const corsHeaders = getCorsHeaders(request);

  try {
    const body = await request.json().catch(() => ({})) as any;
    const {
      id,
      album_id = null,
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

    // Sort chunks by chunk_index to ensure exact sequence
    const sortedChunks = [...chunks].sort((a, b) => a.chunk_index - b.chunk_index);

    // D1 Batch insertion:
    // 1. Insert into media
    // 2. Insert into media_chunks
    const safeUploadedBy = (uploaded_by && String(uploaded_by).trim()) || 'Malachi';

    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(`
        INSERT INTO media (id, album_id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, thumbnail_base64, uploaded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id,
        album_id || null,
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

    // Auto disaster-recovery check in background (non-blocking)
    context.waitUntil(checkAndTriggerAutoBackup(env));

    return jsonResponse({
      success: true,
      media: {
        id,
        album_id,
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
