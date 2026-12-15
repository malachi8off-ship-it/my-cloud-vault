import { Env, MediaRecord, MediaChunkRecord } from '../../../../../../utils/db';
import { TelegramService } from '../../../../../../utils/telegram';
import { verifyShareAccessToMedia } from '../../../../../../utils/shares';
import { getCorsHeaders } from '../../../../../../utils/cors';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const corsHeaders = getCorsHeaders(request);
  const token = params.token as string;
  const mediaId = params.mediaId as string;
  const chunkIndex = parseInt(params.chunkIndex as string, 10);

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return new Response('Telegram credentials not configured', { status: 500, headers: corsHeaders });
  }

  try {
    const access = await verifyShareAccessToMedia(env.DB, token, mediaId);
    if (!access.valid) {
      return new Response(access.error || 'Access denied', { status: access.status || 403, headers: corsHeaders });
    }

    const media = await env.DB.prepare('SELECT mime_type FROM media WHERE id = ?').bind(mediaId).first<MediaRecord>();
    const chunk = await env.DB.prepare(
      'SELECT telegram_file_id FROM media_chunks WHERE media_id = ? AND chunk_index = ?'
    ).bind(mediaId, chunkIndex).first<MediaChunkRecord>();

    if (!media || !chunk) {
      return new Response('Chunk not found', { status: 404, headers: corsHeaders });
    }

    const tg = new TelegramService(env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID);
    const filePath = await tg.getFilePath(chunk.telegram_file_id);
    const tgResponse = await tg.fetchFileStream(filePath, request.headers.get('Range'));

    const headers = new Headers(tgResponse.headers);
    corsHeaders.forEach((v, k) => headers.set(k, v));
    headers.set('Content-Type', media.mime_type || 'application/octet-stream');
    headers.set('Accept-Ranges', 'bytes');

    return new Response(tgResponse.body, {
      status: tgResponse.status,
      statusText: tgResponse.statusText,
      headers
    });
  } catch (err: any) {
    return new Response(err.message || 'Failed to stream chunk', { status: 500, headers: corsHeaders });
  }
};
