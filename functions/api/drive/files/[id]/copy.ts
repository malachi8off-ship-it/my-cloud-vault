import { Env, MediaRecord, MediaChunkRecord, ensureDriveSchema } from '../../../../utils/db';
import { getCorsHeaders, handleOptions, jsonResponse } from '../../../../utils/cors';

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return handleOptions(context.request);
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const sourceId = params.id as string;

  try {
    await ensureDriveSchema(env.DB);

    const orig = await env.DB.prepare(
      'SELECT * FROM media WHERE id = ?'
    ).bind(sourceId).first<MediaRecord>();

    if (!orig) {
      return jsonResponse({ error: 'Source file not found' }, 404, corsHeaders);
    }

    const chunks = await env.DB.prepare(
      'SELECT chunk_index, telegram_file_id, telegram_message_id, chunk_size FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
    ).bind(sourceId).all<MediaChunkRecord>();

    const body = await request.json().catch(() => ({})) as {
      folder_id?: string | null;
      file_name?: string;
    };

    const newId = crypto.randomUUID();
    const copyName = body.file_name?.trim() || `Copy of ${orig.file_name}`;
    const targetFolderId =
      body.folder_id !== undefined
        ? (body.folder_id === 'root' || body.folder_id === '' || body.folder_id === null ? null : body.folder_id)
        : (orig.folder_id ?? null);
    const now = Date.now();

    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(`
        INSERT INTO media (id, album_id, folder_id, in_drive, is_document, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, thumbnail_base64, uploaded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        newId,
        orig.album_id,
        targetFolderId,
        1,
        orig.is_document ?? 0,
        copyName,
        orig.mime_type,
        orig.file_size,
        orig.taken_at,
        now,
        orig.is_chunked,
        orig.total_chunks,
        orig.thumbnail_base64,
        orig.uploaded_by || 'Malachi'
      )
    ];

    for (const c of chunks.results || []) {
      stmts.push(
        env.DB.prepare(`
          INSERT INTO media_chunks (media_id, chunk_index, telegram_file_id, telegram_message_id, chunk_size)
          VALUES (?, ?, ?, ?, ?)
        `).bind(newId, c.chunk_index, c.telegram_file_id, c.telegram_message_id, c.chunk_size)
      );
    }

    await env.DB.batch(stmts);

    return jsonResponse({
      success: true,
      file: {
        ...orig,
        id: newId,
        folder_id: targetFolderId,
        in_drive: 1,
        file_name: copyName,
        uploaded_at: now
      }
    }, 201, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to copy file' }, 500, corsHeaders);
  }
};
