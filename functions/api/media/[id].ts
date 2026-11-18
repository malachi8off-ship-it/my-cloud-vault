import { Env, MediaRecord, MediaChunkRecord } from '../../utils/db';
import { TelegramService } from '../../utils/telegram';
import { getCorsHeaders, jsonResponse } from '../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    const media = await env.DB.prepare(
      'SELECT id, album_id, file_name, mime_type, file_size, taken_at, uploaded_at, is_chunked, total_chunks, thumbnail_base64, COALESCE(uploaded_by, \'Malachi\') AS uploaded_by FROM media WHERE id = ?'
    ).bind(mediaId).first<MediaRecord>();

    if (!media) {
      return jsonResponse({ error: 'Media not found' }, 404, corsHeaders);
    }

    const chunks = await env.DB.prepare(
      'SELECT id, chunk_index, telegram_file_id, chunk_size FROM media_chunks WHERE media_id = ? ORDER BY chunk_index ASC'
    ).bind(mediaId).all<MediaChunkRecord>();

    return jsonResponse({
      ...media,
      chunks: chunks.results || []
    }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to get media' }, 500, corsHeaders);
  }
};

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    const body = await request.json().catch(() => ({})) as { album_id?: string | null; file_name?: string };

    if ('album_id' in body) {
      await env.DB.prepare('UPDATE media SET album_id = ? WHERE id = ?').bind(body.album_id || null, mediaId).run();
    }

    if (body.file_name) {
      await env.DB.prepare('UPDATE media SET file_name = ? WHERE id = ?').bind(body.file_name.trim(), mediaId).run();
    }

    return jsonResponse({ success: true }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to update media' }, 500, corsHeaders);
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const mediaId = params.id as string;

  try {
    // 1. Fetch chunks to get telegram_message_id for cleanup
    const chunks = await env.DB.prepare(
      'SELECT telegram_message_id FROM media_chunks WHERE media_id = ?'
    ).bind(mediaId).all<{ telegram_message_id: number }>();

    // 2. Cleanup messages in Telegram channel in background if credentials exist
    if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID && chunks.results && chunks.results.length > 0) {
      const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
      for (const chunk of chunks.results) {
        if (chunk.telegram_message_id) {
          await tg.deleteMessage(chunk.telegram_message_id).catch(() => {});
        }
      }
    }

    // 3. Delete from D1 (FOREIGN KEY cascades to media_chunks and share_links)
    await env.DB.prepare('DELETE FROM media WHERE id = ?').bind(mediaId).run();

    return jsonResponse({ success: true, message: 'Media deleted successfully' }, 200, corsHeaders);
  } catch (err: any) {
    return jsonResponse({ error: err.message || 'Failed to delete media' }, 500, corsHeaders);
  }
};
